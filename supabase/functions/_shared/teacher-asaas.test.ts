import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  handleSubaccountWebhook,
} from "../asaas-subaccount-webhook/core.ts";
import { cancel, nextDueDate, subscribe, validateSubscribe } from "../teacher-asaas-billing/core.ts";
import { createSubaccount, validateCreateInput } from "../teacher-asaas-onboarding/core.ts";
import { sha256Hex, TeacherAsaasError, teacherAsaasEnvironment } from "./teacher-asaas.ts";

type Call = { fn: string; args: Record<string, unknown> };
const LEARNER = "11111111-2222-4333-8444-555555555555";

function fakeAdmin(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const calls: Call[] = [];
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const h = handlers[fn];
      if (!h) return Promise.resolve({ data: null, error: { message: `no handler ${fn}` } });
      try {
        return Promise.resolve({ data: h(args), error: null });
      } catch (e) {
        return Promise.resolve({ data: null, error: { message: (e as Error).message } });
      }
    },
  };
}

function fakeFetch(routes: Record<string, (body: unknown) => { status?: number; body: unknown }>) {
  const seen: Array<{ method: string; url: string; key: string | null; body: unknown }> = [];
  const impl = (url: string, init?: RequestInit) => {
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const key = (init?.headers as Record<string, string>)?.access_token ?? null;
    seen.push({ method, url, key, body });
    const path = new URL(url).pathname.replace(/^\/v3/, "");
    const handler = routes[`${method} ${path}`];
    const res = handler ? handler(body) : { status: 404, body: { errors: [{ code: "not_found" }] } };
    return Promise.resolve(new Response(JSON.stringify(res.body), { status: res.status ?? 200 }));
  };
  return { impl, seen };
}

const integrationFor = (tenant: string, key: string) => () => ({
  integrationId: "int-1",
  tenantId: tenant,
  provider: "asaas",
  mode: "PLATFORM_MANAGED_SUBACCOUNT",
  version: 1,
  environment: "sandbox",
  apiKey: key,
});

Deno.test("ambiente padrão é sandbox; produção só explícita", () => {
  assertEquals(teacherAsaasEnvironment(() => undefined), "sandbox");
  assertEquals(teacherAsaasEnvironment(() => "prod"), "sandbox");
  assertEquals(teacherAsaasEnvironment(() => "production"), "production");
});

Deno.test("cadastro da subconta: CPF pede nascimento; CNPJ pede tipo", () => {
  const base = {
    name: "Ana Prof",
    email: "ana@example.com",
    mobilePhone: "11999998888",
    incomeValue: 3000,
    address: "Rua A",
    addressNumber: "10",
    province: "Centro",
    postalCode: "12345-678",
  };
  const err = (() => {
    try {
      validateCreateInput({ ...base, cpfCnpj: "123.456.789-01" });
    } catch (e) {
      return e as TeacherAsaasError & { fields?: string[] };
    }
  })();
  assert(err?.fields?.includes("birthDate"));
  const ok = validateCreateInput({ ...base, cpfCnpj: "12345678901", birthDate: "1990-01-31" });
  assertEquals(ok.cpfCnpj, "12345678901");
  assertEquals(ok.postalCode, "12345678");
  const cnpjErr = (() => {
    try {
      validateCreateInput({ ...base, cpfCnpj: "12345678000199" });
    } catch (e) {
      return e as TeacherAsaasError & { fields?: string[] };
    }
  })();
  assert(cnpjErr?.fields?.includes("companyType"));
});

Deno.test("cria subconta no sandbox com a chave RAIZ do sandbox, webhook com token e grava só o hash", async () => {
  let stored: Record<string, unknown> = {};
  const admin = fakeAdmin({
    teacher_asaas_account_status: () => null,
    store_teacher_asaas_subaccount: (a) => {
      stored = a;
      return { onboardingStatus: "AWAITING_DOCUMENTS" };
    },
  });
  const f = fakeFetch({
    "POST /accounts": () => ({ body: { id: "acc_1", walletId: "wal_1", apiKey: "$aact_sub_key_123456789" } }),
  });
  const out = await createSubaccount(
    {
      admin,
      fetchImpl: f.impl,
      environment: "sandbox",
      getEnv: (n) => (n === "ASAAS_SANDBOX_ROOT_KEY" ? "root_sandbox_key" : n === "ASAAS_ACCESS_TOKEN" ? "PROD_ROOT" : undefined),
      webhookUrl: "https://api.example/functions/v1/asaas-subaccount-webhook",
    },
    "t-prof",
    "user-1",
    {
      name: "Ana Prof",
      email: "ana@example.com",
      cpfCnpj: "12345678901",
      birthDate: "1990-01-31",
      mobilePhone: "11999998888",
      incomeValue: 3000,
      address: "Rua A",
      addressNumber: "10",
      province: "Centro",
      postalCode: "12345678",
    },
  );
  assertEquals(out.account, { onboardingStatus: "AWAITING_DOCUMENTS" });
  assertEquals(f.seen[0].url, "https://api-sandbox.asaas.com/v3/accounts");
  assertEquals(f.seen[0].key, "root_sandbox_key");
  const hook = (f.seen[0].body as { webhooks: Array<{ authToken: string; url: string }> }).webhooks[0];
  assertEquals(hook.url, "https://api.example/functions/v1/asaas-subaccount-webhook");
  assertEquals(stored.p_webhook_token_sha256, await sha256Hex(hook.authToken));
  assertEquals(stored.p_api_key, "$aact_sub_key_123456789");
  assertEquals(stored.p_environment, "sandbox");
});

