// Travas da voz ao vivo do Wolfie no Gemini (30/11/2026). Regra pura, usada pelo
// wolfie-voice-server e pelo cliente. Teste em limits.test.ts.

export type VoiceCloseReason = 'idle' | 'max' | 'client' | 'provider' | 'provider_setup';

/**
 * A trava da direção é em tokens "da OpenAI" (≈ 20 tokens por segundo de áudio). O Gemini conta
 * 25 tokens/s de áudio e o texto falado junto: 200 cortou a frase no teste de 30/11. O dobro
 * dá os mesmos 10–15 s de fala.
 */
export function geminiMaxOutputTokens(setting: number | undefined): number {
  const n = Number.isFinite(setting) && (setting as number) > 0 ? (setting as number) : 200;
  return Math.min(2048, Math.max(200, Math.round(n * 2)));
}

export function idleExpired(lastActivityMs: number, nowMs: number, idleMs: number): boolean {
  return nowMs - lastActivityMs > idleMs;
}

/** Converte Float32 (−1..1) a uma taxa qualquer para PCM16 16 kHz (média por janela, sem aliasing grosseiro). */
export function floatToPcm16k(input: Float32Array, inputRate: number): Int16Array {
  const ratio = inputRate / 16000;
  const outLength = Math.floor(input.length / ratio);
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const v = end > start ? sum / (end - start) : input[start] ?? 0;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
  }
  return out;
}

/** PCM16 little-endian (base64) do Gemini → Float32 para tocar no AudioContext. */
export function pcm16Base64ToFloat(b64: string): Float32Array {
  const bin = atob(b64);
  const n = Math.floor(bin.length / 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    if (v >= 0x8000) v -= 0x10000;
    out[i] = v / 32768;
  }
  return out;
}
