// Travas da voz ao vivo por escola (30/11/2026, decisão do Vinícius).
// Fonte: public.wolfie_realtime_settings (migration 20261130170000).

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface RealtimeLiveSettings {
  modelMode: "MINI" | "FULL";
  dailyCapMinutes: number;
  maxOutputTokens: number;
}

export const DEFAULT_LIVE_SETTINGS: RealtimeLiveSettings = {
  modelMode: "MINI",
  dailyCapMinutes: 20,
  maxOutputTokens: 300,
};

/** Normaliza a linha de wolfie_realtime_settings; valor fora da faixa = padrão. */
export function parseLiveSettings(raw: unknown): RealtimeLiveSettings {
  if (!isRecord(raw)) return { ...DEFAULT_LIVE_SETTINGS };
  const int = (v: unknown, min: number, max: number, dflt: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : dflt;
  };
  return {
    modelMode: raw.model_mode === "FULL" ? "FULL" : "MINI",
    dailyCapMinutes: int(
      raw.daily_cap_minutes,
      0,
      240,
      DEFAULT_LIVE_SETTINGS.dailyCapMinutes,
    ),
    maxOutputTokens: int(
      raw.max_output_tokens,
      100,
      1024,
      DEFAULT_LIVE_SETTINGS.maxOutputTokens,
    ),
  };
}
