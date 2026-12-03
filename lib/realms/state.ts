// Estado salvo do jogador e regras puras (sem React, sem rede).
import type { MissionKey, MissionProgress } from './missions/types';
import { newProgress } from './missions/engine';
import { BLOCKING, ITEMS, itemPhrase, pluralOf, MAP, MAP_H, MAP_W, MISSIONS, RECIPES, START, WISPLINGS, type Avatar, type ItemId, type MissionId, type Point, type WisplingId } from './data';

export interface WisplingState { found: boolean; hearts: number; scarf: string; lastPet: number }

export interface GameState {
  /** Envelope aceito pelo banco (`realm_save` só aceita v = 1). A versão do conteúdo é `rev`. */
  v: 1;
  /**
   * Save v2 (02/12/2026): `rev: 2` + `missions` (progresso das missões em dados). O jogo antigo ignora e preserva os
   * campos novos ao salvar ({...g}); o save antigo vira v2 ao abrir, sem perder nada. `petals` é o saldo de MOEDAS
   * (1:1 com as pétalas antigas, nome do campo mantido para o save antigo continuar válido).
   */
  rev?: 2;
  missions?: Partial<Record<MissionKey, MissionProgress>>;
  nickname: string;
  avatar: Avatar;
  companion: WisplingId;
  wisplings: Record<WisplingId, WisplingState>;
  inventory: Partial<Record<ItemId, number>>;
  flags: Record<string, number>;
  done: MissionId[];
  active: MissionId | null;
  pos: Point;
  petals: number;
  playSeconds: number;
  /** Quando cada recurso (árvore, arbusto, flor, galinheiro) foi colhido. */
  picked: Record<string, number>;
}

export const MAX_HEARTS = 10;
export const REGROW_MS = 45_000;
export const MAX_SAVE_BYTES = 32_000;

export function newGame(nickname: string, avatar: Avatar, companion: WisplingId): GameState {
  const wisplings = Object.fromEntries((Object.keys(WISPLINGS) as WisplingId[]).map(id => [id, { found: id === companion, hearts: id === companion ? 3 : 0, scarf: '#f43f5e', lastPet: 0 }])) as Record<WisplingId, WisplingState>;
  return { v: 1, rev: 2, missions: { M01: newProgress('M01') }, nickname, avatar, companion, wisplings, inventory: {}, flags: {}, done: [], active: null, pos: { ...START }, petals: 5, playSeconds: 0, picked: {} };
}

/** Confere um save vindo do banco/armazenamento antes de usar. */
export function parseSave(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<GameState>;
  if (g.v !== 1 || typeof g.nickname !== 'string' || !g.avatar || !g.wisplings || !g.pos) return null;
  if (!Number.isFinite(g.pos.x) || !Number.isFinite(g.pos.y)) return null;
  const done = (g.done ?? []).filter(m => MISSIONS.some(d => d.id === m));
  // Cada missão é conferida; a que vier estragada some (a M01 volta do começo, ou como revisão no save antigo).
  const missions: Partial<Record<MissionKey, MissionProgress>> = {};
  for (const [k, v] of Object.entries(g.missions ?? {})) if (validProgress(v, k)) missions[k as MissionKey] = v;
  if (!missions.M01) missions.M01 = newProgress('M01', done.includes('m1'));
  return { ...(g as GameState), rev: 2, missions, inventory: g.inventory ?? {}, flags: g.flags ?? {}, done, picked: g.picked ?? {} };
}

function validProgress(p: unknown, key: string): p is MissionProgress {
  if (!p || typeof p !== 'object') return false;
  const m = p as Partial<MissionProgress>;
  return m.id === key && /^(M0[1-9]|[CE]0[12])$/.test(key) && Number.isInteger(m.step) && Number.isInteger(m.variant) && typeof m.results === 'object' && m.results !== null
    && typeof m.done === 'boolean' && typeof m.rewarded === 'boolean';
}

export const count = (s: GameState, item: ItemId) => s.inventory[item] ?? 0;
export const has = (s: GameState, item: ItemId, n = 1) => count(s, item) >= n;
export const flag = (s: GameState, key: string) => s.flags[key] ?? 0;
export const isDone = (s: GameState, m: MissionId) => s.done.includes(m);

export function give(s: GameState, item: ItemId, n = 1): GameState {
  return { ...s, inventory: { ...s.inventory, [item]: count(s, item) + n } };
}

export function take(s: GameState, item: ItemId, n = 1): GameState {
  const left = count(s, item) - n;
  const inventory = { ...s.inventory };
  if (left <= 0) delete inventory[item]; else inventory[item] = left;
  return { ...s, inventory };
}

export const setFlag = (s: GameState, key: string, v = 1): GameState => ({ ...s, flags: { ...s.flags, [key]: v } });

