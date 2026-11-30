// Cobrança do professor na SUBCONTA Asaas dele (Fase 6 do plano-professor-completo).
//
// Caminho separado do da escola: não usa resolveAsaasIntegration (que continua
// trancado no school-wise-wolf). Aqui a chave vem de
// public.resolve_teacher_asaas_integration, que só serve tenant `teacher` com
// conexão PLATFORM_MANAGED_SUBACCOUNT, e nunca libera transferência.
//
// Ambiente: TEACHER_ASAAS_ENVIRONMENT = "sandbox" (padrão) | "production".
// Produção só depois do OK do Vinícius; sem a variável, tudo vai ao sandbox.

export type TeacherAsaasEnvironment = "sandbox" | "production";

export type TeacherAsaasPurpose =
  | "customer.create"
  | "customer.read"
  | "customer.update"
  | "payment.create"
  | "payment.read"
  | "payment.update"
  | "payment.delete"
  | "subscription.create"
  | "subscription.read"
  | "subscription.update"
  | "subscription.delete"
  | "account.read"
  | "payment.event";

export type TeacherAsaasIntegration = {
  integrationId: string;
  tenantId: string;
  environment: TeacherAsaasEnvironment;
  baseUrl: string;
  apiKey: string;
  version: number;
};

export type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export class TeacherAsaasError extends Error {
  constructor(readonly code: string, readonly status = 400) {
    super(code);
    this.name = "TeacherAsaasError";
  }
}

export const ASAAS_BASE_URL: Record<TeacherAsaasEnvironment, string> = {
  sandbox: "https://api-sandbox.asaas.com/v3",
  production: "https://api.asaas.com/v3",
};

export function teacherAsaasEnvironment(
  getEnv: (name: string) => string | undefined = (n) => Deno.env.get(n),
): TeacherAsaasEnvironment {
  return getEnv("TEACHER_ASAAS_ENVIRONMENT")?.trim() === "production"
    ? "production"
    : "sandbox";
}

/** Chave da conta RAIZ que cria subcontas, no ambiente escolhido. */
export function rootAsaasKey(
  environment: TeacherAsaasEnvironment,
  getEnv: (name: string) => string | undefined = (n) => Deno.env.get(n),
): string {
  const key = environment === "production"
    ? getEnv("ASAAS_ACCESS_TOKEN") || getEnv("ASAAS_API_KEY")
    : getEnv("ASAAS_SANDBOX_ROOT_KEY");
  const trimmed = (key || "").trim();
  if (!trimmed) throw new TeacherAsaasError("ROOT_KEY_UNAVAILABLE", 503);
  return trimmed;
}

export async function resolveTeacherAsaasIntegration(
  admin: RpcClient,
  tenantId: string,
  purpose: TeacherAsaasPurpose,
): Promise<TeacherAsaasIntegration> {
  if (!tenantId || typeof tenantId !== "string") {
    throw new TeacherAsaasError("TENANT_SCOPE_REQUIRED", 400);
  }
  const { data, error } = await admin.rpc(
    "resolve_teacher_asaas_integration",
    { p_tenant_id: tenantId, p_purpose: purpose },
  );
  if (error || !data || typeof data !== "object") {
    throw new TeacherAsaasError("INTEGRATION_UNAVAILABLE", 409);
  }
  const row = data as Record<string, unknown>;
  const environment = row.environment === "production"
    ? "production"
    : row.environment === "sandbox"
    ? "sandbox"
    : null;
  if (
    !environment || row.tenantId !== tenantId ||
    row.mode !== "PLATFORM_MANAGED_SUBACCOUNT" ||
    typeof row.apiKey !== "string" || row.apiKey.length < 16
  ) {
    throw new TeacherAsaasError("INTEGRATION_RESOLUTION_INVALID", 409);
  }
  return {
    integrationId: String(row.integrationId),
    tenantId,
    environment,
    baseUrl: ASAAS_BASE_URL[environment],
    apiKey: row.apiKey,
    version: Number(row.version) || 1,
  };
}

/** Chamada ao Asaas que nunca devolve a chave nem o corpo cru em erro. */
export async function asaasCall<T = Record<string, unknown>>(
  fetchImpl: FetchLike,
  baseUrl: string,
  apiKey: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetchImpl(`${baseUrl}${path}`, {
    method,
    headers: {
      access_token: apiKey,
      "Content-Type": "application/json",
      "User-Agent": "wise-wolf-teacher-billing",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const errors = (parsed as { errors?: Array<{ code?: string; description?: string }> } | null)
      ?.errors;
    const first = Array.isArray(errors) && errors[0] ? errors[0] : null;
    const err = new TeacherAsaasError(
      `ASAAS_${response.status}${first?.code ? `_${first.code}` : ""}`,
      response.status >= 500 ? 502 : 422,
    );
    (err as TeacherAsaasError & { detail?: string }).detail = first?.description
      ?.slice(0, 300);
    throw err;
  }
  return (parsed ?? {}) as T;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const onlyDigits = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\D/g, "") : "";

/** Comparação de tempo constante para tokens em hexadecimal. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
