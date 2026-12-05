/// <reference lib="deno.ns" />

/**
 * IA da central de vendedores (04/12/2026).
 *
 *   action "suggest": rascunho da próxima resposta para a conversa aberta. Só
 *     devolve o texto — quem envia é o vendedor, pela inbox, depois de ler.
 *   action "review": dá nota às conversas resolvidas que ainda não têm nota
 *     (até 10 por chamada). Só a gestão dispara; grava em
 *     `whatsapp_desk_reviews`, que alimenta o relatório de produção.
 *
 * Quem pode agir na conversa é decidido pelo banco (`desk_actor_can_work`),
 * o mesmo recorte da inbox: vendedor só nas dele e na fila do setor dele.
 * Nada aqui envia mensagem de WhatsApp.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { aiFetch as fetch, textAiKey } from "../_shared/ai-gateway.ts";
import {
  monthlyOfferLabel,
  resolveLeadMarket,
} from "../_shared/international-offers.ts";
import { parseAiUsage, recordAiUsage } from "../_shared/ai-usage.ts";
import {
  authorizeRequest,
  hasTenantAccess,
  methodNotAllowed,
} from "../_shared/request-auth.ts";
import {
  buildTranscript,
  cleanSuggestion,
  type DeskMessage,
  parseReview,
  reviewMessages,
  suggestionMessages,
  worthReviewing,
} from "./core.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = "anthropic/claude-haiku-5.5";
const MANAGER_ROLES = new Set(["SCHOOL_ADMIN", "SUPER_ADMIN", "COORDINATOR"]);
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function chat(
  messages: Array<{ role: string; content: string }>,
  maxTokens: number,
): Promise<{ text: string; payload: unknown } | null> {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${textAiKey()}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://system.wisewolflanguage.com.br",
        "X-Title": "Wise Wolf Central de Vendedores",
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.3,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(25_000),
    },
  );
  if (!response.ok) {
    console.warn("[desk-assistant] IA recusou", { status: response.status });
    return null;
  }
  const payload = await response.json().catch(() => null) as
    | { choices?: Array<{ message?: { content?: string } }> }
    | null;
  const text = payload?.choices?.[0]?.message?.content ?? "";
  return text ? { text, payload } : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return methodNotAllowed(corsHeaders);

  const auth = await authorizeRequest(req, {
    corsHeaders,
    allowedRoles: ["SCHOOL_ADMIN", "SUPER_ADMIN", "COORDINATOR", "COMMERCIAL"],
  });
  if (auth.ok === false) return auth.response;
  const { admin, profile, userId } = auth.context;
  if (!profile || !userId) return json({ error: "Sessão inválida" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const action = String(body.action ?? "");
  const tenantId = String(body.tenantId ?? "").trim();
  if (!tenantId || !hasTenantAccess(auth.context, tenantId)) {
    return json({ error: "Escola não autorizada" }, 403);
  }
  if (action !== "sandbox-market" && !textAiKey()) {
    return json({ error: "IA indisponível" }, 503);
  }

  const loadMessages = async (
    conversationId: string,
  ): Promise<DeskMessage[]> => {
    const { data, error } = await admin
      .from("whatsapp_messages")
      .select("direction, sender_kind, body, message_type, occurred_at")
      .eq("tenant_id", tenantId)
      .eq("conversation_id", conversationId)
      .order("occurred_at", { ascending: false })
      .limit(30);
    if (error) throw new Error("messages_lookup_failed");
    return (data ?? []) as DeskMessage[];
  };

  try {
    if (action === "sandbox-market") {
      if (Deno.env.get("INTERNATIONAL_CHECKOUT_SANDBOX") !== "1") {
        return json({ error: "Piloto indisponível" }, 404);
      }
      const conversationId = typeof body.conversationId === "string"
        ? body.conversationId
        : "";
      const declaredCountry = typeof body.declaredCountry === "string"
        ? body.declaredCountry.trim().toUpperCase()
        : null;
      if (
        !UUID.test(conversationId) ||
        (declaredCountry !== null && !/^[A-Z]{2}$/.test(declaredCountry))
      ) {
        return json({ error: "Conversa ou país inválido" }, 400);
      }
      const { data, error } = await admin.rpc("stripe_sandbox_desk_market", {
        p_actor_id: userId,
        p_tenant_id: tenantId,
        p_conversation_id: conversationId,
        p_declared_country: declaredCountry,
      });
      if (error?.code === "42501") {
        return json({ error: "Conversa não autorizada" }, 403);
      }
      if (error?.code === "P0002") {
        return json({ error: "Lead não vinculado à conversa" }, 409);
      }
      if (error) throw new Error("stripe_sandbox_desk_market_failed");
      const market = resolveLeadMarket(
        typeof data === "string" ? data : null,
        [],
      );
      if (market.action === "stripe_sandbox") {
        const price = monthlyOfferLabel(market.offer);
        return json({
          action: market.action,
          country: market.country,
          source: market.source,
          price,
          suggestedZone: market.offer.zone,
          suggestion:
            `A mensalidade é ${price} para duas aulas particulares de 30 minutos por semana. Qual é o país de cobrança e em qual cidade você prefere consultar os horários?`,
        });
      }
      if (market.action === "confirm_country") {
        return json({
          action: market.action,
          suggestion: "Em qual país você mora?",
        });
      }
      return json(market);
    }
    if (action === "suggest") {
      const conversationId = String(body.conversationId ?? "");
      if (!UUID.test(conversationId)) {
        return json({ error: "Conversa inválida" }, 400);
      }
      const { data: canWork, error: scopeError } = await admin.rpc(
        "desk_actor_can_work",
        {
          p_actor_id: userId,
          p_tenant_id: tenantId,
          p_conversation_id: conversationId,
        },
      );
      if (scopeError) {
        return json({ error: "Não foi possível validar a conversa" }, 503);
      }
      if (canWork !== true) {
        return json({ error: "Conversa não encontrada" }, 404);
      }

      let internationalContext: string | undefined;
      if (Deno.env.get("INTERNATIONAL_CHECKOUT_SANDBOX") === "1") {
        const { data, error } = await admin.rpc("stripe_sandbox_desk_market", {
          p_actor_id: userId,
          p_tenant_id: tenantId,
          p_conversation_id: conversationId,
        });
        if (error) throw new Error("stripe_sandbox_desk_market_failed");
        const market = resolveLeadMarket(
          typeof data === "string" ? data : null,
          [],
        );
        if (market.action === "stripe_sandbox") {
          internationalContext =
            `País de residência confirmado: ${market.country}. Catálogo do piloto: ${
              monthlyOfferLabel(market.offer)
            } para duas aulas 1:1 de 30 minutos por semana. Antes de sugerir checkout, confirme país de cobrança e cidade para exibir horários no fuso do lead. Não envie link ou anuncie horário sem confirmação da agenda.`;
        } else if (market.action === "human_handoff") {
          internationalContext =
            "O país confirmado não tem oferta no piloto. Encaminhe para a equipe sem informar preço nem link.";
        } else if (market.action === "confirm_country") {
          internationalContext =
            "Se o contato indicar que mora fora e o país ainda não estiver confirmado, pergunte onde mora. Não use DDI, página ou IP para confirmar o país nem estime preço.";
        }
      }
      const messages = await loadMessages(conversationId);
      if (messages.length === 0) return json({ suggestion: "" });
      const [{ data: tenant }, { data: seller }] = await Promise.all([
        admin.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
        admin.from("profiles").select("full_name").eq("id", userId)
          .maybeSingle(),
      ]);
      const result = await chat(
        suggestionMessages({
          schoolName: String(tenant?.name ?? "da escola"),
          sellerName: String(seller?.full_name ?? "a equipe").split(" ")[0],
          transcript: buildTranscript(messages),
          internationalContext,
        }),
        300,
      );
      if (!result) return json({ error: "A IA não respondeu agora" }, 503);
      void recordAiUsage(admin, {
        tenantId,
        userId,
        feature: "desk_suggest",
        model: MODEL,
        usage: parseAiUsage(result.payload),
      });
      return json({ suggestion: cleanSuggestion(result.text) });
    }

    if (action === "review") {
      if (!MANAGER_ROLES.has(profile.role)) {
        return json({ error: "Só a gestão avalia" }, 403);
      }
      const limit = Math.min(Math.max(Number(body.limit) || 10, 1), 10);
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data: resolved, error } = await admin
        .from("whatsapp_conversations")
        .select("id, resolved_at, assigned_to")
        .eq("tenant_id", tenantId)
        .eq("desk_status", "RESOLVIDA")
        .gte("resolved_at", since)
        .order("resolved_at", { ascending: false })
        .limit(100);
      if (error) throw new Error("resolved_lookup_failed");

      const { data: done } = await admin
        .from("whatsapp_desk_reviews")
        .select("conversation_id, resolved_at")
        .eq("tenant_id", tenantId)
        .gte("resolved_at", since);
      const reviewed = new Set(
        (done ?? []).map((r) =>
          `${r.conversation_id}|${new Date(r.resolved_at).getTime()}`
        ),
      );

      let created = 0;
      let skipped = 0;
      for (const conversation of resolved ?? []) {
        if (created >= limit) break;
        const key = `${conversation.id}|${
          new Date(conversation.resolved_at).getTime()
        }`;
        if (reviewed.has(key)) continue;
        const messages = await loadMessages(conversation.id);
        if (!worthReviewing(messages)) {
          skipped++;
          continue;
        }
        const result = await chat(
          reviewMessages(buildTranscript(messages)),
          200,
        );
        const scores = result ? parseReview(result.text) : null;
        if (!scores) {
          skipped++;
          continue;
        }
        void recordAiUsage(admin, {
          tenantId,
          userId,
          feature: "desk_review",
          model: MODEL,
          usage: parseAiUsage(result?.payload),
        });
        const { error: insertError } = await admin.from("whatsapp_desk_reviews")
          .upsert({
            tenant_id: tenantId,
            conversation_id: conversation.id,
            resolved_at: conversation.resolved_at,
            assignee_id: conversation.assigned_to,
            cordialidade: scores.cordialidade,
            clareza: scores.clareza,
            resolucao: scores.resolucao,
            tom: scores.tom,
            summary: scores.summary,
            model: MODEL,
          }, { onConflict: "conversation_id,resolved_at" });
        if (insertError) {
          console.error("[desk-assistant] nota não gravada", {
            code: insertError.code,
          });
          skipped++;
          continue;
        }
        created++;
      }
      return json({ reviewed: created, skipped });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (error) {
    console.error("[desk-assistant] falhou", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return json({ error: "Falha na IA da central" }, 500);
  }
});
