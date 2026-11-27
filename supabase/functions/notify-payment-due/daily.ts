import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  paymentEmailLogoUrl,
  paymentFromEmail,
  renderPaymentEmailHtml,
} from "../_shared/payment-email.ts";

export type DailyCharge = {
  id: string;
  student_id: string;
  tenant_id: string;
  asaas_payment_id: string | null;
  value: number;
  due_date: string;
  invoice_url: string | null;
};
export type DailyProviderPayment = {
  id: string;
  status: string;
  dueDate: string;
  value: number;
  invoiceUrl: string | null;
  customer: string | null;
  subscription: string | null;
  deleted?: boolean;
};
type Student = {
  id: string;
  role: string;
  full_name: string;
  email: string | null;
  asaas_customer_id: string | null;
  subscription_id: string | null;
  contract_accepted: boolean;
  status: string;
  lifecycle_status: string;
  is_test_account: boolean;
  guardian_id: string | null;
  guardian_cpf: string | null;
  guardian_email: string | null;
};
export type DailyDependencies = {
  readProvider: (charge: DailyCharge) => Promise<DailyProviderPayment>;
  stillStudies: (charge: DailyCharge) => Promise<boolean>;
  recipient: (charge: DailyCharge) => Promise<{
    ok: boolean;
    motivo: string;
    nome: string;
    brandName: string;
    phone: string;
    instance: string;
  }>;
  whatsapp: (charge: DailyCharge, input: {
    kind: string;
    phone: string;
    instance: string;
    text: string;
  }) => Promise<{ status: string; sentNow: boolean; reason: string }>;
};

export function schoolDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function dailyProviderEligible(
  charge: DailyCharge,
  student: Pick<Student, "asaas_customer_id" | "subscription_id">,
  provider: DailyProviderPayment,
  date: string,
): boolean {
  return !provider.deleted && provider.status === "OVERDUE" &&
    provider.id === charge.asaas_payment_id &&
    Boolean(student.asaas_customer_id && student.subscription_id) &&
    provider.customer === student.asaas_customer_id &&
    provider.subscription === student.subscription_id &&
    provider.dueDate < date && /^\d{4}-\d{2}-\d{2}$/.test(provider.dueDate) &&
    Number.isFinite(provider.value) && provider.value > 0;
}

export function validInvoiceUrl(raw: string | null): boolean {
  try {
    const u = new URL(raw || "");
    return u.protocol === "https:" && !u.username && !u.password &&
      ["asaas.com", "www.asaas.com"].includes(u.hostname);
  } catch {
    return false;
  }
}

// --- Régua por atraso (decisão do Vinícius, 27/11/2026) ----------------------
// A mensagem muda com o atraso e deixa de sair todo dia: o lembrete diário
// virou ruído (14 WhatsApps e 16 e-mails em 17 dias, nenhum e-mail aberto).
// A pausa das aulas está na Cláusula 3 de TODOS os contratos (a partir do 7º
// dia útil após o vencimento). Ficar sem o professor e a negativação só estão
// na Cláusula 10 do contrato v4: só quem assinou a v4 lê isso.

/** Primeira versão do contrato do aluno com a Cláusula 10 (inadimplência e pausa). */
export const DELINQUENCY_CLAUSE_SINCE = 4;

export type CollectionStage = "LEMBRETE" | "AVISO" | "PAUSA" | "FINAL";

