import { describe, expect, it } from 'vitest';
import { floatToPcm16k, geminiMaxOutputTokens, idleExpired, pcm16Base64ToFloat } from './limits';

describe('travas do Gemini', () => {
  it('200 da direção vira 400 no Gemini (200 cortou a frase no teste); limites', () => {
    expect(geminiMaxOutputTokens(200)).toBe(400);
    expect(geminiMaxOutputTokens(undefined)).toBe(400);
    expect(geminiMaxOutputTokens(50)).toBe(200);
    expect(geminiMaxOutputTokens(5000)).toBe(2048);
  });
  it('ociosidade', () => {
    expect(idleExpired(0, 75_001, 75_000)).toBe(true);
    expect(idleExpired(0, 74_000, 75_000)).toBe(false);
  });
});

describe('áudio', () => {
  it('48 kHz → 16 kHz com 1/3 das amostras e sem estourar', () => {
    const f = new Float32Array(4800).fill(0.5);
    const p = floatToPcm16k(f, 48000);
    expect(p.length).toBe(1600);
    expect(p[10]).toBe(Math.round(0.5 * 32767));
    expect(floatToPcm16k(new Float32Array([2, -2, 2]), 16000)).toEqual(new Int16Array([32767, -32768, 32767]));
  });
  it('PCM16 base64 → float', () => {
    const b = new Int16Array([0, 16384, -32768]);
    const s = btoa(String.fromCharCode(...new Uint8Array(b.buffer)));
    const f = pcm16Base64ToFloat(s);
    expect(Array.from(f)).toEqual([0, 0.5, -1]);
  });
});
