// Shadow Sneak: atravessar o corredor do castelo sem o guarda ver.
//
// Os controles SÃO o inglês: sneak, run, wait, crouch, hide, jump, pick up,
// open. O guarda avisa em inglês o que vai fazer ("I hear something!",
// "I'm turning around!") e a criança reage. Ser pego não é "errou": o guarda
// diz "Hey! Who's there?" e o herói volta para a última lanterna.

import type { KidsLevel } from './content';

export type CoverKind = 'box' | 'table' | 'barrel' | 'curtain' | 'bed' | 'chest' | 'bush';
export type Prep = 'behind' | 'under' | 'inside';

export const COVER: Record<CoverKind, { emoji: string; prep: Prep; pt: string }> = {
  box: { emoji: '📦', prep: 'behind', pt: 'caixa' },
  table: { emoji: '🪑', prep: 'under', pt: 'mesa' },
  barrel: { emoji: '🛢️', prep: 'inside', pt: 'barril' },
  curtain: { emoji: '🎭', prep: 'behind', pt: 'cortina' },
  bed: { emoji: '🛏️', prep: 'under', pt: 'cama' },
  chest: { emoji: '🧰', prep: 'inside', pt: 'baú' },
  bush: { emoji: '🌳', prep: 'behind', pt: 'arbusto' },
};

export type Tile =
  | { kind: 'floor' }
  | { kind: 'cover'; cover: CoverKind }
  | { kind: 'wall' }
  | { kind: 'noise' }
  | { kind: 'key' }
  | { kind: 'door' }
  | { kind: 'lantern' }
  | { kind: 'goal' };

export type Verb = 'sneak' | 'run' | 'wait' | 'crouch' | 'stand' | 'hide' | 'jump' | 'pickup' | 'open';
export type Action = { verb: Verb; prep?: Prep };

export type GuardPhase = 'away' | 'warning' | 'looking';
export type Posture = 'stand' | 'crouch' | 'hidden';

export interface Room { tiles: Tile[]; level: KidsLevel }

export interface SneakState {
  pos: number;
  posture: Posture;
  checkpoint: number;
  hasKey: boolean;
  doorOpen: boolean;
  phase: GuardPhase;
  /** Segundos restantes na fase atual do guarda. */
  phaseLeft: number;
  caught: number;
  won: boolean;
  /** Última fala (herói, guarda ou WISE). */
  say: { who: 'hero' | 'guard' | 'wise'; en: string; pt: string } | null;
  /** Mudou algo que a tela deve tocar/falar. */
  event: 'move' | 'caught' | 'hide' | 'noise' | 'key' | 'door' | 'win' | 'phase' | 'nope' | null;
  cycle: number;
}

// Legenda das salas: . chão · B caixa · T mesa · R barril · C cortina · E cama ·
// H baú · U arbusto · W mureta (crouch) · N piso que range (jump) · K chave ·
// D porta · L lanterna (checkpoint) · G tesouro
const LAYOUTS: Record<KidsLevel, string[]> = {
  1: ['..B...C..G', '.U...B...C.G', '..C..U..B..G'],
  2: ['..W...B..C...G', '.B...W....U..G', '..C..W...B...W.G'],
  3: ['..W..N..B...C..G', '.B..N...W..L..R..N.G', '..U..W..N..C..L..B..G'],
  4: ['..T...R...C..G', '.E..B...W..L..H...T.G', '..R..N..T..L..C...E..G'],
  5: ['..K..B..T..D...G', '.R.K.B..N.W..T.EL.D.C..G', '..B..K..E..N.L.H..W.D..G'],
};

const parseTile = (ch: string): Tile => {
  switch (ch) {
    case 'B': return { kind: 'cover', cover: 'box' };
    case 'T': return { kind: 'cover', cover: 'table' };
    case 'R': return { kind: 'cover', cover: 'barrel' };
    case 'C': return { kind: 'cover', cover: 'curtain' };
    case 'E': return { kind: 'cover', cover: 'bed' };
    case 'H': return { kind: 'cover', cover: 'chest' };
    case 'U': return { kind: 'cover', cover: 'bush' };
    case 'W': return { kind: 'wall' };
    case 'N': return { kind: 'noise' };
    case 'K': return { kind: 'key' };
    case 'D': return { kind: 'door' };
    case 'L': return { kind: 'lantern' };
    case 'G': return { kind: 'goal' };
    default: return { kind: 'floor' };
  }
};

export const roomsFor = (level: KidsLevel): Room[] => LAYOUTS[level].map(l => ({ level, tiles: [...l].map(parseTile) }));

