// Sons do iZolve Kids, sintetizados na hora pelo Web Audio (originais por
// construção: nenhum arquivo de terceiros). Curtos, agradáveis, sem alarme nem
// som de "fracasso". Volumes separados: música, efeitos, vozes e escuta.

export type SoundKind =
  | 'click' | 'flip' | 'match' | 'wheelSpin' | 'wheelStop' | 'chest' | 'coin' | 'crystal'
  | 'correct' | 'gentle' | 'word' | 'sentence' | 'spell' | 'portal' | 'move' | 'level'
  | 'achievement' | 'victory';

export interface Mixer { music: number; sfx: number; voice: number; listening: number }

export const DEFAULT_MIXER: Mixer = { music: 0.35, sfx: 0.7, voice: 1, listening: 1 };
export const CONVERSATION_MIXER: Mixer = { music: 0, sfx: 0.25, voice: 0.6, listening: 0.8 };

type Note = [freq: number, start: number, dur: number, type?: OscillatorType, gain?: number];

const RECIPES: Record<Exclude<SoundKind, 'flip' | 'move' | 'wheelSpin'>, Note[]> = {
  click: [[880, 0, 0.05, 'sine', 0.25]],
  match: [[660, 0, 0.1], [990, 0.09, 0.14]],
  wheelStop: [[523, 0, 0.18], [659, 0.05, 0.18], [784, 0.1, 0.3]],
  chest: [[392, 0, 0.12], [523, 0.1, 0.12], [659, 0.2, 0.12], [1047, 0.3, 0.35, 'triangle']],
  coin: [[988, 0, 0.08, 'square', 0.12], [1319, 0.07, 0.2, 'square', 0.12]],
  crystal: [[1568, 0, 0.18, 'sine', 0.2], [2093, 0.08, 0.3, 'sine', 0.15], [2637, 0.16, 0.4, 'sine', 0.1]],
  correct: [[659, 0, 0.12, 'triangle'], [831, 0.1, 0.22, 'triangle']],
  gentle: [[440, 0, 0.16, 'sine', 0.18], [392, 0.14, 0.24, 'sine', 0.15]],
  word: [[784, 0, 0.1, 'triangle'], [1047, 0.08, 0.2, 'triangle']],
  sentence: [[523, 0, 0.1], [659, 0.08, 0.1], [784, 0.16, 0.1], [1047, 0.24, 0.3]],
  spell: [[440, 0, 0.5, 'sawtooth', 0.06], [880, 0.1, 0.45, 'sine', 0.15], [1320, 0.25, 0.4, 'sine', 0.12]],
  portal: [[220, 0, 0.6, 'sine', 0.15], [330, 0.15, 0.6, 'sine', 0.12], [495, 0.3, 0.6, 'sine', 0.1]],
  level: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.4, 'triangle']],
  achievement: [[784, 0, 0.12, 'triangle'], [988, 0.12, 0.12, 'triangle'], [1175, 0.24, 0.12, 'triangle'], [1568, 0.36, 0.5, 'triangle']],
  victory: [[523, 0, 0.15], [523, 0.15, 0.15], [523, 0.3, 0.15], [659, 0.45, 0.3], [784, 0.75, 0.15], [1047, 0.9, 0.7, 'triangle']],
};

const MUSIC_SCALE = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];

export class KidsAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private step = 0;
  mixer: Mixer = { ...DEFAULT_MIXER };
  private ducked = false;

  /** Cria/retoma o contexto. Chame dentro de um toque. */
  unlock() {
    if (typeof window === 'undefined') return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.master);
      this.applyMusicGain();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMixer(m: Mixer) {
    this.mixer = m;
    this.applyMusicGain();
  }

  /** Abaixa a música enquanto o WISE fala. */
  duck(on: boolean) {
    this.ducked = on;
    this.applyMusicGain();
  }

  private applyMusicGain() {
    if (!this.ctx || !this.musicGain) return;
    const target = this.mixer.music * (this.ducked ? 0.25 : 1) * 0.12;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.2);
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType, gain: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(start: number, dur: number, gain: number, freq: number) {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master!);
    src.start(ctx.currentTime + start);
  }

  play(kind: SoundKind) {
    if (!this.ctx || !this.master || this.mixer.sfx <= 0) return;
    const v = this.mixer.sfx;
    if (kind === 'flip') { this.noise(0, 0.12, 0.35 * v, 2200); return; }
    if (kind === 'move') { this.noise(0, 0.25, 0.2 * v, 700); return; }
    if (kind === 'wheelSpin') {
      for (let i = 0; i < 14; i++) this.tone(1200, i * (0.06 + i * 0.008), 0.03, 'square', 0.06 * v, this.master);
      return;
    }
    RECIPES[kind].forEach(([f, s, d, type = 'sine', gain = 0.22]) => this.tone(f, s, d, type, gain * v, this.master!));
  }

  startMusic() {
    if (!this.ctx || this.musicTimer !== null) return;
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.mixer.music <= 0) return;
      const pattern = [0, 2, 4, 5, 4, 2, 3, 1];
      const base = MUSIC_SCALE[pattern[this.step % pattern.length]];
      this.tone(base, 0, 0.42, 'triangle', 0.5, this.musicGain);
      if (this.step % 4 === 0) this.tone(base / 2, 0, 1.2, 'sine', 0.4, this.musicGain);
      this.step++;
    }, 450);
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }
}
