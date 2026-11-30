/// <reference lib="deno.ns" />
// Cobrança dos alunos do professor (subconta Asaas). Só o dono do tenant.
// "list" lê o espelho do banco; "subscribe"/"cancel" falam com o Asaas.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authorizeRequest, methodNotAllowed } from "../_shared/request-auth.ts";
import { TeacherAsaasError } from "../_shared/teacher-asaas.ts";
import { type BillingDeps, cancel, subscribe } from "./core.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return methodNotAllowed(corsHeaders);
  const auth = await authorizeRequest(req, { corsHeaders, allowedRoles: ["SCHOOL_ADMIN"] });
  if (auth.ok === false) return auth.response;
  const tenantId = auth.context.profile?.tenant_id;
  if (!tenantId) return json({ error: "TENANT_SCOPE_REQUIRED" }, 403);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }
  const deps: BillingDeps = { admin: auth.context.admin, fetchImpl: fetch };

  try {
    switch (body.action) {
      case "subscribe":
        return json(await subscribe(deps, tenantId, body.subscription));
      case "cancel":
        return json(await cancel(deps, tenantId, body));
      case "list": {
        const month = typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month) ? body.month : null;
        let query = auth.context.admin
          .from("teacher_student_charges")
          .select("id, learner_id, value, net_value, due_date, billing_type, status, invoice_url, paid_at, description")
          .eq("tenant_id", tenantId)
          .order("due_date", { ascending: true })
          .limit(500);
        if (month) {
          const [y, m] = month.split("-").map(Number);
          const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
          query = query.gte("due_date", `${month}-01`).lte("due_date", end);
        }
        const { data, error } = await query;
        if (error) return json({ error: "DATABASE_ERROR" }, 500);
        return json({ charges: data ?? [] });
      }
      default:
        return json({ error: "UNKNOWN_ACTION" }, 400);
    }
  } catch (error) {
    if (error instanceof TeacherAsaasError) {
      const extra = error as TeacherAsaasError & { fields?: string[]; detail?: string };
      return json({ error: error.code, fields: extra.fields, detail: extra.detail }, error.status);
    }
    console.error("[teacher-asaas-billing] erro", { tenantId, name: (error as Error)?.name });
    return json({ error: "UNEXPECTED" }, 500);
  }
});
