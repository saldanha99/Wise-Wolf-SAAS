// Abertura e acompanhamento da subconta Asaas do professor.
// Ações: "status" | "create" | "refresh" (cadastro/documentos no Asaas).
import {
  ASAAS_BASE_URL,
  asaasCall,
  type FetchLike,
  onlyDigits,
  randomToken,
  resolveTeacherAsaasIntegration,
  rootAsaasKey,
  type RpcClient,
  sha256Hex,
  TeacherAsaasError,
  type TeacherAsaasEnvironment,
} from "../_shared/teacher-asaas.ts";

export const SUBACCOUNT_WEBHOOK_EVENTS = [
  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_RESTORED",
  "PAYMENT_REFUNDED",
  "PAYMENT_RECEIVED_IN_CASH_UNDONE",
  "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_CHARGEBACK_DISPUTE",
  "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
];

export type CreateInput = {
  name: string;
  email: string;
  cpfCnpj: string;
  birthDate?: string;
  companyType?: string;
  mobilePhone: string;
  incomeValue: number;
  address: string;
  addressNumber: string;
  complement?: string;
  province: string;
  postalCode: string;
};

export function validateCreateInput(raw: unknown): CreateInput {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: string, max = 200) =>
    typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : "";
  const cpfCnpj = onlyDigits(b.cpfCnpj);
  const input: CreateInput = {
    name: str("name", 120),
    email: str("email", 160).toLowerCase(),
    cpfCnpj,
    birthDate: str("birthDate", 10) || undefined,
    companyType: str("companyType", 20) || undefined,
    mobilePhone: onlyDigits(b.mobilePhone),
    incomeValue: Number(b.incomeValue),
    address: str("address", 160),
    addressNumber: str("addressNumber", 20),
    complement: str("complement", 80) || undefined,
    province: str("province", 80),
    postalCode: onlyDigits(b.postalCode),
  };
  const problems: string[] = [];
  if (input.name.length < 3) problems.push("name");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) problems.push("email");
  if (!(cpfCnpj.length === 11 || cpfCnpj.length === 14)) problems.push("cpfCnpj");
  if (cpfCnpj.length === 11 && !/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate || "")) {
    problems.push("birthDate");
  }
  if (
    cpfCnpj.length === 14 &&
    !["MEI", "LIMITED", "INDIVIDUAL", "ASSOCIATION"].includes(input.companyType || "")
  ) problems.push("companyType");
  if (input.mobilePhone.length < 10 || input.mobilePhone.length > 11) problems.push("mobilePhone");
  if (!Number.isFinite(input.incomeValue) || input.incomeValue <= 0) problems.push("incomeValue");
  if (input.address.length < 3) problems.push("address");
  if (!input.addressNumber) problems.push("addressNumber");
  if (input.province.length < 2) problems.push("province");
  if (input.postalCode.length !== 8) problems.push("postalCode");
  if (problems.length) {
    const err = new TeacherAsaasError("INVALID_FIELDS", 400);
    (err as TeacherAsaasError & { fields?: string[] }).fields = problems;
    throw err;
  }
  return input;
}

export type OnboardingDeps = {
  admin: RpcClient;
  fetchImpl: FetchLike;
  environment: TeacherAsaasEnvironment;
  getEnv: (name: string) => string | undefined;
  webhookUrl: string;
};

async function rpcJson(admin: RpcClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    const message = String((error as { message?: string }).message || "");
    if (message.includes("teacher_subaccount_already_exists")) {
      throw new TeacherAsaasError("SUBACCOUNT_ALREADY_EXISTS", 409);
    }
    if (message.includes("asaas_subaccount_requires_teacher_tenant")) {
      throw new TeacherAsaasError("NOT_A_TEACHER_TENANT", 403);
    }
    throw new TeacherAsaasError("DATABASE_ERROR", 500);
  }
  return data;
}

export async function getStatus(deps: OnboardingDeps, tenantId: string) {
  const data = await rpcJson(deps.admin, "teacher_asaas_account_status", {
    p_tenant_id: tenantId,
  });
  return { account: data ?? null };
}