/** Próxima missão disponível (a primeira ainda não feita, na ordem). */
export function nextMission(s: GameState): MissionId | null {
  return MISSIONS.find(m => !s.done.includes(m.id))?.id ?? null;
}

export const startMission = (s: GameState, m: MissionId): GameState => ({ ...s, active: m });

export function completeMission(s: GameState, m: MissionId, petals: number): GameState {
  if (s.done.includes(m)) return s;
  return { ...s, done: [...s.done, m], active: s.active === m ? null : s.active, petals: s.petals + petals };
}

/** Encontra o próximo Wispling ainda não encontrado. */
export function discoverNext(s: GameState): { state: GameState; found: WisplingId | null } {
  const id = (Object.keys(WISPLINGS) as WisplingId[]).find(w => !s.wisplings[w].found) ?? null;
  if (!id) return { state: s, found: null };
  return { state: { ...s, wisplings: { ...s.wisplings, [id]: { ...s.wisplings[id], found: true, hearts: 2 } } }, found: id };
}

export function feed(s: GameState, w: WisplingId, food: ItemId): { state: GameState; text: string } {
  if (!s.wisplings[w].found || !has(s, food)) return { state: s, text: 'You don’t have that.' };
  const loves = WISPLINGS[w].loves === food;
  const hearts = Math.min(MAX_HEARTS, s.wisplings[w].hearts + (loves ? 2 : 1));
  const next = take({ ...s, wisplings: { ...s.wisplings, [w]: { ...s.wisplings[w], hearts } } }, food);
  const n = WISPLINGS[w].name;
  return { state: next, text: loves ? `${n} loves ${pluralOf(food)}!` : `${n} says: “Thank you!”` };
}

export function pet(s: GameState, w: WisplingId, now: number): { state: GameState; text: string } {
  const st = s.wisplings[w];
  if (!st.found) return { state: s, text: '' };
  if (now - st.lastPet < 60_000) return { state: s, text: `${WISPLINGS[w].name} is happy!` };
  return { state: { ...s, wisplings: { ...s.wisplings, [w]: { ...st, lastPet: now, hearts: Math.min(MAX_HEARTS, st.hearts + 1) } } }, text: `${WISPLINGS[w].name} is very happy! ♥` };
}

export function craft(s: GameState, make: ItemId): { state: GameState; ok: boolean; text: string } {
  const r = RECIPES.find(x => x.make === make);
  if (!r) return { state: s, ok: false, text: 'You can’t make that.' };
  const missing = (Object.keys(r.needs) as ItemId[]).filter(i => !has(s, i, r.needs[i]!));
  if (missing.length) return { state: s, ok: false, text: `You need ${missing.map(i => itemPhrase(i, r.needs[i]!)).join(' and ')}.` };
  let next = s;
  (Object.keys(r.needs) as ItemId[]).forEach(i => { next = take(next, i, r.needs[i]!); });
  return { state: give(next, make), ok: true, text: `You made a ${make}! ${ITEMS[make].emoji}` };
}

// --- mapa e movimento -----------------------------------------------------------

export function walkable(s: GameState | null, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  const t = MAP[y][x];
  if (t === 'X') return !!s && flag(s, 'bridgeAwake') === 1;
  return !BLOCKING.has(t);
}

/** Caminho mais curto (BFS) até o destino ou até ficar ao lado dele. */
export function findPath(s: GameState | null, from: Point, to: Point, blocked: (x: number, y: number) => boolean = () => false): Point[] {
  const key = (p: Point) => p.y * MAP_W + p.x;
  const goals = new Set<number>();
  if (walkable(s, to.x, to.y) && !blocked(to.x, to.y)) goals.add(key(to));
  else [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const x = to.x + dx, y = to.y + dy; if (walkable(s, x, y)) goals.add(key({ x, y })); });
  if (!goals.size) return [];
  const prev = new Map<number, number>();
  const start = key(from);
  const queue = [start];
  prev.set(start, -1);
  while (queue.length) {
    const cur = queue.shift()!;
    if (goals.has(cur)) {
      const path: Point[] = [];
      for (let k = cur; k !== start; k = prev.get(k)!) path.unshift({ x: k % MAP_W, y: Math.floor(k / MAP_W) });
      return path;
    }
    const cx = cur % MAP_W, cy = Math.floor(cur / MAP_W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cx + dx, y = cy + dy, k = y * MAP_W + x;
      if (!prev.has(k) && walkable(s, x, y) && !blocked(x, y)) { prev.set(k, cur); queue.push(k); }
    }
  }
  return [];
}

/** Recurso pode ser colhido de novo? */
export const ready = (s: GameState, k: string, now: number) => now - (s.picked[k] ?? 0) > REGROW_MS;

/** Cor da flor de um canteiro (fixa pela posição). */
export function flowerAt(x: number, y: number): ItemId {
  return (['red flower', 'yellow flower', 'blue flower'] as ItemId[])[(x * 7 + y * 3) % 3];
}