const DAY_MS = 86_400_000;
const isoDay = (value: string) => new Date(`${value}T12:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

/** Feriados nacionais de data fixa (lei federal); os móveis não entram. */
const FIXED_NATIONAL_HOLIDAYS = new Set([
  "01-01",
  "04-21",
  "05-01",
  "09-07",
  "10-12",
  "11-02",
  "11-15",
  "11-20",
  "12-25",
]);

/** Dia útil: segunda a sexta, fora dos feriados nacionais de data fixa. */
export function isBusinessDay(iso: string): boolean {
  const day = isoDay(iso).getUTCDay();
  return day !== 0 && day !== 6 && !FIXED_NATIONAL_HOLIDAYS.has(iso.slice(5));
}

/** Data do N-ésimo dia útil depois do vencimento (o dia do vencimento não conta). */
export function nthBusinessDayAfter(dueDate: string, n: number): string {
  let cursor = isoDay(dueDate);
  let count = 0;
  while (count < n) {
    cursor = new Date(cursor.getTime() + DAY_MS);
    if (isBusinessDay(toIso(cursor))) count++;
  }
  return toIso(cursor);
}

export function overdueDays(dueDate: string, date: string): number {
  return Math.round(
    (isoDay(date).getTime() - isoDay(dueDate).getTime()) / DAY_MS,
  );
}

/** A partir de quando o contrato permite pausar (7º dia útil após o vencimento). */
export const pauseAllowedFrom = (dueDate: string) =>
  nthBusinessDayAfter(dueDate, 7);

export function collectionStage(
  dueDate: string,
  date: string,
): CollectionStage {
  const days = overdueDays(dueDate, date);
  if (days > 30) return "FINAL";
  if (date >= pauseAllowedFrom(dueDate)) return "PAUSA";
  if (days <= 3) return "LEMBRETE";
  return "AVISO";
}

/**
 * Dias em que a cobrança sai: 1, 3, 5, 7, 10, 14 e depois de 7 em 7, mais o
 * dia em que a pausa passa a ser permitida (a pessoa precisa saber nesse dia).
 */
export function collectionSendsToday(dueDate: string, date: string): boolean {
  const days = overdueDays(dueDate, date);
  if (days < 1) return false;
  if ([1, 3, 5, 7, 10, 14].includes(days)) return true;
  if (days > 14 && days % 7 === 0) return true;
  return date === pauseAllowedFrom(dueDate);
}

export function dailyCollectionText(input: {
  studentName: string;
  brandName: string;
  value: number;
  dueDate: string;
  invoiceUrl: string;
  date: string;
  guardian: boolean;
  /** Versão do contrato que o aluno assinou (0 = sem versão gravada). */
  contractVersion?: number;
}): string {
  const clean = (s: string) => s.replace(/[\r\n*]/g, " ").trim();
  const money = input.value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const br = (s: string) => s.split("-").reverse().join("/");
  const who = clean(input.studentName);
  const days = overdueDays(input.dueDate, input.date);
  const stage = collectionStage(input.dueDate, input.date);
  const withClause10 = (input.contractVersion || 0) >= DELINQUENCY_CLAUSE_SINCE;
  const pauseFrom = br(pauseAllowedFrom(input.dueDate));

  const parts: string[] = [`Olá! Aqui é a ${clean(input.brandName)}.`];
  parts.push(
    `${
      input.guardian ? "Ao responsável financeiro: a" : "A"
    } mensalidade de ${who}, ` +
      `no valor de R$ ${money}, venceu em ${
        br(input.dueDate)
      } e segue em aberto ` +
      `em ${br(input.date)} (${days} ${
        days === 1 ? "dia" : "dias"
      } de atraso).`,
  );

  if (stage === "LEMBRETE") {
    parts.push(
      "Pode ter sido só um esquecimento. O pagamento leva um minuto pelo link abaixo, por Pix, boleto ou cartão.",
    );
  } else if (stage === "AVISO") {
    parts.push(
      `Pelo contrato, a partir de ${pauseFrom} (7º dia útil após o vencimento) as aulas podem ser pausadas até a regularização. ` +
        "Para não interromper as aulas, regularize antes dessa data.",
    );
  } else if (stage === "PAUSA") {
    parts.push(
      `O prazo do contrato para o pagamento terminou em ${pauseFrom}. ` +
        "As aulas podem ser pausadas a qualquer momento até a regularização.",
    );
    if (withClause10) {
      parts.push(
        "Se a pausa passar de 15 dias, o horário e o professor podem ser liberados para outro aluno: você corre o risco de ficar sem o seu professor.",
      );
    }
  } else {
    parts.push(
      "As aulas podem ser pausadas a qualquer momento até a regularização.",
    );
    parts.push(
      withClause10
        ? "Com mais de 30 dias de atraso, o contrato pode ser encerrado por inadimplência, com cobrança das parcelas e da multa, e o nome do responsável pelo pagamento pode ir para cadastros de proteção ao crédito, depois de aviso por escrito. O horário e o professor podem já ter sido liberados para outro aluno."
        : "Com mais de 30 dias de atraso, a direção da escola vai entrar em contato para tratar do encerramento do contrato e da cobrança do valor em aberto.",
    );
  }

  parts.push(`Link para pagamento: ${input.invoiceUrl}`);
  parts.push(
    stage === "LEMBRETE"
      ? "Se já pagou, é só enviar o comprovante por aqui."
      : "Se já pagou, envie o comprovante para conferirmos. Se precisar negociar, responda esta mensagem: dá para combinar um acordo.",
  );
  return parts.join("\n\n");
}

/** Maior versão do contrato do aluno gravada no aceite (0 = nenhuma). */
export async function studentContractVersion(
  client: SupabaseClient,
  tenantId: string,
  studentId: string,
): Promise<number> {
  const { data, error } = await client.from("contract_terms_acceptances")
    .select("terms_version")
    .eq("tenant_id", tenantId)
    .eq("user_id", studentId)
    .eq("contract_kind", "STUDENT")
    .order("terms_version", { ascending: false })
    .limit(1);
  // Sem leitura, a mensagem é a do contrato antigo: nunca promete o que a
  // pessoa não assinou.
  if (error || !Array.isArray(data) || !data.length) return 0;
  const version = Number(
    (data[0] as { terms_version?: unknown }).terms_version,
  );
  return Number.isInteger(version) ? version : 0;
}

export async function enabledDailyTenants(
  client: SupabaseClient,
): Promise<string[]> {
  const { data, error } = await client.from("daily_payment_collection_settings")
    .select("tenant_id").eq("enabled", true);
  if (error) throw new Error("daily_collection_settings_unavailable");
  return (data || []).map((r: { tenant_id: string }) => r.tenant_id);
}

async function verifiedEmail(
  client: SupabaseClient,
  student: Student,
  tenant: string,
) {
  const guardian = Boolean(student.guardian_id || student.guardian_cpf);
  let id = student.id;
  let email = student.email?.trim().toLowerCase() || "";
  if (guardian) {
    if (!student.guardian_id) return null;
    const { data: payer, error } = await client.from("profiles")
      .select("id,email,is_test_account")
      .eq("id", student.guardian_id).eq("tenant_id", tenant).maybeSingle();
    if (error || !payer || payer.is_test_account) return null;
    id = payer.id;
    email = payer.email?.trim().toLowerCase() || "";
    if (email !== student.guardian_email?.trim().toLowerCase()) return null;
  }
  const { data, error } = await client.auth.admin.getUserById(id);
  if (
    error || !data.user?.email_confirmed_at ||
    data.user.email?.toLowerCase() !== email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.endsWith("@accounts.invalid")
  ) return null;
  return { email, guardian };
}

// A intenção é persistida antes do POST. Uma resposta incerta nunca é repetida
// no mesmo dia, mesmo quando o resultado não pôde ser gravado.
export async function deliverDailyEmail(
  client: SupabaseClient,
  charge: DailyCharge,
  date: string,
  email: string,
  body: string,
  brand: string,
  transport: typeof fetch = fetch,
  getEnv: (key: string) => string | undefined = (key) => Deno.env.get(key),
): Promise<string> {
  const key = `daily-payment-${charge.tenant_id}-${charge.id}-${date}`;
  const apiKey = getEnv("RESEND_API_KEY");
  const from = paymentFromEmail(getEnv);
  if (!apiKey || !from) return "PROVIDER_UNAVAILABLE";
  const { data: attempt, error } = await client.from(
    "daily_payment_email_attempts",
  )
    .insert({
      tenant_id: charge.tenant_id,
      payment_id: charge.id,
      student_id: charge.student_id,
      campaign_date: date,
      recipient_email: email,
      provider_idempotency_key: key,
      status: "SUBMITTING",
    }).select("id").single();
  if (error?.code === "23505") return "ALREADY_ATTEMPTED";
  if (error || !attempt?.id) return "CLAIM_FAILED";
  let status = "UNKNOWN";
  let messageId: string | null = null;
  let http: number | null = null;
  try {
    const response = await transport("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Pagamento pendente — ${brand.replace(/[\r\n]/g, " ")}`,
        text: body,
        html: renderPaymentEmailHtml({
          text: body,
          brandName: brand,
          logoUrl: paymentEmailLogoUrl(charge.tenant_id, getEnv),
        }),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    http = response.status;
    const result = await response.json().catch(() => null);
    messageId = typeof result?.id === "string" ? result.id : null;
    if (response.ok && messageId) status = "SENT";
    else if (response.status >= 400 && response.status < 500) {
      status = "REJECTED";
    }
  } catch { /* resultado incerto fica terminal neste dia */ }
  const { error: finishError } = await client.from(
    "daily_payment_email_attempts",
  )
    .update({
      status,
      provider_message_id: messageId,
      provider_http_status: http,
      updated_at: new Date().toISOString(),
    }).eq("id", attempt.id).eq("status", "SUBMITTING");
  return finishError ? "RESULT_NOT_PERSISTED" : status;
}

