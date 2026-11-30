// Travas da voz ao vivo por escola (30/11/2026, decisões do Vinícius).
// Fonte: public.wolfie_realtime_settings (migrations 20261130170000 e 20261130180000).
// Provedor: GEMINI (principal, servidor wolfie-voice-server) | OPENAI_MINI (reserva) | OPENAI_FULL (anterior).

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export type LiveProvider = "GEMINI" | "OPENAI_MINI" | "OPENAI_FULL";

export interface RealtimeLiveSettings {
  provider: LiveProvider;
  modelMode: "MINI" | "FULL";
  dailyCapMinutes: number;
  idleSeconds: number;
  maxOutputTokens: number;
}

export const DEFAULT_LIVE_SETTINGS: RealtimeLiveSettings = {
  provider: "GEMINI",
  modelMode: "MINI",
  dailyCapMinutes: 20,
  idleSeconds: 75,
  maxOutputTokens: 200,
};

/** Normaliza a linha de wolfie_realtime_settings; valor fora da faixa = padrão. */
export function parseLiveSettings(raw: unknown): RealtimeLiveSettings {
  if (!isRecord(raw)) return { ...DEFAULT_LIVE_SETTINGS };
  const int = (v: unknown, min: number, max: number, dflt: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : dflt;
  };
  const provider: LiveProvider =
    raw.provider === "OPENAI_MINI" || raw.provider === "OPENAI_FULL" ||
      raw.provider === "GEMINI"
      ? raw.provider
      : raw.model_mode === "FULL"
      ? "OPENAI_FULL"
      : "GEMINI";
  return {
    provider,
    modelMode: provider === "OPENAI_FULL" ? "FULL" : "MINI",
    dailyCapMinutes: int(
      raw.daily_cap_minutes,
      0,
      240,
      DEFAULT_LIVE_SETTINGS.dailyCapMinutes,
    ),
    idleSeconds: int(
      raw.idle_seconds,
      30,
      600,
      DEFAULT_LIVE_SETTINGS.idleSeconds,
    ),
    maxOutputTokens: int(
      raw.max_output_tokens,
      100,
      1024,
      DEFAULT_LIVE_SETTINGS.maxOutputTokens,
    ),
  };
}

/** Voz pré-pronta do Gemini Live pelo gênero escolhido pela escola. */
export function geminiVoiceFor(gender: "male" | "female" | undefined): string {
  return gender === "female" ? "Kore" : "Puck";
}
