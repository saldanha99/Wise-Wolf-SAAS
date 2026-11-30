// Casa do Wolfie (Kids, A1/A2): a criança anda pela casa em 3D, ouve o Wolfie
// pedir um objeto ou um cômodo e toca nele. Regra pura e determinística (teste em
// `house.test.ts`); o 3D e o modo 2D só mandam "tocou no objeto X" / "entrou no
// cômodo Y" e mostram o resultado.
//
// A1 (níveis 1–3): achar objetos pelo nome e ir a cômodos.
// A2 (níveis 4–5): "Find my ball. It's under the bed." — há duas bolas na casa e
// só a da preposição certa vale (ouvir de verdade, não só reconhecer a palavra).

import type { KidsLevel, SkillId } from '../kids/content';
import { seededShuffle } from '../kids/content';
import type { VoiceLine } from './voice';

export type RoomId = 'living_room' | 'kitchen' | 'bedroom' | 'bathroom';

export interface Room {
  id: RoomId;
  en: string;
  pt: string;
  /** Artigo em português: "a" sala, "o" quarto. */
  art: 'a' | 'o';
  /** Retângulo no chão: [xMin, xMax, zMin, zMax]. */
  bounds: [number, number, number, number];
  floor: string;
}

export const HOUSE_SIZE = { halfX: 8, halfZ: 6 } as const;

export const ROOMS: Room[] = [
  { id: 'living_room', en: 'living room', pt: 'sala', art: 'a', bounds: [-8, 0, 0, 6], floor: '#f4d9a6' },
  { id: 'kitchen', en: 'kitchen', pt: 'cozinha', art: 'a', bounds: [0, 8, 0, 6], floor: '#cfe8e3' },
  { id: 'bedroom', en: 'bedroom', pt: 'quarto', art: 'o', bounds: [-8, 0, -6, 0], floor: '#e3d4f3' },
  { id: 'bathroom', en: 'bathroom', pt: 'banheiro', art: 'o', bounds: [0, 8, -6, 0], floor: '#d6e6f7' },
];

export const roomById = (id: RoomId) => ROOMS.find(r => r.id === id)!;