/** Verbos que aparecem como botões em cada nível. */
export function verbsFor(level: KidsLevel): Action[] {
  const base: Action[] = [{ verb: 'sneak' }, { verb: 'wait' }];
  if (level >= 2) base.push({ verb: 'run' }, { verb: 'crouch' }, { verb: 'stand' });
  if (level >= 4) base.push({ verb: 'hide', prep: 'behind' }, { verb: 'hide', prep: 'under' }, { verb: 'hide', prep: 'inside' });
  else base.push({ verb: 'hide' });
  if (level >= 3) base.push({ verb: 'jump' });
  if (level >= 5) base.push({ verb: 'pickup' }, { verb: 'open' });
  return base;
}

export const actionLabel = (a: Action) => a.verb === 'pickup' ? 'pick up the key' : a.verb === 'open' ? 'open the door' : a.verb === 'stand' ? 'stand up' : a.prep ? `hide ${a.prep}` : a.verb;

/** Tempo das fases do guarda por nível (segundos). */
export function guardTiming(level: KidsLevel, cycle: number) {
  const away = [7, 6, 5, 4.5, 4][level - 1] + ((cycle * 37) % 3);
  return { away, warning: level <= 2 ? 2.6 : 2, looking: 2.8 };
}

const GUARD_LINES: Record<GuardPhase, { en: string; pt: string }[]> = {
  away: [{ en: 'Zzz… nothing here.', pt: 'O guarda voltou a olhar para o outro lado.' }, { en: 'Time for a snack…', pt: 'O guarda está distraído.' }, { en: 'Hmm, all quiet.', pt: 'Tudo calmo.' }],
  warning: [{ en: 'I hear something!', pt: 'O guarda ouviu algo! Esconda-se!' }, { en: 'I’m turning around!', pt: 'Ele vai se virar!' }, { en: 'Who’s there?', pt: 'Ele desconfiou!' }],
  looking: [{ en: 'I’m looking…', pt: 'Ele está olhando! Fique parado e escondido.' }],
};

export function initialState(level: KidsLevel): SneakState {
  return { pos: 0, posture: 'stand', checkpoint: 0, hasKey: false, doorOpen: false, phase: 'away', phaseLeft: guardTiming(level, 0).away, caught: 0, won: false, say: null, event: null, cycle: 0 };
}

/** Está seguro enquanto o guarda olha? Escondido, ou agachado na mureta. */
export function isSafe(room: Room, s: SneakState): boolean {
  if (s.posture === 'hidden') return true;
  return s.posture === 'crouch' && room.tiles[s.pos]?.kind === 'wall';
}

function caught(room: Room, s: SneakState): SneakState {
  return { ...s, pos: s.checkpoint, posture: 'stand', caught: s.caught + 1, phase: 'away', phaseLeft: guardTiming(room.level, s.cycle + 1).away, cycle: s.cycle + 1, say: { who: 'guard', en: 'Hey! Who’s there? Go back!', pt: 'O guarda viu! Volte para a lanterna e tente de novo.' }, event: 'caught' };
}

const nope = (s: SneakState, en: string, pt: string): SneakState => ({ ...s, say: { who: 'hero', en, pt }, event: 'nope' });

function moveTo(room: Room, s: SneakState, to: number, noisy: boolean): SneakState {
  const target = Math.min(to, room.tiles.length - 1);
  for (let p = s.pos + 1; p <= target; p++) {
    const t = room.tiles[p];
    if (t.kind === 'door' && !s.doorOpen) {
      return { ...s, pos: p - 1, posture: s.posture === 'hidden' ? 'stand' : s.posture, say: { who: 'hero', en: 'The door is closed!', pt: 'A porta está fechada. Pegue a chave e abra.' }, event: 'nope' };
    }
  }
  const tile = room.tiles[target];
  let next: SneakState = { ...s, pos: target, posture: s.posture === 'hidden' ? 'stand' : s.posture, event: 'move', say: null };
  if (tile.kind === 'lantern') next.checkpoint = target;
  if (tile.kind === 'goal') return { ...next, won: true, event: 'win', say: { who: 'wise', en: 'You found the treasure!', pt: 'Achou o tesouro!' } };
  const squeak = tile.kind === 'noise' && !noisy;
  if ((noisy || squeak) && next.phase === 'away') {
    const t = guardTiming(room.level, next.cycle);
    next = { ...next, phase: 'warning', phaseLeft: t.warning, event: 'noise', say: { who: 'guard', en: squeak ? 'Squeak! What was that?' : 'What was that noise?', pt: squeak ? 'O chão rangeu! Na próxima, pule (jump).' : 'Correr faz barulho!' } };
  }
  if (next.phase === 'looking' && !isSafe(room, next)) return caught(room, next);
  return next;
}