Deno.test("subconta já existente não chama o Asaas", async () => {
  const admin = fakeAdmin({ teacher_asaas_account_status: () => ({ onboardingStatus: "APPROVED" }) });
  const f = fakeFetch({});
  await assertRejects(
    () =>
      createSubaccount(
        { admin, fetchImpl: f.impl, environment: "sandbox", getEnv: () => "k", webhookUrl: "https://x" },
        "t-prof",
        "u",
        {
          name: "Ana Prof",
          email: "ana@example.com",
          cpfCnpj: "12345678901",
          birthDate: "1990-01-31",
          mobilePhone: "11999998888",
          incomeValue: 1,
          address: "Rua A",
          addressNumber: "1",
          province: "Centro",
          postalCode: "12345678",
        },
      ),
    TeacherAsaasError,
    "SUBACCOUNT_ALREADY_EXISTS",
  );
  assertEquals(f.seen.length, 0);
});

Deno.test("vencimento: próximo dia válido, fevereiro curto e virada de ano", () => {
  assertEquals(nextDueDate(10, new Date("2026-11-30T15:00:00Z")), "2026-12-10");
  assertEquals(nextDueDate(28, new Date("2027-01-31T15:00:00Z")), "2027-02-28");
  assertEquals(nextDueDate(5, new Date("2026-12-20T15:00:00Z")), "2027-01-05");
  assertEquals(nextDueDate(15, new Date("2026-11-10T12:00:00Z")), "2026-11-15");
});

Deno.test("assinatura: confere o aluno no banco antes de criar cliente; usa a chave da subconta", async () => {
  const admin = fakeAdmin({
    resolve_teacher_asaas_integration: integrationFor("t-prof", "sub_key_prof_A_123456"),
    teacher_asaas_customer_for_learner: () => null,
    bind_teacher_asaas_customer: (a) => a.p_asaas_customer_id,
  });
  const f = fakeFetch({
    "POST /customers": () => ({ body: { id: "cus_123" } }),
    "POST /subscriptions": (b) => ({ body: { id: "sub_9", nextDueDate: (b as { nextDueDate: string }).nextDueDate, status: "ACTIVE" } }),
  });
  const out = await subscribe(
    { admin, fetchImpl: f.impl },
    "t-prof",
    { learnerId: LEARNER, payerName: "Mãe do Aluno", payerCpfCnpj: "123.456.789-01", value: 150, dueDay: 10 },
    new Date("2026-11-30T15:00:00Z"),
  );
  assertEquals(out.subscriptionId, "sub_9");
  assertEquals(out.nextDueDate, "2026-12-10");
  assert(f.seen.every((s) => s.key === "sub_key_prof_A_123456"));
  assertEquals(f.seen.map((s) => s.url.split("/v3")[1]), ["/customers", "/subscriptions"]);
  const sub = f.seen[1].body as Record<string, unknown>;
  assertEquals(sub.customer, "cus_123");
  assertEquals(sub.billingType, "UNDEFINED");
  assertEquals(sub.cycle, "MONTHLY");
});

Deno.test("assinatura: aluno de outro tenant é recusado sem chamar o Asaas", async () => {
  const admin = fakeAdmin({
    resolve_teacher_asaas_integration: integrationFor("t-prof", "sub_key_prof_A_123456"),
    teacher_asaas_customer_for_learner: () => {
      throw new Error("learner_not_in_tenant");
    },
  });
  const f = fakeFetch({});
  await assertRejects(
    () =>
      subscribe({ admin, fetchImpl: f.impl }, "t-prof", {
        learnerId: LEARNER,
        payerName: "Fulano",
        payerCpfCnpj: "12345678901",
        value: 100,
        dueDay: 5,
      }),
    TeacherAsaasError,
    "LEARNER_NOT_IN_TENANT",
  );
  assertEquals(f.seen.length, 0);
});

