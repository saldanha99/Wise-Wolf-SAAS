/**
 * IA de texto do Wolfie (wolfie-brain: modo Clássico e análise pós-turno).
 *
 * 02/12/2026 (Vinícius: "o Wolf tem que ser com a chave da OpenAI"): o chat do
 * Wolfie vai direto à OpenAI com a OPENAI_API_KEY da Wise Wolf (a mesma da voz,
 * TTS, transcrição e embeddings). As OUTRAS funções de texto continuam na
 * ponte `_shared/ai-gateway.ts` (Anthropic + reserva no OpenRouter).
 *
 * Modelo: gpt-6-luna (US$ 0,10 entrada / 0,50 saída / 0,01 cache por 1M), o
 * mesmo preço do Claude Haiku 5.5 que o Wolfie usava, com o raciocínio
 * desligado (reasoning_effort "none") para responder rápido. Troca sem código:
 * WOLFIE_OPENAI_MODEL=<modelo gpt-*> (precisa de preço em ai_model_pricing).
 *
 * Volta à rota antiga sem código: WOLFIE_TEXT_PROVIDER=gateway no
 * .env.functions (e recriar o container de funções).
 *
 * O wolfie-brain continua montando o pedido no formato do chat do OpenRouter
 * (formato OpenAI) e importa `wolfieAiFetch` como `fetch`. Só o endereço do
 * chat do OpenRouter é desviado para a OpenAI; o resto (embeddings,
 * transcrição, Supabase…) segue para a ponte, que já trata cada caso.
 */
import { aiFetch, textAiKey } from "./ai-gateway.ts";

const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
export const WOLFIE_OPENAI_DEFAULT_MODEL = "gpt-6-luna";

export type WolfieTextProvider = "openai" | "gateway";

/** OpenAI por padrão; "gateway" volta à ponte Anthropic/OpenRouter. */
export function wolfieTextProvider(): WolfieTextProvider {
  const raw = (Deno.env.get("WOLFIE_TEXT_PROVIDER") ?? "").trim().toLowerCase();
  return raw === "gateway" ? "gateway" : "openai";
}

/** Modelo da OpenAI; valor fora do padrão gpt-* cai no padrão. */
export function wolfieOpenAiModel(): string {
  const raw = (Deno.env.get("WOLFIE_OPENAI_MODEL") ?? "").trim();
  return /^gpt-[a-z0-9][a-z0-9.-]{0,60}$/i.test(raw)
    ? raw
    : WOLFIE_OPENAI_DEFAULT_MODEL;
}

/** Chave que o wolfie-brain checa antes de chamar a IA de texto. */
export function wolfieTextAiKey(): string {
  return wolfieTextProvider() === "openai"
    ? (Deno.env.get("OPENAI_API_KEY") ?? "").trim()
    : textAiKey();
}

/** Rótulo do provedor em ai_usage_events. */
export function wolfieUsageProvider(): string {
  return wolfieTextProvider() === "openai" ? "openai" : "openrouter";
}

/**
 * Modelos a tentar. Na OpenAI: o mesmo modelo duas vezes (uma nova tentativa
 * para falha passageira); na ponte: a lista antiga do wolfie-brain.
 */
export function wolfieModelsToTry(gatewayModels: string[]): string[] {
  if (wolfieTextProvider() === "gateway") return gatewayModels;
  const model = wolfieOpenAiModel();
  return [model, model];
}

/**
 * Modelo a gravar no consumo: na OpenAI, o que ela diz que respondeu (casa com
 * ai_model_pricing.model); na ponte, o pedido (comportamento antigo).
 */
export function wolfieUsageModel(requested: string, payload: unknown): string {
  if (wolfieTextProvider() === "gateway") return requested;
  const served = payload && typeof payload === "object"
    ? (payload as { model?: unknown }).model
    : undefined;
  // Sem o sufixo de data do snapshot (gpt-5.4-nano-2026-03-17 → gpt-5.4-nano):
  // o preço em ai_model_pricing é cadastrado pelo nome sem data.
  return typeof served === "string" && served.trim()
    ? served.trim().replace(/-\d{4}-\d{2}-\d{2}$/, "").slice(0, 120)
    : wolfieOpenAiModel();
}

function targetUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function errorResponse(status: number, code: string, message: string) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Corpo no formato do OpenRouter → corpo do chat da OpenAI. */
export function toOpenAiChatBody(
  body: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    model,
    messages: body.messages,
    max_completion_tokens:
      Number(body.max_completion_tokens ?? body.max_tokens) || 1_800,
    // Raciocínio desligado: o Wolfie precisa responder rápido, e é como o
    // Haiku rodava antes (thinking desligado).
    reasoning_effort: "none",
  };
  const rf = body.response_format as { type?: string } | undefined;
  if (rf?.type === "json_object" || rf?.type === "json_schema") {
    out.response_format = rf;
  }
  if (body.stop) out.stop = body.stop;
  return out;
}

export async function wolfieAiFetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  if (wolfieTextProvider() === "gateway") return aiFetch(input, init);
  if (targetUrl(input) !== OPENROUTER_CHAT) return aiFetch(input, init);

  const key = (Deno.env.get("OPENAI_API_KEY") ?? "").trim();
  if (!key || typeof init?.body !== "string") {
    return errorResponse(503, "ai_not_configured", "OpenAI API key missing");
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(init.body);
  } catch {
    return errorResponse(400, "invalid_request", "Invalid chat body");
  }
  const model = wolfieOpenAiModel();
  const started = Date.now();
  try {
    const resp = await globalThis.fetch(OPENAI_CHAT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${key}`,
      },
      body: JSON.stringify(toOpenAiChatBody(parsed, model)),
      signal: init.signal,
    });
    if (resp.ok) {
      console.log(
        `[wolfie-text-ai] openai ok model=${model} ms=${Date.now() - started}`,
      );
    } else {
      console.warn(
        `[wolfie-text-ai] openai HTTP ${resp.status} model=${model}`,
      );
    }
    return resp;
  } catch (error) {
    if (init.signal?.aborted) throw error;
    console.warn(
      `[wolfie-text-ai] openai falhou (${
        (error as Error)?.name
      }) model=${model}`,
    );
    return errorResponse(503, "openai_unavailable", "OpenAI request failed");
  }
}