export function roomAt(x: number, z: number): RoomId | null {
  const r = ROOMS.find(({ bounds: [x0, x1, z0, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  return r?.id ?? null;
}

/** Tipos de objeto que o 3D sabe desenhar (formas simples, sem arquivo). */
export type ObjectShape =
  | 'sofa' | 'tv' | 'lamp' | 'plant' | 'door' | 'window' | 'fridge' | 'table' | 'chair' | 'stove' | 'clock'
  | 'bed' | 'wardrobe' | 'desk' | 'teddy' | 'bathtub' | 'toilet' | 'sink' | 'mirror' | 'towel'
  | 'ball' | 'cat' | 'book' | 'cup' | 'shoes';

export interface HouseObject {
  id: string;
  shape: ObjectShape;
  en: string;
  /** Com artigo em português: "o sofá", "a cama". */
  pt: string;
  emoji: string;
  room: RoomId;
  /** Nível a partir do qual o objeto pode ser pedido. */
  minLevel: KidsLevel;
  pos: [number, number];
  /** Rotação em Y (radianos). */
  rot?: number;
  /** Altura em que o objeto fica (itens sobre móveis). */
  y?: number;
}

export const FURNITURE: HouseObject[] = [
  { id: 'sofa', shape: 'sofa', en: 'sofa', pt: 'o sofá', emoji: '🛋️', room: 'living_room', minLevel: 1, pos: [-5.6, 5.0] },
  { id: 'tv', shape: 'tv', en: 'TV', pt: 'a TV', emoji: '📺', room: 'living_room', minLevel: 1, pos: [-7.6, 2.4], rot: Math.PI / 2 },
  { id: 'lamp', shape: 'lamp', en: 'lamp', pt: 'o abajur', emoji: '💡', room: 'living_room', minLevel: 1, pos: [-1.0, 5.3] },
  { id: 'door', shape: 'door', en: 'door', pt: 'a porta', emoji: '🚪', room: 'living_room', minLevel: 1, pos: [-3.0, 5.95] },
  { id: 'window', shape: 'window', en: 'window', pt: 'a janela', emoji: '🪟', room: 'bedroom', minLevel: 1, pos: [-7.95, -3.4], rot: Math.PI / 2 },
  { id: 'plant', shape: 'plant', en: 'plant', pt: 'a planta', emoji: '🪴', room: 'living_room', minLevel: 2, pos: [-0.8, 0.8] },
  { id: 'table', shape: 'table', en: 'table', pt: 'a mesa', emoji: '🍽️', room: 'kitchen', minLevel: 1, pos: [4.0, 3.2] },
  { id: 'chair', shape: 'chair', en: 'chair', pt: 'a cadeira', emoji: '🪑', room: 'kitchen', minLevel: 1, pos: [5.6, 3.2], rot: -Math.PI / 2 },
  { id: 'fridge', shape: 'fridge', en: 'fridge', pt: 'a geladeira', emoji: '🧊', room: 'kitchen', minLevel: 2, pos: [7.3, 5.2] },
  { id: 'stove', shape: 'stove', en: 'stove', pt: 'o fogão', emoji: '🍳', room: 'kitchen', minLevel: 3, pos: [1.2, 5.3] },
  { id: 'clock', shape: 'clock', en: 'clock', pt: 'o relógio', emoji: '🕒', room: 'kitchen', minLevel: 2, pos: [7.95, 1.6], rot: -Math.PI / 2 },
  { id: 'bed', shape: 'bed', en: 'bed', pt: 'a cama', emoji: '🛏️', room: 'bedroom', minLevel: 1, pos: [-5.5, -4.4] },
  { id: 'wardrobe', shape: 'wardrobe', en: 'wardrobe', pt: 'o guarda-roupa', emoji: '🗄️', room: 'bedroom', minLevel: 3, pos: [-1.2, -5.4] },
  { id: 'desk', shape: 'desk', en: 'desk', pt: 'a escrivaninha', emoji: '🖊️', room: 'bedroom', minLevel: 3, pos: [-7.2, -1.2], rot: Math.PI / 2 },
  { id: 'teddy', shape: 'teddy', en: 'teddy bear', pt: 'o ursinho', emoji: '🧸', room: 'bedroom', minLevel: 3, pos: [-3.2, -5.4] },
  { id: 'bathtub', shape: 'bathtub', en: 'bathtub', pt: 'a banheira', emoji: '🛁', room: 'bathroom', minLevel: 2, pos: [6.4, -4.8] },
  { id: 'toilet', shape: 'toilet', en: 'toilet', pt: 'o vaso sanitário', emoji: '🚽', room: 'bathroom', minLevel: 2, pos: [1.0, -5.2] },
  { id: 'sink', shape: 'sink', en: 'sink', pt: 'a pia', emoji: '🚰', room: 'bathroom', minLevel: 2, pos: [3.4, -5.5] },
  { id: 'mirror', shape: 'mirror', en: 'mirror', pt: 'o espelho', emoji: '🪞', room: 'bathroom', minLevel: 3, pos: [3.4, -5.95], y: 1.15 },
  { id: 'towel', shape: 'towel', en: 'towel', pt: 'a toalha', emoji: '🧺', room: 'bathroom', minLevel: 3, pos: [7.95, -1.6], rot: -Math.PI / 2 },
];

/** Coisas que mudam de lugar no A2 (sempre há duas: a certa e a pista falsa). */
export type ThingId = 'ball' | 'cat' | 'book' | 'cup' | 'shoes';

export const THINGS: Record<ThingId, { en: string; pt: string; emoji: string; fem?: boolean; plural?: boolean }> = {
  ball: { en: 'ball', pt: 'bola', emoji: '⚽', fem: true },
  cat: { en: 'cat', pt: 'gato', emoji: '🐱' },
  book: { en: 'book', pt: 'livro', emoji: '📕' },
  cup: { en: 'cup', pt: 'xícara', emoji: '☕', fem: true },
  shoes: { en: 'shoes', pt: 'sapatos', emoji: '👟', plural: true },
};

/** Artigo, demonstrativo e possessivo em pt-BR para cada coisa. */
export function thingWords(id: ThingId) {
  const t = THINGS[id];
  if (t.plural) return { art: 'os', dem: 'Esses', my: 'meus', verb: 'estão' };
  return t.fem ? { art: 'a', dem: 'Essa', my: 'minha', verb: 'está' } : { art: 'o', dem: 'Esse', my: 'meu', verb: 'está' };
}

export type Prep = 'on' | 'under' | 'in' | 'next to';

export interface Spot {
  id: string;
  prep: Prep;
  /** Móvel de referência. */
  ref: string;
  pos: [number, number];
  y: number;
  /** "embaixo da cama", "em cima do sofá". */
  pt: string;
}

export const SPOTS: Spot[] = [
  { id: 'on_sofa', prep: 'on', ref: 'sofa', pos: [-5.0, 5.0], y: 0.62, pt: 'em cima do sofá' },
  { id: 'under_table', prep: 'under', ref: 'table', pos: [4.0, 3.2], y: 0.05, pt: 'embaixo da mesa' },
  { id: 'on_table', prep: 'on', ref: 'table', pos: [3.6, 3.2], y: 0.82, pt: 'em cima da mesa' },
  { id: 'under_bed', prep: 'under', ref: 'bed', pos: [-5.5, -3.25], y: 0.05, pt: 'embaixo da cama' },
  { id: 'on_bed', prep: 'on', ref: 'bed', pos: [-5.9, -4.6], y: 0.72, pt: 'em cima da cama' },
  { id: 'in_bathtub', prep: 'in', ref: 'bathtub', pos: [6.4, -4.8], y: 0.3, pt: 'dentro da banheira' },
  { id: 'next_to_door', prep: 'next to', ref: 'door', pos: [-2.0, 5.3], y: 0.05, pt: 'do lado da porta' },
  { id: 'under_desk', prep: 'under', ref: 'desk', pos: [-7.1, -1.2], y: 0.05, pt: 'embaixo da escrivaninha' },
  { id: 'in_sink', prep: 'in', ref: 'sink', pos: [3.4, -5.45], y: 0.86, pt: 'dentro da pia' },
  { id: 'on_desk', prep: 'on', ref: 'desk', pos: [-7.2, -1.0], y: 0.8, pt: 'em cima da escrivaninha' },
];

export const spotById = (id: string) => SPOTS.find(s => s.id === id)!;

/** Pares fixos (alvo, pista falsa) para cada coisa — sempre lugares diferentes e plausíveis. */
const PLACEMENTS: Array<{ thing: ThingId; target: string; decoy: string }> = [
  { thing: 'ball', target: 'under_bed', decoy: 'in_bathtub' },
  { thing: 'cat', target: 'on_sofa', decoy: 'under_table' },
  { thing: 'book', target: 'on_table', decoy: 'on_bed' },
  { thing: 'shoes', target: 'next_to_door', decoy: 'under_desk' },
  { thing: 'cup', target: 'in_sink', decoy: 'on_desk' },
  { thing: 'ball', target: 'in_bathtub', decoy: 'under_bed' },
  { thing: 'cat', target: 'under_table', decoy: 'on_sofa' },
  { thing: 'book', target: 'on_bed', decoy: 'on_table' },
];

export type HouseRound =
  | { kind: 'find'; id: string; objectId: string; prompt: VoiceLine; promptPt: string; skill: SkillId }
  | { kind: 'room'; id: string; roomId: RoomId; prompt: VoiceLine; promptPt: string; skill: SkillId }
  | {
      kind: 'where';
      id: string;
      thing: ThingId;
      targetSpot: string;
      decoySpot: string;
      prompt: VoiceLine;
      promptPt: string;
      skill: SkillId;
    };

const W = (text: string): VoiceLine => ({ text, voice: 'cedar' });

const refName = (spot: Spot) => FURNITURE.find(f => f.id === spot.ref)!.en;

export function spotPhrase(spot: Spot): string {
  return `${spot.prep} the ${refName(spot)}`;
}

export function whereLine(thing: ThingId, spot: Spot): string {
  const t = THINGS[thing];
  return t.plural
    ? `Find my ${t.en}. They're ${spotPhrase(spot)}.`
    : `Find my ${t.en}. It's ${spotPhrase(spot)}.`;
}

export function findLine(obj: HouseObject): string {
  return `Find the ${obj.en}.`;
}

export function roomLine(room: Room): string {
  return `Go to the ${room.en}.`;
}

/** Objetos que podem ser pedidos num nível. */
export function objectsForLevel(level: KidsLevel): HouseObject[] {
  const cap = Math.min(level, 3) as KidsLevel;
  return FURNITURE.filter(o => o.minLevel <= cap);
}

/**
 * Rodadas da sessão. Determinístico pelo `seed`. Nunca repete o mesmo pedido
 * em seguida; A1 nível 1 só pede objetos; A1 2–3 mistura cômodos; A2 mistura
 * "where" (preposição) com revisão de objetos.
 */
export function buildHouseRounds(level: KidsLevel, seed: string, count = 8): HouseRound[] {
  const finds: HouseRound[] = seededShuffle(objectsForLevel(level), `${seed}:find`).map(o => ({
    kind: 'find', id: `find-${o.id}`, objectId: o.id, prompt: W(findLine(o)),
    promptPt: `Ache ${o.pt}.`, skill: 'vocabulary',
  }));
  const rooms: HouseRound[] = seededShuffle(ROOMS, `${seed}:room`).map(r => ({
    kind: 'room', id: `room-${r.id}`, roomId: r.id, prompt: W(roomLine(r)),
    promptPt: `Vá até ${r.art} ${r.pt}.`, skill: 'listening',
  }));
  const wheres: HouseRound[] = seededShuffle(PLACEMENTS, `${seed}:where`).map(p => {
    const spot = spotById(p.target);
    const t = THINGS[p.thing];
    return {
      kind: 'where', id: `where-${p.thing}-${p.target}`, thing: p.thing, targetSpot: p.target, decoySpot: p.decoy,
      prompt: W(whereLine(p.thing, spot)),
      promptPt: `Ache ${thingWords(p.thing).my} ${t.pt}: ${thingWords(p.thing).verb} ${spot.pt}.`,
      skill: 'possessive_adjectives',
    };
  });

  const plan: Array<'find' | 'room' | 'where'> = [];
  for (let i = 0; i < count; i++) {
    if (level === 1) plan.push('find');
    else if (level <= 3) plan.push(i % 3 === 2 ? 'room' : 'find');
    else plan.push(i % 3 === 2 ? 'find' : 'where');
  }
  const pools = { find: finds, room: rooms, where: wheres };
  const used = { find: 0, room: 0, where: 0 };
  const out: HouseRound[] = [];
  const thingsUsed = new Set<string>();
  for (const kind of plan) {
    const pool = pools[kind];
    let pick = pool[used[kind] % pool.length];
    // A2: a mesma coisa não volta seguida (a pista falsa da anterior confundiria).
    if (kind === 'where') {
      let guard = 0;
      while (pick.kind === 'where' && thingsUsed.has(pick.thing) && guard++ < pool.length) {
        used[kind]++;
        pick = pool[used[kind] % pool.length];
      }
      if (pick.kind === 'where') { thingsUsed.clear(); thingsUsed.add(pick.thing); }
    }
    used[kind]++;
    out.push(pick);
  }
  return out;
}

export type HouseTap =
  | { type: 'object'; objectId: string }
  | { type: 'thing'; spotId: string }
  | { type: 'room'; roomId: RoomId };

export interface HouseFeedback {
  correct: boolean;
  /** Fala do Wolfie (sempre em inglês, com áudio). */
  line: VoiceLine;
  /** Explicação curta em português para a legenda. */
  pt: string;
}

const PRAISE = ['Great job!', 'Well done!', 'You found it!', 'Super!', 'Awesome!'];
export const PRAISE_LINES = PRAISE.map(W);

export function praiseFor(index: number): VoiceLine {
  return PRAISE_LINES[index % PRAISE_LINES.length];
}

/** Corrige um toque. `index` só escolhe o elogio (determinístico). */
export function judgeHouseTap(round: HouseRound, tap: HouseTap, index = 0): HouseFeedback | null {
  if (round.kind === 'room') {
    if (tap.type !== 'room') return null; // tocar em objeto numa rodada de cômodo não conta
    if (tap.roomId === round.roomId) return { correct: true, line: W(`This is the ${roomById(round.roomId).en}!`), pt: `Isso! Aqui é ${roomById(round.roomId).art} ${roomById(round.roomId).pt} (${roomById(round.roomId).en}).` };
    return null; // entrar em outro cômodo no caminho não é erro
  }
  if (tap.type === 'room') return null;

  if (round.kind === 'find') {
    if (tap.type === 'object' && tap.objectId === round.objectId) {
      const o = FURNITURE.find(f => f.id === round.objectId)!;
      return { correct: true, line: praiseFor(index), pt: `Isso! ${capitalize(o.pt)} = ${o.en}.` };
    }
    if (tap.type === 'object') {
      const wrong = FURNITURE.find(f => f.id === tap.objectId)!;
      const want = FURNITURE.find(f => f.id === round.objectId)!;
      return {
        correct: false,
        line: W(thatIsLine(wrong)),
        pt: `Isso é ${wrong.pt} (${wrong.en}). Procure ${want.pt} (${want.en}) — fica ${roomPrep(want.room)}.`,
      };
    }
    return { correct: false, line: W(`Find the ${FURNITURE.find(f => f.id === round.objectId)!.en}.`), pt: 'Agora é um móvel da casa, não um brinquedo.' };
  }

  // where
  const t = THINGS[round.thing];
  if (tap.type === 'thing' && tap.spotId === round.targetSpot) {
    return { correct: true, line: praiseFor(index), pt: `Isso! ${spotById(round.targetSpot).pt} = ${spotPhrase(spotById(round.targetSpot))}.` };
  }
  if (tap.type === 'thing' && tap.spotId === round.decoySpot) {
    const decoy = spotById(round.decoySpot);
    const target = spotById(round.targetSpot);
    return {
      correct: false,
      line: W(t.plural ? `No. These ${t.en} are ${spotPhrase(decoy)}.` : `No. This ${t.en} is ${spotPhrase(decoy)}.`),
      pt: `${thingWords(round.thing).dem} ${t.pt} ${thingWords(round.thing).verb} ${decoy.pt} (${decoy.prep}). O pedido foi ${target.pt}: "${target.prep}" = ${prepPt(target.prep)}.`,
    };
  }
  if (tap.type === 'object') {
    const wrong = FURNITURE.find(f => f.id === tap.objectId)!;
    return { correct: false, line: W(thatIsLine(wrong)), pt: `Isso é ${wrong.pt} (${wrong.en}). Procure ${thingWords(round.thing).art} ${t.pt} ${spotById(round.targetSpot).pt}.` };
  }
  return null;
}

export function thatIsLine(obj: HouseObject): string {
  return `That's the ${obj.en}.`;
}

function roomPrep(room: RoomId) {
  const r = roomById(room);
  return `${r.art === 'a' ? 'na' : 'no'} ${r.pt}`;
}

export function prepPt(p: Prep): string {
  return { on: 'em cima de', under: 'embaixo de', in: 'dentro de', 'next to': 'do lado de' }[p];
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Coisas que aparecem na casa numa rodada "where" (alvo + pista falsa). */
export function thingsInScene(round: HouseRound | undefined): Array<{ thing: ThingId; spot: Spot }> {
  if (!round || round.kind !== 'where') return [];
  return [
    { thing: round.thing, spot: spotById(round.targetSpot) },
    { thing: round.thing, spot: spotById(round.decoySpot) },
  ];
}

export const HOUSE_INTRO = W("Hi! I'm Wolfie. Welcome to my house! Listen and find.");
export const HOUSE_END = W('You did it! See you next time!');
export const HOUSE_HINT = W('Look! It is shining.');

/** Todas as falas do jogo (para gerar os áudios uma vez). */
export function allHouseLines(): VoiceLine[] {
  const lines: VoiceLine[] = [HOUSE_INTRO, HOUSE_END, HOUSE_HINT, ...PRAISE_LINES];
  for (const o of FURNITURE) {
    lines.push(W(findLine(o)), W(thatIsLine(o)), W(o.en));
  }
  for (const r of ROOMS) lines.push(W(roomLine(r)), W(`This is the ${r.en}!`));
  for (const p of PLACEMENTS) {
    const t = THINGS[p.thing];
    lines.push(W(whereLine(p.thing, spotById(p.target))));
    lines.push(W(t.plural ? `No. These ${t.en} are ${spotPhrase(spotById(p.decoy))}.` : `No. This ${t.en} is ${spotPhrase(spotById(p.decoy))}.`));
  }
  const seen = new Set<string>();
  return lines.filter(l => (seen.has(l.text) ? false : (seen.add(l.text), true)));
}
