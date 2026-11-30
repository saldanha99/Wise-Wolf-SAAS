// Webhook das subcontas Asaas dos professores.
// 1) token do cabeçalho asaas-access-token -> hash -> tenant (sem token certo, 401);
// 2) evento idempotente por (tenant, id do evento);
// 3) o pagamento é RELIDO no Asaas com a chave da subconta: o corpo do webhook
//    não é confiável sozinho;
// 4) espelha em teacher_student_charges só se o cliente é de um aluno do tenant.
import {
  asaasCall,
  type FetchLike,
  resolveTeacherAsaasIntegration,
  type RpcClient,
  sha256Hex,
} from "../_shared/teacher-asaas.ts";

export type WebhookDeps = { admin: RpcClient; fetchImpl: FetchLike };
export type WebhookResult = { status: number; body: Record<string, unknown> };

const PAYMENT_ID = /^pay_[A-Za-z0-9]+$/;

export async function handleSubaccountWebhook(
  deps: WebhookDeps,
  token: string | null,
  payload: unknown,
): Promise<WebhookResult> {
  if (!token || token.length < 32 || token.length > 256) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }
  const hash = await sha256Hex(token);
  const { data: owner, error: ownerError } = await deps.admin.rpc(
    "teacher_asaas_tenant_for_webhook",
    { p_token_sha256: hash },
  );
  if (ownerError) return { status: 503, body: { error: "UNAVAILABLE" } };
  const tenantId = (owner as { tenantId?: string } | null)?.tenantId;
  if (!tenantId) return { status: 401, body: { error: "UNAUTHORIZED" } };

  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const eventType = typeof p.event === "string" ? p.event : "";
  const eventId = typeof p.id === "string" && p.id ? p.id : null;
  const paymentId = (p.payment as { id?: unknown } | undefined)?.id;
  if (!eventType.startsWith("PAYMENT_") || typeof paymentId !== "string" || !PAYMENT_ID.test(paymentId)) {
    // Evento que não é de cobrança: aceito e ignorado (o Asaas não reenvia).
    return { status: 200, body: { ignored: true } };
  }
  const idempotencyKey = eventId ?? `${eventType}:${paymentId}:${String((p.payment as Record<string, unknown>).status ?? "")}`;

  const { data: claimed, error: claimError } = await deps.admin.rpc(
    "claim_teacher_asaas_webhook_event",
    { p_event_id: idempotencyKey, p_tenant_id: tenantId, p_event_type: eventType, p_payment_id: paymentId },
  );
  if (claimError) return { status: 503, body: { error: "UNAVAILABLE" } };
  if (claimed !== true) return { status: 200, body: { duplicate: true } };

  try {
    const integration = await resolveTeacherAsaasIntegration(deps.admin, tenantId, "payment.event");
    const payment = await asaasCall<Record<string, unknown>>(
      deps.fetchImpl,
      integration.baseUrl,
      integration.apiKey,
      "GET",
      `/payments/${paymentId}`,
    );
    if (payment.id !== paymentId) throw new Error("PAYMENT_MISMATCH");
    const { error: upsertError } = await deps.admin.rpc("upsert_teacher_student_charge", {
      p_tenant_id: tenantId,
      p_environment: integration.environment,
      p_payment: payment,
      p_event: eventType,
    });
    if (upsertError) throw new Error("UPSERT_FAILED");
    await deps.admin.rpc("finish_teacher_asaas_webhook_event", {
      p_event_id: idempotencyKey,
      p_tenant_id: tenantId,
      p_error_code: null,
    });
    return { status: 200, body: { ok: true } };
  } catch (error) {
    // Libera o evento para o reenvio do Asaas processar de novo.
    await deps.admin.rpc("release_teacher_asaas_webhook_event", {
      p_event_id: idempotencyKey,
      p_tenant_id: tenantId,
    });
    console.error("[asaas-subaccount-webhook] falha", {
      tenantId,
      eventType,
      code: (error as Error)?.message?.slice(0, 60),
    });
    return { status: 500, body: { error: "RETRY" } };
  }
}