/** Aplica um verbo. Verbo que não cabe ali vira uma frase do herói, nunca erro. */
export function act(room: Room, s: SneakState, a: Action): SneakState {
  if (s.won) return s;
  const tile = room.tiles[s.pos];
  switch (a.verb) {
    case 'wait':
      return { ...s, say: { who: 'wise', en: 'Shh… wait.', pt: 'Esperando o momento certo.' }, event: null };
    case 'sneak': {
      if (room.tiles[s.pos + 1]?.kind === 'noise' && room.level >= 3) {
        const r = moveTo(room, s, s.pos + 1, false);
        return r;
      }
      return moveTo(room, s, s.pos + 1, false);
    }
    case 'run': {
      if (s.posture === 'crouch') return nope(s, 'I can’t run when I crouch!', 'Agachado não dá para correr. Use stand up.');
      return moveTo(room, s, s.pos + 2, true);
    }
    case 'jump': {
      if (room.tiles[s.pos + 1]?.kind !== 'noise') return moveTo(room, s, s.pos + 1, false);
      return moveTo(room, s, s.pos + 2, false);
    }
    case 'crouch':
      if (s.posture === 'crouch') return nope(s, 'I’m already crouching.', 'Já está agachado.');
      return { ...s, posture: 'crouch', event: 'hide', say: tile.kind === 'wall' ? { who: 'wise', en: 'Good! Crouch behind the wall.', pt: 'Agachado atrás da mureta, o guarda não vê.' } : null };
    case 'stand': {
      const next: SneakState = { ...s, posture: 'stand', event: null, say: null };
      return next.phase === 'looking' && !isSafe(room, next) ? caught(room, next) : next;
    }
    case 'hide': {
      if (tile.kind !== 'cover') return nope(s, 'There’s nowhere to hide here!', 'Aqui não tem onde se esconder. Ande até um esconderijo.');
      const info = COVER[tile.cover];
      if (room.level >= 4 && a.prep && a.prep !== info.prep) {
        return nope(s, `I can’t hide ${a.prep} the ${tile.cover}!`, `Não dá para ficar "${a.prep}" da ${info.pt}. Tente ${info.prep}.`);
      }
      return { ...s, posture: 'hidden', event: 'hide', say: { who: 'hero', en: `I’m hiding ${info.prep} the ${tile.cover}.`, pt: `Escondido (${info.prep}) — ${info.pt}.` } };
    }
    case 'pickup':
      if (tile.kind !== 'key' || s.hasKey) return nope(s, 'There’s no key here.', 'Não tem chave aqui.');
      return { ...s, hasKey: true, event: 'key', say: { who: 'hero', en: 'I have the key!', pt: 'Pegou a chave!' } };
    case 'open': {
      if (room.tiles[s.pos + 1]?.kind !== 'door') return nope(s, 'There’s no door here.', 'Não tem porta aqui.');
      if (!s.hasKey) return nope(s, 'I need a key!', 'Precisa da chave.');
      if (s.doorOpen) return nope(s, 'The door is open.', 'A porta já está aberta.');
      const next: SneakState = { ...s, doorOpen: true, event: 'door', say: { who: 'hero', en: 'The door is open!', pt: 'Abriu a porta!' } };
      return next.phase === 'looking' && !isSafe(room, next) ? caught(room, next) : next;
    }
  }
}

/** Passa o tempo do guarda. */
export function tick(room: Room, s: SneakState, dt: number, pick = 0): SneakState {
  if (s.won) return s;
  const left = s.phaseLeft - dt;
  if (left > 0) return { ...s, phaseLeft: left, event: null };
  const t = guardTiming(room.level, s.cycle);
  const order: GuardPhase[] = ['away', 'warning', 'looking'];
  const phase = order[(order.indexOf(s.phase) + 1) % 3];
  const cycle = phase === 'away' ? s.cycle + 1 : s.cycle;
  const lines = GUARD_LINES[phase];
  const next: SneakState = { ...s, phase, cycle, phaseLeft: phase === 'away' ? guardTiming(room.level, cycle).away : phase === 'warning' ? t.warning : t.looking, event: 'phase', say: { who: 'guard', ...lines[pick % lines.length] } };
  if (phase === 'looking' && !isSafe(room, next)) return caught(room, next);
  return next;
}

/** Dica do WISE nos níveis 1–2: diz exatamente o verbo certo. */
export function wiseHint(room: Room, s: SneakState): Action | null {
  if (room.level > 2 || s.won) return null;
  const tile = room.tiles[s.pos];
  if (s.phase !== 'away') {
    if (isSafe(room, s)) return { verb: 'wait' };
    if (tile.kind === 'cover') return { verb: 'hide' };
    if (tile.kind === 'wall') return { verb: 'crouch' };
    return null;
  }
  return { verb: 'sneak' };
}

/** Estrelas da sala: sem ser pego = 3. */
export const starsFor = (caughtCount: number) => (caughtCount === 0 ? 3 : caughtCount === 1 ? 2 : 1);
