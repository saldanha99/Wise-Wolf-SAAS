// Cobrança dos alunos do professor na subconta Asaas dele.
// Ações: "subscribe" (cliente + assinatura mensal), "cancel", "list".
import {
  asaasCall,
  type FetchLike,
  onlyDigits,
  resolveTeacherAsaasIntegration,
  type RpcClient,
  TeacherAsaasError,
} from "../_shared/teacher-asaas.ts";

export type BillingDeps = { admin: RpcClient; fetchImpl: FetchLike };

export type SubscribeInput = {
  learnerId: string;
  payerName: string;
  payerCpfCnpj: string;
  payerEmail?: string;
  payerPhone?: string;
  value: number;
  dueDay: number;
  description: string;
  firstDueDate: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Próxima data com o dia de vencimento, a partir de hoje (fuso de Brasília). */
export function nextDueDate(dueDay: number, today: Date): string {
  const brt = new Date(today.getTime() - 3 * 3600 * 1000);
  let y = brt.getUTCFullYear();
  let m = brt.getUTCMonth();
  const d = brt.getUTCDate();
  if (dueDay <= d) m += 1;
  if (m > 11) {
    m = 0;
    y += 1;
  }
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(dueDay, last);
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function validateSubscribe(raw: unknown, today = new Date()): SubscribeInput {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: string, max: number) =>
    typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : "";
  const problems: string[] = [];
  const learnerId = str("learnerId", 36);
  const payerName = str("payerName", 120);
  const payerCpfCnpj = onlyDigits(b.payerCpfCnpj);
  const value = Math.round(Number(b.value) * 100) / 100;
  const dueDay = Number(b.dueDay);
  if (!UUID.test(learnerId)) problems.push("learnerId");
  if (payerName.length < 3) problems.push("payerName");
  if (!(payerCpfCnpj.length === 11 || payerCpfCnpj.length === 14)) problems.push("payerCpfCnpj");
  if (!Number.isFinite(value) || value < 5 || value > 20000) problems.push("value");
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) problems.push("dueDay");
  const email = str("payerEmail", 160).toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.push("payerEmail");
  const phone = onlyDigits(b.payerPhone);
  if (phone && (phone.length < 10 || phone.length > 11)) problems.push("payerPhone");
  if (problems.length) {
    const err = new TeacherAsaasError("INVALID_FIELDS", 400);
    (err as TeacherAsaasError & { fields?: string[] }).fields = problems;
    throw err;
  }
  return {
    learnerId,
    payerName,
    payerCpfCnpj,
    payerEmail: email || undefined,
    payerPhone: phone || undefined,
    value,
    dueDay,
    description: str("description", 300) || "Aulas de inglês",
    firstDueDate: nextDueDate(dueDay, today),
  };
}

async function rpc(admin: RpcClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    const message = String((error as { message?: string }).message || "");
    if (message.includes("learner_not_in_tenant")) {
      throw new TeacherAsaasError("LEARNER_NOT_IN_TENANT", 403);
    }
    throw new TeacherAsaasError("DATABASE_ERROR", 500);
  }
  return data;
}

export async function subscribe(deps: BillingDeps, tenantId: string, raw: unknown, today = new Date()) {
  const input = validateSubscribe(raw, today);
  // Confere o aluno ANTES de falar com o Asaas.
  const integration = await resolveTeacherAsaasIntegration(deps.admin, tenantId, "subscription.create");
  let customerId = await rpc(deps.admin, "teacher_asaas_customer_for_learner", {
    p_tenant_id: tenantId,
    p_learner_id: input.learnerId,
    p_environment: integration.environment,
  }) as string | null;

  if (!customerId) {
    const customer = await asaasCall<{ id?: string }>(
      deps.fetchImpl,
      integration.baseUrl,
      integration.apiKey,
      "POST",
      "/customers",
      {
        name: input.payerName,
        cpfCnpj: input.payerCpfCnpj,
        email: input.payerEmail,
        mobilePhone: input.payerPhone,
        externalReference: `hub-learner:${input.learnerId}`,
        notificationDisabled: false,
      },
    );
    if (!customer.id) throw new TeacherAsaasError("ASAAS_INCOMPLETE_CUSTOMER", 502);
    customerId = await rpc(deps.admin, "bind_teacher_asaas_customer", {
      p_tenant_id: tenantId,
      p_learner_id: input.learnerId,
      p_environment: integration.environment,
      p_asaas_customer_id: customer.id,
    }) as string;
  }

  const subscription = await asaasCall<{ id?: string; nextDueDate?: string; status?: string }>(
    deps.fetchImpl,
    integration.baseUrl,
    integration.apiKey,
    "POST",
    "/subscriptions",
    {
      customer: customerId,
      billingType: "UNDEFINED",
      value: input.value,
      nextDueDate: input.firstDueDate,
      cycle: "MONTHLY",
      description: input.description,
      externalReference: `hub-learner:${input.learnerId}`,
    },
  );
  if (!subscription.id) throw new TeacherAsaasError("ASAAS_INCOMPLETE_SUBSCRIPTION", 502);
  return {
    subscriptionId: subscription.id,
    nextDueDate: subscription.nextDueDate || input.firstDueDate,
    status: subscription.status || "ACTIVE",
    environment: integration.environment,
  };
}

export async function cancel(deps: BillingDeps, tenantId: string, raw: unknown) {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const subscriptionId = typeof b.subscriptionId === "string" ? b.subscriptionId.trim() : "";
  const learnerId = typeof b.learnerId === "string" ? b.learnerId.trim() : "";
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId) || !UUID.test(learnerId)) {
    throw new TeacherAsaasError("INVALID_FIELDS", 400);
  }
  const integration = await resolveTeacherAsaasIntegration(deps.admin, tenantId, "subscription.delete");
  const customerId = await rpc(deps.admin, "teacher_asaas_customer_for_learner", {
    p_tenant_id: tenantId,
    p_learner_id: learnerId,
    p_environment: integration.environment,
  }) as string | null;
  if (!customerId) throw new TeacherAsaasError("LEARNER_HAS_NO_BILLING", 404);
  // A assinatura tem de ser do cliente deste aluno, nesta subconta.
  const current = await asaasCall<{ customer?: string }>(
    deps.fetchImpl,
    integration.baseUrl,
    integration.apiKey,
    "GET",
    `/subscriptions/${subscriptionId}`,
  );
  if (current.customer !== customerId) throw new TeacherAsaasError("SUBSCRIPTION_NOT_OF_LEARNER", 403);
  await asaasCall(deps.fetchImpl, integration.baseUrl, integration.apiKey, "DELETE", `/subscriptions/${subscriptionId}`);
  return { cancelled: true };
}
