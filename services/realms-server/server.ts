// Servidor de jogo do Forgotten Realms (salas privadas, autoritativo).
// Roda num container próprio na VPS, atrás do Caddy em wss://system.../realms-ws.
// Confere cada link pessoal no banco (realm_mp_identity, só service_role),
// guarda as salas em memória e valida todo movimento, fala e missão.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  applyMove, blockPartner, canSay, createRoom, decideJoin, leave, newCode, publicRoom, requestJoin, touchShrine,
  RECONNECT_MS, ROLE_HINT, type Dir, type Pending, type Room,
} from '../../lib/realms/rooms';
import type { Avatar, WisplingId } from '../../lib/realms/data';

const PORT = Number(process.env.PORT ?? 8787);
const SUPABASE_URL = process.env.SUPABASE_URL ?? '';
const SERVICE_KEY = process.env.SERVICE_ROLE_KEY ?? '';
const MAX_MSG_PER_SEC = 30;

interface Conn {
  ws: WebSocket;
  id: string;
  resume: string;
  student: string;
  tenant: string;
  nickname: string;
  avatar: Avatar | null;
  companion: WisplingId | null;
  room: string | null;
  msgs: number[];
}

const rooms = new Map<string, Room>();
const conns = new Map<string, Conn>();          // id → conexão
const byResume = new Map<string, Conn>();       // segredo de reconexão → conexão

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch { return null; }
}

const send = (c: Conn | undefined, msg: unknown) => { if (c && c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(msg)); };

function broadcastRoom(room: Room) {
  room.players.forEach(p => send(conns.get(p.id), { t: 'room', room: publicRoom(room, p.id) }));
}

function allowed(c: Conn): boolean {
  const now = Date.now();
  c.msgs = c.msgs.filter(t => now - t < 1000);
  c.msgs.push(now);
  return c.msgs.length <= MAX_MSG_PER_SEC;
}

function closeRoomIfEmpty(room: Room) {
  if (!room.players.length) rooms.delete(room.code);
}

function detach(c: Conn) {
  if (!c.room) return;
  const room = rooms.get(c.room);
  c.room = null;
  if (!room) return;
  if (leave(room, c.id) === 'empty') closeRoomIfEmpty(room);
  else broadcastRoom(room);
}

function pendingOf(c: Conn): Pending {
  return { id: c.id, student: c.student, nickname: c.nickname, avatar: c.avatar, companion: c.companion };
}