Deno.test("validação da assinatura recusa valor, dia e CPF ruins", () => {
  try {
    validateSubscribe({ learnerId: "x", payerName: "A", payerCpfCnpj: "1", value: 1, dueDay: 31 });
    throw new Error("devia recusar");
  } catch (e) {
    const fields = (e as { fields?: string[] }).fields || [];
    for (const f of ["learnerId", "payerName", "payerCpfCnpj", "value", "dueDay"]) assert(fields.includes(f), f);
  }
});

Deno.test("cancelar: assinatura de outro cliente é recusada", async () => {
  const admin = fakeAdmin({
    resolve_teacher_asaas_integration: integrationFor("t-prof", "sub_key_prof_A_123456"),
    teacher_asaas_customer_for_learner: () => "cus_A",
  });
  const f = fakeFetch({
    "GET /subscriptions/sub_X": () => ({ body: { id: "sub_X", customer: "cus_OUTRO" } }),
  });
  await assertRejects(
    () => cancel({ admin, fetchImpl: f.impl }, "t-prof", { subscriptionId: "sub_X", learnerId: LEARNER }),
    TeacherAsaasError,
    "SUBSCRIPTION_NOT_OF_LEARNER",
  );
  assert(!f.seen.some((s) => s.method === "DELETE"));
});

Deno.test("webhook: sem token ou com token errado, 401 e nada no banco", async () => {
  const admin = fakeAdmin({ teacher_asaas_tenant_for_webhook: () => null });
  const f = fakeFetch({});
  const r1 = await handleSubaccountWebhook({ admin, fetchImpl: f.impl }, null, {});
  assertEquals(r1.status, 401);
  const r2 = await handleSubaccountWebhook({ admin, fetchImpl: f.impl }, "x".repeat(64), {
    event: "PAYMENT_RECEIVED",
    payment: { id: "pay_1" },
  });
  assertEquals(r2.status, 401);
  assert(!admin.calls.some((c) => c.fn === "upsert_teacher_student_charge"));
});

Deno.test("webhook: relê o pagamento com a chave da subconta e espelha; repetido não reprocessa", async () => {
  const token = "t".repeat(64);
  const hash = await sha256Hex(token);
  const seenEvents = new Set<string>();
  const admin = fakeAdmin({
    teacher_asaas_tenant_for_webhook: (a) => (a.p_token_sha256 === hash ? { tenantId: "t-prof", environment: "sandbox" } : null),
    claim_teacher_asaas_webhook_event: (a) => {
      const k = `${a.p_tenant_id}:${a.p_event_id}`;
      if (seenEvents.has(k)) return false;
      seenEvents.add(k);
      return true;
    },
    resolve_teacher_asaas_integration: integrationFor("t-prof", "sub_key_prof_A_123456"),
    upsert_teacher_student_charge: () => "row-1",
    finish_teacher_asaas_webhook_event: () => null,
  });
  const f = fakeFetch({
    "GET /payments/pay_1": () => ({ body: { id: "pay_1", customer: "cus_A", value: 150, status: "RECEIVED", dueDate: "2026-12-10" } }),
  });
  const payload = { id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1", status: "RECEIVED", value: 9999 } };
  const r = await handleSubaccountWebhook({ admin, fetchImpl: f.impl }, token, payload);
  assertEquals(r.status, 200);
  const upsert = admin.calls.find((c) => c.fn === "upsert_teacher_student_charge");
  // O valor gravado é o relido no Asaas (150), não o do corpo do webhook (9999).
  assertEquals((upsert?.args.p_payment as { value: number }).value, 150);
  assertEquals(f.seen[0].key, "sub_key_prof_A_123456");
  const again = await handleSubaccountWebhook({ admin, fetchImpl: f.impl }, token, payload);
  assertEquals(again.body, { duplicate: true });
  assertEquals(f.seen.length, 1);
});

Deno.test("webhook: falha ao reler libera o evento para o reenvio", async () => {
  const token = "u".repeat(64);
  const hash = await sha256Hex(token);
  const admin = fakeAdmin({
    teacher_asaas_tenant_for_webhook: (a) => (a.p_token_sha256 === hash ? { tenantId: "t-prof" } : null),
    claim_teacher_asaas_webhook_event: () => true,
    resolve_teacher_asaas_integration: integrationFor("t-prof", "sub_key_prof_A_123456"),
    release_teacher_asaas_webhook_event: () => null,
  });
  const f = fakeFetch({ "GET /payments/pay_2": () => ({ status: 500, body: {} }) });
  const r = await handleSubaccountWebhook({ admin, fetchImpl: f.impl }, token, {
    id: "evt_2",
    event: "PAYMENT_CONFIRMED",
    payment: { id: "pay_2" },
  });
  assertEquals(r.status, 500);
  assert(admin.calls.some((c) => c.fn === "release_teacher_asaas_webhook_event"));
});
