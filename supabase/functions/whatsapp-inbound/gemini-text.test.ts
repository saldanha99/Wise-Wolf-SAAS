import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  GEMINI_FALLBACK_MODELS,
  GEMINI_MAX_OUTPUT_TOKENS,
  geminiResponseText,
} from "./gemini-text.ts";

Deno.test("reserva Gemini: modelo 3.x e teto folgado", () => {
  assertEquals([...GEMINI_FALLBACK_MODELS], ["gemini-3.6-flash"]);
  assertEquals(GEMINI_MAX_OUTPUT_TOKENS >= 8192, true);
});

Deno.test("reserva Gemini: junta todas as parts de texto, sem o pensamento", () => {
  const data = {
    candidates: [{
      content: {
        parts: [
          { text: "pensando no áudio...", thought: true },
          { text: "Oi, tudo bem? " },
          { thoughtSignature: "abc" },
          { text: "Amanhã não vou." },
        ],
      },
    }],
  };
  assertEquals(geminiResponseText(data), "Oi, tudo bem? Amanhã não vou.");
});

Deno.test("reserva Gemini: resposta vazia ou estranha vira texto vazio", () => {
  assertEquals(geminiResponseText(null), "");
  assertEquals(geminiResponseText({}), "");
  assertEquals(
    geminiResponseText({
      candidates: [{ content: { parts: [{ thought: true, text: "x" }] } }],
    }),
    "",
  );
  assertEquals(
    geminiResponseText({ candidates: [{ finishReason: "MAX_TOKENS" }] }),
    "",
  );
});