export async function runDailyCollections(
  client: SupabaseClient,
  date: string,
  deps: DailyDependencies,
  scope?: { tenant_id: string; student_ids: string[] },
) {
  const enabled = await enabledDailyTenants(client);
  const tenants = scope
    ? enabled.filter((id) => id === scope.tenant_id)
    : enabled;
  const result = {
    campaign_date: date,
    considered: 0,
    whatsapp_sent: 0,
    email_sent: 0,
    skipped: 0,
    failures: 0,
    reasons: [] as string[],
  };
  if (!tenants.length) return result;
  let query = client.from("student_payments")
    .select(
      "id,student_id,tenant_id,asaas_payment_id,value,due_date,invoice_url",
    )
    .in("tenant_id", tenants).in("status", ["PENDING", "OVERDUE"])
    .lt("due_date", date).order("due_date").order("id");
  if (scope) query = query.in("student_id", scope.student_ids);
  const charges: DailyCharge[] = [];
  for (let offset = 0;; offset += 200) {
    const { data, error } = await query.range(offset, offset + 199);
    if (error) throw new Error("daily_collection_candidates_unavailable");
    charges.push(...(data || []) as DailyCharge[]);
    if (!data || data.length < 200) break;
  }
  for (const charge of charges) {
    result.considered++;
    try {
      const { data: profile, error: pe } = await client.from("profiles")
        .select(
          "id,role,full_name,email,asaas_customer_id,subscription_id,contract_accepted,status,lifecycle_status,is_test_account,guardian_id,guardian_cpf,guardian_email",
        )
        .eq("id", charge.student_id).eq("tenant_id", charge.tenant_id)
        .maybeSingle();
      const student = profile as Student | null;
      if (
        pe || !student || student.role !== "STUDENT" ||
        student.status !== "Ativo" ||
        student.lifecycle_status !== "active" || student.is_test_account ||
        !student.contract_accepted || !(await deps.stillStudies(charge))
      ) {
        result.skipped++;
        continue;
      }
      const provider = await deps.readProvider(charge);
      if (
        !dailyProviderEligible(charge, student, provider, date) ||
        !validInvoiceUrl(provider.invoiceUrl)
      ) {
        result.skipped++;
        continue;
      }
      // Régua por atraso: fora dos dias da régua não sai nada (nem e-mail).
      if (!collectionSendsToday(provider.dueDate, date)) {
        result.skipped++;
        continue;
      }
      const recipient = await deps.recipient(charge);
      let brandName = recipient.brandName;
      if (!brandName) {
        const { data: tenant, error: te } = await client.from("tenants").select(
          "name",
        )
          .eq("id", charge.tenant_id).maybeSingle();
        if (te || !tenant?.name) throw new Error("school_identity_unavailable");
        brandName = tenant.name;
      }
      const text = dailyCollectionText({
        studentName: student.full_name,
        brandName,
        value: provider.value,
        dueDate: provider.dueDate,
        invoiceUrl: provider.invoiceUrl!,
        date,
        guardian: Boolean(student.guardian_id || student.guardian_cpf),
        contractVersion: await studentContractVersion(
          client,
          charge.tenant_id,
          student.id,
        ),
      });
      // Canais independentes: falha de WhatsApp não impede o e-mail.
      try {
        if (!recipient.ok) throw new Error("financial_whatsapp_unavailable");
        const { count, error: recentError } = await client.from(
          "asaas_outbound_message_attempts",
        )
          .select("id", { count: "exact", head: true }).eq(
            "tenant_id",
            charge.tenant_id,
          )
          .eq("provider_entity_id", charge.id).like(
            "notification_kind",
            "PAYMENT_%",
          )
          .in("status", ["SENT", "SUBMITTING", "UNKNOWN"])
          .gte("updated_at", `${date}T00:00:00-03:00`);
        if (recentError) throw new Error("daily_whatsapp_history_unavailable");
        if (!count) {
          const delivery = await deps.whatsapp(charge, {
            kind: `PAYMENT_OVERDUE_DAILY_${date.replaceAll("-", "")}`,
            phone: recipient.phone,
            instance: recipient.instance,
            text,
          });
          if (delivery.status === "SENT" && delivery.sentNow) {
            result.whatsapp_sent++;
          } else if (
            delivery.status === "SENT" || delivery.status === "SKIPPED"
          ) result.skipped++;
          else {
            result.failures++;
            result.reasons.push(`${charge.id}: WhatsApp ${delivery.reason}`);
          }
        } else result.skipped++;
      } catch {
        result.failures++;
        result.reasons.push(`${charge.id}: WhatsApp unavailable`);
      }
      const email = await verifiedEmail(client, student, charge.tenant_id);
      if (!email) {
        result.failures++;
        result.reasons.push(`${charge.id}: financial_email_unverified`);
        continue;
      }
      // Releitura do Asaas após a espera do WhatsApp, antes da intenção de e-mail.
      const current = await deps.readProvider(charge);
      if (
        !dailyProviderEligible(charge, student, current, date) ||
        current.value !== provider.value ||
        current.dueDate !== provider.dueDate ||
        current.invoiceUrl !== provider.invoiceUrl
      ) {
        result.skipped++;
        continue;
      }
      const emailStatus = await deliverDailyEmail(
        client,
        charge,
        date,
        email.email,
        text,
        brandName,
      );
      if (emailStatus === "SENT") result.email_sent++;
      else if (emailStatus === "ALREADY_ATTEMPTED") result.skipped++;
      else {
        result.failures++;
        result.reasons.push(`${charge.id}: email ${emailStatus}`);
      }
    } catch {
      result.failures++;
      result.reasons.push(`${charge.id}: daily_collection_unavailable`);
    }
  }
  return result;
}
