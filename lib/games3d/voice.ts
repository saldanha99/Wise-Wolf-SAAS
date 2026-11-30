// Voz dos jogos 3D: áudios curtos gerados uma vez (OpenAI gpt-4o-mini-tts, a
// mesma do `wolfie-tts`) e servidos como arquivos estáticos em
// /games3d/voice/<key>.mp3. Não precisa de login e não custa nada por aluno.
// Sem o arquivo (ou sem rede), cai na voz do navegador, como o iZolve Kids.

import { DEFAULT_VOICE, speak as speakBrowser, speechAvailable } from '../kids/speech';

/** Vozes usadas nos jogos. O narrador (Wolfie) é sempre `cedar`. */
export type GameVoice = 'cedar' | 'coral' | 'marin' | 'ash' | 'sage';

export interface VoiceLine { text: string; voice: GameVoice }

/** FNV-1a 32 bits: mesma chave no navegador e no script de geração. */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export const normalizeLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function voiceKey(line: VoiceLine): string {
  return `${line.voice}-${fnv1a(normalizeLine(line.text))}`;
}

export const voiceUrl = (line: VoiceLine) => `/games3d/voice/${voiceKey(line)}.mp3`;

let current: HTMLAudioElement | null = null;
let volume = 1;
let available: Set<string> | null = null;

/**
 * Lê /games3d/voice/manifest.json (chaves dos áudios gerados). Chame ao abrir o
 * jogo, antes do "Play": assim a 1ª fala sai dentro do toque, com o arquivo ou
 * direto pela voz do navegador (no iPhone, falar depois de um erro de rede
 * perderia o toque que libera o som).
 */
export async function loadVoiceManifest(): Promise<number> {
  if (available) return available.size;
  try {
    const r = await fetch('/games3d/voice/manifest.json', { cache: 'no-cache' });
    const keys: unknown = r.ok ? await r.json() : [];
    available = new Set(Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : []);
  } catch {
    available = new Set();
  }
  return available.size;
}

export const hasRecordedVoice = (line: VoiceLine) => !!available?.has(voiceKey(line));

export function setGameVoiceVolume(v: number) {
  volume = Math.min(1, Math.max(0, v));
  if (current) current.volume = volume;
}

/** Fala em andamento: encerrada (handlers, timer e Promise) quando outra começa. */
let pending: { cancel: () => void } | null = null;

function settlePending() {
  const p = pending;
  pending = null;
  p?.cancel();
}

export function stopGameVoice() {
  settlePending();
  if (current) { current.pause(); current.src = ''; current = null; }
  if (speechAvailable()) window.speechSynthesis.cancel();
}

/**
 * Toca a fala. Resolve quando termina, falha ou é interrompida por outra fala.
 * A primeira chamada deve acontecer dentro de um toque (regra de áudio do iOS);
 * o mesmo elemento é reaproveitado depois.
 */
export function playLine(line: VoiceLine): Promise<void> {
  if (typeof window === 'undefined' || volume <= 0) return Promise.resolve();
  settlePending();
  if (!hasRecordedVoice(line)) {
    if (current) current.pause();
    return speakBrowser(line.text, DEFAULT_VOICE, volume).then(() => undefined);
  }
  const audio = current ?? new Audio();
  current = audio;
  audio.pause();
  audio.volume = volume;
  audio.src = voiceUrl(line);
  return new Promise(resolve => {
    let done = false;
    let timer = 0;
    const me = { cancel: () => finish() };
    const detach = () => {
      window.clearTimeout(timer);
      // só mexe no elemento se ele ainda é desta fala
      if (pending === me) pending = null;
      if (audio.onended === onEnded) audio.onended = null;
      if (audio.onerror === onError) audio.onerror = null;
    };
    const finish = () => { if (done) return; done = true; detach(); resolve(); };
    const fallback = () => {
      if (done) return;
      done = true;
      detach();
      speakBrowser(line.text, DEFAULT_VOICE, volume).then(() => resolve());
    };
    const onEnded = () => finish();
    const onError = () => fallback();
    audio.onended = onEnded;
    audio.onerror = onError;
    pending = me;
    audio.play().catch(() => { if (pending === me) fallback(); });
    timer = window.setTimeout(finish, Math.max(4000, line.text.length * 150));
  });
}

/** Baixa antes os áudios da próxima rodada (sem bloquear). */
export function preloadLines(lines: VoiceLine[]) {
  if (typeof window === 'undefined') return;
  for (const line of lines.filter(hasRecordedVoice)) {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'audio';
    link.href = voiceUrl(line);
    document.head.appendChild(link);
    window.setTimeout(() => link.remove(), 30_000);
  }
}
