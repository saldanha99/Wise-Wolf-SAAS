// Voz do WISE no iZolve Kids: Web Speech API do próprio aparelho.
//
// Sem login não há como usar o `wolfie-tts` (só aluno autenticado chama), então a
// voz é a do navegador. O texto sempre aparece na tela (legenda), e sem voz no
// aparelho a aula segue só com a legenda.

export interface VoiceSettings {
  voiceURI: string | null;
  rate: number;
  /** 0–1, multiplicado pelo volume de vozes do mixer. */
  volume: number;
}

export const DEFAULT_VOICE: VoiceSettings = { voiceURI: null, rate: 0.9, volume: 1 };

export function speechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  return window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('en'));
}

/** Nome só com letras, espaço, hífen e apóstrofo; até 20 caracteres; iniciais maiúsculas. */
export function sanitizeName(raw: string): string {
  const cleaned = raw.normalize('NFC').replace(/[^\p{L}\s'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
  return cleaned.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

export const personalize = (text: string, name: string) => text.replace(/\{name\}/g, name || 'friend');

let currentListener: (() => void) | null = null;

/**
 * Fala o texto. Resolve true quando terminou de falar, false quando não há voz.
 * Chame a primeira vez dentro de um toque/clique (regra de áudio do navegador).
 */
export function speak(text: string, settings: VoiceSettings, mixerVolume: number, onStart?: () => void): Promise<boolean> {
  if (!speechAvailable() || mixerVolume <= 0 || !text.trim()) return Promise.resolve(false);
  return new Promise(resolve => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = englishVoices();
    const chosen = voices.find(v => v.voiceURI === settings.voiceURI) ?? voices.find(v => /en-(US|GB)/i.test(v.lang)) ?? voices[0];
    if (chosen) u.voice = chosen;
    u.lang = chosen?.lang ?? 'en-US';
    u.rate = Math.min(1.4, Math.max(0.5, settings.rate));
    u.volume = Math.min(1, Math.max(0, settings.volume * mixerVolume));
    u.pitch = 1.05;
    let done = false;
    const finish = (ok: boolean) => { if (!done) { done = true; currentListener?.(); resolve(ok); } };
    u.onstart = () => onStart?.();
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    synth.speak(u);
    // Alguns navegadores não disparam onend: a aula não fica presa esperando.
    window.setTimeout(() => finish(true), Math.max(3000, text.length * 120));
  });
}

export function onSpeechEnd(listener: (() => void) | null) {
  currentListener = listener;
}

export function cancelSpeech() {
  if (speechAvailable()) window.speechSynthesis.cancel();
}
