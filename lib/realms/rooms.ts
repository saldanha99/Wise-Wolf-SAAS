// Salas privadas do Forgotten Realms — regras do servidor (autoritativas), sem rede.
// O servidor (services/realms-server) só liga isto ao WebSocket.
import { BLOCKING, MAP, MAP_H, MAP_W, QUICK_PHRASES, START, type Avatar, type WisplingId } from './data';

export const MAX_PLAYERS = 2;
export const MAX_SPEED = 6.5; // tiles/s (o cliente anda a 4,2)
export const RECONNECT_MS = 60_000;
export const SAY_COOLDOWN_MS = 1200;
export const STONES = [{ x: 28, y: 3 }, { x: 28, y: 5 }];
export const SHRINE = { x: 34, y: 3 };
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';

export type Role = 'map' | 'key';
export type Dir = 'up' | 'down' | 'left' | 'right';

export interface RoomPlayer {
  id: string;
  /** Id interno do aluno: nunca vai para o outro cliente. */
  student: string;
  nickname: string;
  avatar: Avatar | null;
  companion: WisplingId | null;
  x: number; y: number; dir: Dir;
  lastMoveAt: number;
  lastSayAt: number;
  role: Role | null;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface Pending { id: string; student: string; nickname: string; avatar: Avatar | null; companion: WisplingId | null }

export interface Room {
  code: string;
  tenant: string;
  hostId: string;
  players: RoomPlayer[];
  pending: Pending[];
  bridgeAwake: boolean;
  crystal: boolean;
  createdAt: number;
  blocked: Set<string>; // alunos que o anfitrião bloqueou nesta sala
}

export type Outcome =
  | { ok: true }
  | { ok: false; code: 'room_not_found' | 'room_full' | 'other_school' | 'blocked' | 'not_host' | 'already_in_room' | 'not_in_room' | 'bad_phrase' | 'too_fast' | 'bad_move' | 'not_ready' };

export function newCode(rand: () => number, taken: (c: string) => boolean): string {
  for (let i = 0; i < 200; i++) {
    const c = Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)]).join('');
    if (!taken(c)) return c;
  }
  throw new Error('sem código livre');
}

export function createRoom(code: string, tenant: string, host: Pending, now: number): Room {
  return { code, tenant, hostId: host.id, players: [toPlayer(host, START.x, START.y, now)], pending: [], bridgeAwake: false, crystal: false, createdAt: now, blocked: new Set() };
}

function toPlayer(p: Pending, x: number, y: number, now: number): RoomPlayer {
  return { ...p, x, y, dir: 'down', lastMoveAt: now, lastSayAt: 0, role: null, connected: true, disconnectedAt: null };
}

/** Pedido de entrada: fica pendente até o anfitrião aceitar. */
export function requestJoin(room: Room | undefined, who: Pending, tenant: string): Outcome {
  if (!room) return { ok: false, code: 'room_not_found' };
  if (room.tenant !== tenant) return { ok: false, code: 'room_not_found' }; // não revela que existe em outra escola
  if (room.blocked.has(who.student)) return { ok: false, code: 'blocked' };
  if (room.players.some(p => p.student === who.student)) return { ok: false, code: 'already_in_room' };
  if (room.players.length >= MAX_PLAYERS) return { ok: false, code: 'room_full' };
  if (!room.pending.some(p => p.student === who.student)) room.pending.push(who);
  return { ok: true };
}

/** O anfitrião aceita ou recusa. Ao completar a dupla, distribui os papéis da missão. */
export function decideJoin(room: Room, byId: string, pendingId: string, accept: boolean, now: number): Outcome {
  if (room.hostId !== byId) return { ok: false, code: 'not_host' };
  const idx = room.pending.findIndex(p => p.id === pendingId);
  if (idx < 0) return { ok: false, code: 'not_in_room' };
  const [p] = room.pending.splice(idx, 1);
  if (!accept) return { ok: true };
  if (room.players.length >= MAX_PLAYERS) return { ok: false, code: 'room_full' };
  const host = room.players.find(x => x.id === room.hostId)!;
  room.players.push(toPlayer(p, host.x, host.y, now));
  if (room.players.length === 2) {
    room.players[0].role = 'map';
    room.players[1].role = 'key';
  }
  return { ok: true };
}

export function walkableForRoom(room: Room, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  const t = MAP[y][x];
  if (t === 'X') return room.bridgeAwake;
  return !BLOCKING.has(t);
}

