// Reserva Gemini da transcrição de áudio (01/12/2026). Desde 01/12 o Google
// redireciona gemini-2.5-* para a família 3.x, que "pensa" antes de responder:
// o raciocínio consome a mesma cota de saída (maxOutputTokens) e a resposta pode
// vir em mais de uma part, com parts de pensamento (thought: true) que não são
// a resposta. Por isso: modelo 3.x explícito, teto folgado e todas as parts de
// texto que não são pensamento, na ordem.

export const GEMINI_FALLBACK_MODELS = ["gemini-3.6-flash"] as const;

// 1200 cortava a resposta no 3.x (o raciocínio come o teto). 8192 cabe a
// transcrição de um áudio longo com folga e continua barato.
export const GEMINI_MAX_OUTPUT_TOKENS = 8192;

export function geminiResponseText(data: unknown): string {
  const parts = (data as {
    candidates?: { content?: { parts?: unknown[] } }[];
  })?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part): part is { text: string; thought?: boolean } =>
      !!part && typeof part === "object" &&
      typeof (part as { text?: unknown }).text === "string" &&
      (part as { thought?: unknown }).thought !== true
    )
    .map((part) => part.text)
    .join("")
    .trim();
}
