/// <reference lib="deno.ns" />
// Subconta Asaas do professor (tenant `teacher`). Só o dono (SCHOOL_ADMIN do
// próprio tenant). Nunca devolve chave nem token.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authorizeRequest, methodNotAllowed } from "../_shared/request-auth.ts";
import { TeacherAsaasError, teacherAsaasEnvironment } from "../_shared/teacher-asaas.ts";
import { createSubaccount, getStatus, type OnboardingDeps, refreshOnboarding } from "./core.ts";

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
  const actorId = auth.context.userId;
  if (!tenantId || !actorId) return json({ error: "TENANT_SCOPE_REQUIRED" }, 403);

  const publicBase = (Deno.env.get("SUPABASE_PUBLIC_URL") || Deno.env.get("SUPABASE_URL") || "")
    .replace(/\/+$/, "");
  const deps: OnboardingDeps = {
    admin: auth.context.admin,
    fetchImpl: fetch,
    environment: teacherAsaasEnvironment(),
    getEnv: (n) => Deno.env.get(n),
    webhookUrl: `${publicBase}/functions/v1/asaas-subaccount-webhook`,
  };

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  try {
    switch (body.action) {
      case "status":
        return json(await getStatus(deps, tenantId));
      case "create":
        return json(await createSubaccount(deps, tenantId, actorId, body.account));
      case "refresh":
        return json(await refreshOnboarding(deps, tenantId));
      default:
        return json({ error: "UNKNOWN_ACTION" }, 400);
    }
  } catch (error) {
    if (error instanceof TeacherAsaasError) {
      const extra = error as TeacherAsaasError & {
        fields?: string[];
        detail?: string;
        asaasAccountId?: string;
      };
      if (error.code === "SUBACCOUNT_CREATED_NOT_STORED") {
        console.error("[teacher-asaas-onboarding] subconta criada sem gravar", {
          tenantId,
          asaasAccountId: extra.asaasAccountId,
        });
      }
      return json(
        { error: error.code, fields: extra.fields, detail: extra.detail },
        error.status,
      );
    }
    console.error("[teacher-asaas-onboarding] erro", { tenantId, name: (error as Error)?.name });
    return json({ error: "UNEXPECTED" }, 500);
  }
});