export async function createSubaccount(
  deps: OnboardingDeps,
  tenantId: string,
  actorId: string,
  raw: unknown,
) {
  const input = validateCreateInput(raw);
  const existing = await getStatus(deps, tenantId);
  if (existing.account) throw new TeacherAsaasError("SUBACCOUNT_ALREADY_EXISTS", 409);

  const webhookToken = randomToken(32);
  const webhookHash = await sha256Hex(webhookToken);
  const rootKey = rootAsaasKey(deps.environment, deps.getEnv);

  const created = await asaasCall<{ id?: string; walletId?: string; apiKey?: string }>(
    deps.fetchImpl,
    ASAAS_BASE_URL[deps.environment],
    rootKey,
    "POST",
    "/accounts",
    {
      name: input.name,
      email: input.email,
      cpfCnpj: input.cpfCnpj,
      birthDate: input.birthDate,
      companyType: input.cpfCnpj.length === 14 ? input.companyType : undefined,
      mobilePhone: input.mobilePhone,
      incomeValue: input.incomeValue,
      address: input.address,
      addressNumber: input.addressNumber,
      complement: input.complement,
      province: input.province,
      postalCode: input.postalCode,
      webhooks: [{
        name: "Wise Wolf Hub",
        url: deps.webhookUrl,
        email: input.email,
        sendType: "SEQUENTIALLY",
        interrupted: false,
        enabled: true,
        apiVersion: 3,
        authToken: webhookToken,
        events: SUBACCOUNT_WEBHOOK_EVENTS,
      }],
    },
  );
  if (!created.id || !created.walletId || !created.apiKey) {
    throw new TeacherAsaasError("ASAAS_INCOMPLETE_ACCOUNT", 502);
  }

  const args = {
    p_tenant_id: tenantId,
    p_environment: deps.environment,
    p_api_key: created.apiKey,
    p_asaas_account_id: created.id,
    p_wallet_id: created.walletId,
    p_webhook_token_sha256: webhookHash,
    p_actor_id: actorId,
  };
  // A subconta já existe no Asaas: se gravar falhar, tenta de novo uma vez.
  // Se falhar de novo, devolve o id da conta (sem a chave) para recuperação
  // manual pelo suporte do Asaas.
  try {
    return { account: await rpcJson(deps.admin, "store_teacher_asaas_subaccount", args) };
  } catch (first) {
    if (first instanceof TeacherAsaasError && first.code === "SUBACCOUNT_ALREADY_EXISTS") throw first;
    try {
      return { account: await rpcJson(deps.admin, "store_teacher_asaas_subaccount", args) };
    } catch {
      const err = new TeacherAsaasError("SUBACCOUNT_CREATED_NOT_STORED", 500);
      (err as TeacherAsaasError & { asaasAccountId?: string }).asaasAccountId = created.id;
      throw err;
    }
  }
}

/** Lê o cadastro no Asaas com a chave da subconta e devolve os links de documentos. */
export async function refreshOnboarding(deps: OnboardingDeps, tenantId: string) {
  const integration = await resolveTeacherAsaasIntegration(deps.admin, tenantId, "account.read");
  const status = await asaasCall<{ general?: string }>(
    deps.fetchImpl,
    integration.baseUrl,
    integration.apiKey,
    "GET",
    "/myAccount/status",
  );
  const general = String(status.general || "").toUpperCase();
  const mapped = general === "APPROVED"
    ? "APPROVED"
    : general === "REJECTED"
    ? "REJECTED"
    : "AWAITING_DOCUMENTS";
  await rpcJson(deps.admin, "set_teacher_asaas_onboarding_status", {
    p_tenant_id: tenantId,
    p_status: mapped,
  });

  let documents: Array<{ title: string; status: string; onboardingUrl: string | null }> = [];
  if (mapped !== "APPROVED") {
    const docs = await asaasCall<{ data?: Array<Record<string, unknown>> }>(
      deps.fetchImpl,
      integration.baseUrl,
      integration.apiKey,
      "GET",
      "/myAccount/documents",
    );
    documents = (docs.data || []).map((d) => ({
      title: String(d.title || d.type || "Documento"),
      status: String(d.status || ""),
      onboardingUrl: typeof d.onboardingUrl === "string" ? d.onboardingUrl : null,
    }));
  }
  return { onboardingStatus: mapped, documents };
}