async function onMessage(c: Conn | null, ws: WebSocket, raw: string, setConn: (c: Conn) => void) {
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
  if (raw.length > 2000) return;

  if (!c) {
    if (m.t !== 'hello' || typeof m.token !== 'string') { ws.close(4001, 'hello first'); return; }
    // Reconexão: volta para a mesma sala, se ainda dentro do prazo.
    if (typeof m.resume === 'string' && byResume.has(m.resume)) {
      const old = byResume.get(m.resume)!;
      old.ws = ws;
      setConn(old);
      const room = old.room ? rooms.get(old.room) : undefined;
      const me = room?.players.find(p => p.id === old.id);
      if (room && me) { me.connected = true; me.disconnectedAt = null; broadcastRoom(room); }
      send(old, { t: 'welcome', id: old.id, resume: old.resume, nickname: old.nickname });
      if (room) send(old, { t: 'room', room: publicRoom(room, old.id) });
      return;
    }
    // Só para teste local (nunca no compose de produção): token "dev-<nome>" vira um aluno fictício.
    const fake = process.env.REALMS_FAKE_IDENTITY === '1' && /^dev-[a-z]{2,12}$/.test(m.token);
    const who = fake
      ? { ok: true, player: `fake-${m.token}`, tenant: 'dev', nickname: (m.token as string).slice(4), avatar: null, companion: 'lumi' as WisplingId }
      : await rpc<{ ok: boolean; reason?: string; player?: string; tenant?: string; nickname?: string; avatar?: Avatar; companion?: WisplingId }>('realm_mp_identity', { p_token: m.token });
    if (!who?.ok || !who.player || !who.tenant) { ws.send(JSON.stringify({ t: 'error', code: who?.reason ?? 'invalid' })); ws.close(4003, 'invalid'); return; }
    // Mesmo aluno em outra aba: a conexão antiga sai.
    for (const other of conns.values()) if (other.student === who.player) { detach(other); conns.delete(other.id); byResume.delete(other.resume); other.ws.close(4009, 'opened elsewhere'); }
    const conn: Conn = { ws, id: randomBytes(8).toString('hex'), resume: randomBytes(24).toString('hex'), student: who.player, tenant: who.tenant, nickname: who.nickname ?? 'Explorer', avatar: who.avatar ?? null, companion: who.companion ?? null, room: null, msgs: [] };
    conns.set(conn.id, conn); byResume.set(conn.resume, conn); setConn(conn);
    send(conn, { t: 'welcome', id: conn.id, resume: conn.resume, nickname: conn.nickname });
    return;
  }

  if (!allowed(c)) return;
  const now = Date.now();
  const room = c.room ? rooms.get(c.room) : undefined;

  switch (m.t) {
    case 'create': {
      if (room) return send(c, { t: 'error', code: 'already_in_room' });
      const code = newCode(Math.random, x => rooms.has(x));
      const r = createRoom(code, c.tenant, pendingOf(c), now);
      rooms.set(code, r); c.room = code;
      return broadcastRoom(r);
    }
    case 'join': {
      if (room) return send(c, { t: 'error', code: 'already_in_room' });
      const code = String(m.code ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      const target = rooms.get(code);
      const out = requestJoin(target, pendingOf(c), c.tenant);
      if (out.ok === false) return send(c, { t: 'error', code: out.code });
      send(c, { t: 'waiting', code });
      const host = conns.get(target!.hostId);
      send(host, { t: 'joinRequest', id: c.id, nickname: c.nickname });
      return broadcastRoom(target!);
    }
    case 'decide': {
      if (!room) return;
      const pid = String(m.id ?? '');
      const accept = m.accept === true;
      const out = decideJoin(room, c.id, pid, accept, now);
      const guest = conns.get(pid);
      if (out.ok === false) return send(c, { t: 'error', code: out.code });
      if (!accept) return send(guest, { t: 'denied' });
      if (guest) guest.room = room.code;
      broadcastRoom(room);
      if (room.players.length === 2) room.players.forEach(p => { if (p.role) send(conns.get(p.id), { t: 'event', kind: 'role', role: p.role, text: ROLE_HINT[p.role] }); });
      return;
    }
    case 'pos': {
      if (!room) return;
      const dir = (['up', 'down', 'left', 'right'] as Dir[]).includes(m.dir as Dir) ? (m.dir as Dir) : 'down';
      const wasAwake = room.bridgeAwake;
      const out = applyMove(room, c.id, Number(m.x), Number(m.y), dir, now);
      if (!out.ok) { const me = room.players.find(p => p.id === c.id); if (me) send(c, { t: 'correct', x: me.x, y: me.y }); return; }
      if (!wasAwake && room.bridgeAwake) { room.players.forEach(p => send(conns.get(p.id), { t: 'event', kind: 'bridge', text: 'The Crystal Bridge woke up! Let’s go to the island together!' })); broadcastRoom(room); }
      return;
    }
    case 'say': {
      if (!room) return;
      const phrase = String(m.phrase ?? '');
      const out = canSay(room, c.id, phrase, now);
      if (out.ok === false) return send(c, { t: 'error', code: out.code });
      return room.players.forEach(p => send(conns.get(p.id), { t: 'said', from: c.id, nickname: c.nickname, phrase }));
    }
    case 'shrine': {
      if (!room) return;
      if (room.crystal) return;
      const out = touchShrine(room, c.id);
      if (!out.ok) return send(c, { t: 'event', kind: 'hint', text: 'The crystal needs the key — and your whole team next to the shrine!' });
      room.players.forEach(p => send(conns.get(p.id), { t: 'event', kind: 'crystal', text: 'The crystal is shining! Great job, team!' }));
      return broadcastRoom(room);
    }
    case 'report': {
      if (!room) return;
      const other = room.players.find(p => p.id !== c.id);
      const reason = ['unkind', 'spam', 'other'].includes(String(m.reason)) ? String(m.reason) : 'other';
      if (other) await rpc('realm_mp_report', { p_reporter: c.student, p_reported: other.student, p_room: room.code, p_reason: reason });
      return send(c, { t: 'event', kind: 'reported', text: 'Thank you. Your school will look at it.' });
    }
    case 'block': {
      if (!room) return;
      const other = blockPartner(room, c.id);
      if (other) { const oc = conns.get(other.id); if (oc) { oc.room = null; send(oc, { t: 'kicked' }); } }
      return broadcastRoom(room);
    }
    case 'leave': {
      detach(c);
      return send(c, { t: 'left' });
    }
    default: return;
  }
}

// Posições a 10 Hz; jogadores desconectados há mais de 60 s saem da sala.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const p of [...room.players]) {
      if (!p.connected && p.disconnectedAt && now - p.disconnectedAt > RECONNECT_MS) {
        const c = conns.get(p.id);
        if (c) { c.room = null; conns.delete(c.id); byResume.delete(c.resume); }
        if (leave(room, p.id) === 'empty') { closeRoomIfEmpty(room); continue; }
        broadcastRoom(room);
      }
    }
    if (!rooms.has(room.code)) continue;
    const tick = { t: 'tick', players: room.players.map(p => ({ id: p.id, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, dir: p.dir, connected: p.connected })) };
    room.players.forEach(p => send(conns.get(p.id), tick));
  }
}, 100);

const http = createServer((req, res) => {
  if (req.url === '/realms-ws/health' || req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: conns.size }));
    return;
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({ server: http, path: '/realms-ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const origin = String(req.headers.origin ?? '');
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (allowedOrigins.length && !allowedOrigins.includes(origin)) { ws.close(4004, 'origin'); return; }
  let conn: Conn | null = null;
  const hello = setTimeout(() => { if (!conn) ws.close(4002, 'no hello'); }, 10_000);
  ws.on('message', data => { void onMessage(conn, ws, data.toString(), c => { conn = c; clearTimeout(hello); }); });
  ws.on('close', () => {
    clearTimeout(hello);
    if (!conn || conn.ws !== ws) return;
    const room = conn.room ? rooms.get(conn.room) : undefined;
    const me = room?.players.find(p => p.id === conn!.id);
    if (room && me) { me.connected = false; me.disconnectedAt = Date.now(); broadcastRoom(room); }
    else { conns.delete(conn.id); byResume.delete(conn.resume); }
  });
});

if (!SUPABASE_URL || !SERVICE_KEY) console.error('[realms] SUPABASE_URL/SERVICE_ROLE_KEY ausentes: nenhum link será aceito');
http.listen(PORT, () => console.log(`[realms] servidor de salas na porta ${PORT}`));
