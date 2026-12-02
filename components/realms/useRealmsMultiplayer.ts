// Conexão do jogo com o servidor de salas (WebSocket). O servidor decide tudo;
// aqui só mandamos a posição e as ações e desenhamos o que ele responde.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Avatar, WisplingId } from '../../lib/realms/data';

export interface MpPlayer { id: string; nickname: string; avatar: Avatar | null; companion: WisplingId | null; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right'; role: 'map' | 'key' | null; connected: boolean }
export interface MpRoom { code: string; hostId: string; you: string; bridgeAwake: boolean; crystal: boolean; players: MpPlayer[]; pending: { id: string; nickname: string }[] }
export type MpStatus = 'off' | 'connecting' | 'ready' | 'error';

export interface MpHandlers {
  onEvent: (kind: string, text: string, role?: 'map' | 'key') => void;
  onSaid: (nickname: string, phrase: string, mine: boolean) => void;
  onCorrect: (x: number, y: number) => void;
  onNotice: (text: string) => void;
}

const ERRORS: Record<string, string> = {
  room_not_found: 'We can’t find that room. Check the code!',
  room_full: 'That room is full.',
  blocked: 'You can’t join that room.',
  already_in_room: 'You are already in a room.',
  no_character: 'Create your explorer first!',
  invalid: 'Your adventure link doesn’t work. Ask your teacher.',
  bad_phrase: 'Use the chat bubbles.',
  too_fast: 'Wait a second…',
};

function wsUrl(): string {
  const p = new URLSearchParams(window.location.search);
  if (import.meta.env.DEV && p.get('ws')) return p.get('ws')!;
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/realms-ws`;
}

export function useRealmsMultiplayer(token: string, handlers: MpHandlers) {
  const [status, setStatus] = useState<MpStatus>('off');
  const [room, setRoom] = useState<MpRoom | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const roomRef = useRef<MpRoom | null>(null);
  const targetsRef = useRef(new Map<string, { x: number; y: number; dir: MpPlayer['dir']; connected: boolean }>());
  const drawRef = useRef(new Map<string, { x: number; y: number }>());
  const bubblesRef = useRef(new Map<string, { text: string; until: number }>());
  const resumeRef = useRef<string | null>(null);
  const myIdRef = useRef<string | null>(null);
  const wantRef = useRef(false);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const lastSent = useRef({ x: -1, y: -1, at: 0 });

  const send = (o: unknown) => { const ws = wsRef.current; if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); };

  const connect = useCallback(() => {
    if (!token || (wsRef.current && wsRef.current.readyState <= 1)) return;
    wantRef.current = true;
    setStatus('connecting'); setError(null);
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token, resume: resumeRef.current ?? undefined }));
    ws.onmessage = ev => {
      let m: { t?: string } & Record<string, unknown>;
      try { m = JSON.parse(String(ev.data)) as typeof m; } catch { return; }
      const h = handlersRef.current;
      const str = (k: string) => String(m[k] ?? '');
      switch (m.t) {
        case 'welcome': resumeRef.current = str('resume'); myIdRef.current = str('id'); setStatus('ready'); break;
        case 'room': {
          const r = m.room as MpRoom;
          roomRef.current = r; setRoom(r); setWaiting(null);
          r.players.forEach(p => { if (!targetsRef.current.has(p.id)) targetsRef.current.set(p.id, { x: p.x, y: p.y, dir: p.dir, connected: p.connected }); });
          break;
        }
        case 'tick': (m.players as { id: string; x: number; y: number; dir: MpPlayer['dir']; connected: boolean }[]).forEach(p => targetsRef.current.set(p.id, p)); break;
        case 'waiting': setWaiting(str('code')); break;
        case 'joinRequest': h.onNotice(`${str('nickname')} wants to join your room!`); break;
        case 'denied': setWaiting(null); h.onNotice('You could not join this room.'); break;
        case 'kicked': roomRef.current = null; setRoom(null); h.onNotice('You were removed from the room.'); break;
        case 'left': roomRef.current = null; setRoom(null); break;
        case 'said': bubblesRef.current.set(str('from'), { text: str('phrase'), until: Date.now() + 3500 }); h.onSaid(str('nickname'), str('phrase'), str('from') === myIdRef.current); break;
        case 'correct': { const x = Number(m.x), y = Number(m.y); h.onCorrect(x, y); lastSent.current = { x, y, at: Date.now() }; break; }
        case 'event': h.onEvent(str('kind'), str('text'), m.role === 'map' || m.role === 'key' ? m.role : undefined); break;
        case 'error': setError(ERRORS[str('code')] ?? 'Oops! Try again.'); if (m.code === 'invalid' || m.code === 'no_character') wantRef.current = false; break;
        default: break;
      }
    };
    ws.onclose = () => {
      setStatus(s => (s === 'ready' || s === 'connecting' ? 'error' : s));
      // Tenta voltar sozinho (o servidor guarda a vaga na sala por 60 s).
      if (wantRef.current) window.setTimeout(() => { if (wantRef.current) connect(); }, 2000);
    };
  }, [token]);

  useEffect(() => () => { wantRef.current = false; wsRef.current?.close(); }, []);

  /** Manda a posição no máximo 10 vezes por segundo, só quando muda. */
  const sendPos = useCallback((x: number, y: number, dir: string) => {
    if (!roomRef.current) return;
    const now = Date.now();
    if (now - lastSent.current.at < 100) return;
    if (Math.abs(x - lastSent.current.x) < 0.02 && Math.abs(y - lastSent.current.y) < 0.02) return;
    lastSent.current = { x, y, at: now };
    send({ t: 'pos', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, dir });
  }, []);

  /** Posição suavizada dos outros jogadores para desenhar. */
  const othersForDraw = useCallback((dt: number) => {
    const r = roomRef.current; const me = myIdRef.current;
    if (!r) return [];
    return r.players.filter(p => p.id !== me).map(p => {
      const t = targetsRef.current.get(p.id) ?? p;
      const d = drawRef.current.get(p.id) ?? { x: t.x, y: t.y };
      const k = Math.min(1, dt * 12);
      const nd = { x: d.x + (t.x - d.x) * k, y: d.y + (t.y - d.y) * k };
      drawRef.current.set(p.id, nd);
      return { ...p, x: nd.x, y: nd.y, dir: t.dir, connected: t.connected };
    });
  }, []);

  return {
    status, room, waiting, error, myIdRef, bubblesRef, roomRef,
    connect,
    create: () => { setError(null); send({ t: 'create' }); },
    join: (code: string) => { setError(null); send({ t: 'join', code }); },
    decide: (id: string, accept: boolean) => send({ t: 'decide', id, accept }),
    leave: () => send({ t: 'leave' }),
    say: (phrase: string) => send({ t: 'say', phrase }),
    report: (reason: 'unkind' | 'spam' | 'other') => send({ t: 'report', reason }),
    block: () => send({ t: 'block' }),
    shrine: () => send({ t: 'shrine' }),
    sendPos, othersForDraw,
  };
}
