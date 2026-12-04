/// <reference lib="deno.ns" />

/**
 * Cria a conta de um vendedor da central (papel COMMERCIAL) — 04/12/2026.
 *
 * Espelha `create-teacher-account`: só a direção cria, na própria escola; a
 * senha inicial é aleatória e o vendedor recebe o e-mail de ativação. A conta
 * já nasce na equipe da central (`whatsapp_desk_members`, setor Vendas), então
 * entra na distribuição assim que ativar o acesso.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  authorizeRequest,
  hasTenantAccess,
  methodNotAllowed,
} from "../_shared/request-auth.ts";
import {
  secureInitialPassword,
  sendAccountActivation,
} from "../_shared/account-invite.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const QUEUE = /^[A-Z_]{2,20}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return methodNotAllowed(corsHeaders);

  const auth = await authorizeRequest(req, {
    corsHeaders,
    allowedRoles: ["SCHOOL_ADMIN", "SUPER_ADMIN"],
  });
  if (auth.ok === false) return auth.response;

  try {
    const body = await req.json();
    const name = typeof body.name === "string"
      ? body.name.trim().slice(0, 120)
      : "";
    const email = typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    const tenantId = typeof body.tenantId === "string"
      ? body.tenantId.trim()
      : "";
    const phone = typeof body.phone === "string"
      ? body.phone.replace(/\D/g, "").slice(0, 15)
      : "";
    const queues = Array.isArray(body.queues)
      ? body.queues.map(String).filter((q: string) => QUEUE.test(q)).slice(0, 8)
      : ["VENDAS"];

    if (!name || !EMAIL.test(email) || !tenantId) {
      return json({ error: "Nome, e-mail e escola são obrigatórios" }, 400);
    }
    if (!hasTenantAccess(auth.context, tenantId)) {
      return json({ error: "Não é possível criar conta em outra escola" }, 403);
    }

    const admin = auth.context.admin;
    const { data: tenant, error: tenantError } = await admin
      .from("tenants").select("id").eq("id", tenantId).maybeSingle();
    if (tenantError) {
      return json({ error: "Não foi possível validar a escola" }, 500);
    }
    if (!tenant) return json({ error: "Escola não encontrada" }, 404);

    const { data: authData, error: authError } = await admin.auth.admin
      .createUser({
        email,
        password: secureInitialPassword(),
        email_confirm: true,
        user_metadata: {
          full_name: name,
          role: "COMMERCIAL",
          tenant_id: tenantId,
        },
      });
    if (authError || !authData.user) {
      return json({
        error: authError?.message || "Não foi possível criar o usuário",
      }, 400);
    }

    const userId = authData.user.id;
    const { error: profileError } = await admin.from("profiles").upsert({
      id: userId,
      full_name: name,
      email,
      role: "COMMERCIAL",
      tenant_id: tenantId,
      phone: phone || null,
      created_at: new Date().toISOString(),
    });
    if (profileError) {
      console.error("Commercial profile creation failed", {
        code: profileError.code,
      });
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return json({ error: "Não foi possível criar o perfil" }, 500);
    }

    // O perfil cria o vínculo com a escola (trigger); a equipe da central vem
    // logo em seguida para o vendedor já entrar na distribuição.
    const { error: memberError } = await admin.from("whatsapp_desk_members")
      .upsert({
        tenant_id: tenantId,
        user_id: userId,
        queues: queues.length ? queues : ["VENDAS"],
        available: true,
        active: true,
        capacity: 8,
      });
    if (memberError) {
      console.warn("Commercial desk membership failed", {
        code: memberError.code,
      });
    }

    try {
      await sendAccountActivation(admin, {
        email,
        name,
        accountLabel: "vendedor",
      });
    } catch (activationError) {
      console.error("Commercial activation delivery failed", {
        message: activationError instanceof Error
          ? activationError.message
          : "unknown error",
      });
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
      return json(
        { error: "Não foi possível enviar o e-mail de ativação" },
        502,
      );
    }

    return json({
      userId,
      deskMember: !memberError,
      message: "Conta do vendedor criada; e-mail de ativação enviado",
    });
  } catch (error) {
    console.error("Create commercial account failed", {
      message: error instanceof Error ? error.message : "unknown error",
    });
    return json({ error: "Requisição inválida" }, 400);
  }
});