/** Movimento enviado pelo cliente: o servidor confere velocidade e mapa. */
export function applyMove(room: Room, id: string, x: number, y: number, dir: Dir, now: number): Outcome {
  const p = room.players.find(q => q.id === id);
  if (!p) return { ok: false, code: 'not_in_room' };
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, code: 'bad_move' };
  const dt = Math.max(0.05, (now - p.lastMoveAt) / 1000);
  const dist = Math.hypot(x - p.x, y - p.y);
  if (dist > MAX_SPEED * dt + 0.6) return { ok: false, code: 'too_fast' };
  if (!walkableForRoom(room, Math.round(x), Math.round(y))) return { ok: false, code: 'bad_move' };
  p.x = x; p.y = y; p.dir = dir; p.lastMoveAt = now;
  updateBridge(room);
  return { ok: true };
}

/** A ponte acorda quando cada jogador está numa pedra diferente ao mesmo tempo. */
export function updateBridge(room: Room): boolean {
  if (room.bridgeAwake || room.players.length < 2) return false;
  const on = STONES.map(s => room.players.find(p => p.connected && Math.round(p.x) === s.x && Math.round(p.y) === s.y));
  if (on[0] && on[1] && on[0].id !== on[1].id) { room.bridgeAwake = true; return true; }
  return false;
}

/** Cristal: quem tem a chave toca o santuário com o colega por perto. */
export function touchShrine(room: Room, id: string): Outcome {
  const p = room.players.find(q => q.id === id);
  if (!p) return { ok: false, code: 'not_in_room' };
  const other = room.players.find(q => q.id !== id);
  const near = (q: RoomPlayer, r: number) => Math.abs(Math.round(q.x) - SHRINE.x) + Math.abs(Math.round(q.y) - SHRINE.y) <= r;
  if (!room.bridgeAwake || p.role !== 'key' || !near(p, 1) || !other || !near(other, 4)) return { ok: false, code: 'not_ready' };
  room.crystal = true;
  return { ok: true };
}

/** Só frases da lista; com intervalo mínimo (anti-flood). */
export function canSay(room: Room, id: string, phrase: string, now: number): Outcome {
  const p = room.players.find(q => q.id === id);
  if (!p) return { ok: false, code: 'not_in_room' };
  if (!QUICK_PHRASES.some(q => q.text === phrase)) return { ok: false, code: 'bad_phrase' };
  if (now - p.lastSayAt < SAY_COOLDOWN_MS) return { ok: false, code: 'too_fast' };
  p.lastSayAt = now;
  return { ok: true };
}

/** Sai da sala. Se o anfitrião sai, o outro vira anfitrião; sala vazia acaba. */
export function leave(room: Room, id: string): 'empty' | 'left' {
  room.players = room.players.filter(p => p.id !== id);
  room.pending = room.pending.filter(p => p.id !== id);
  if (!room.players.length) return 'empty';
  if (room.hostId === id) room.hostId = room.players[0].id;
  room.players.forEach(p => { p.role = null; });
  return 'left';
}

/** Bloquear: o anfitrião tira o colega e ele não volta mais nesta sala. */
export function blockPartner(room: Room, byId: string): RoomPlayer | null {
  const other = room.players.find(p => p.id !== byId);
  if (!other) return null;
  room.blocked.add(other.student);
  leave(room, other.id);
  return other;
}

/** O que cada cliente pode ver da sala (sem o id interno do aluno). */
export function publicRoom(room: Room, forId: string) {
  return {
    code: room.code,
    hostId: room.hostId,
    you: forId,
    bridgeAwake: room.bridgeAwake,
    crystal: room.crystal,
    players: room.players.map(p => ({ id: p.id, nickname: p.nickname, avatar: p.avatar, companion: p.companion, x: p.x, y: p.y, dir: p.dir, role: p.role, connected: p.connected })),
    pending: room.hostId === forId ? room.pending.map(p => ({ id: p.id, nickname: p.nickname })) : [],
  };
}

export const ROLE_HINT: Record<Role, string> = {
  map: 'You know a secret: the crystal is on the island, next to the old shrine. Tell your friend! To wake the Crystal Bridge, each of you stands on one glowing stone.',
  key: 'You have the crystal key! Your friend knows where the crystal is. Ask: “Where is the crystal?” To wake the bridge, each of you stands on one glowing stone.',
};
