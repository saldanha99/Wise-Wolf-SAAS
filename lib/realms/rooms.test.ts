import { describe, expect, it } from 'vitest';
import { applyMove, blockPartner, canSay, createRoom, decideJoin, leave, newCode, publicRoom, requestJoin, STONES, SHRINE, touchShrine, type Pending, type Room } from './rooms';

const who = (id: string, student = `s-${id}`): Pending => ({ id, student, nickname: id.toUpperCase(), avatar: null, companion: null });

function pair(): Room {
  const room = createRoom('BCDF', 'school-a', who('a'), 0);
  expect(requestJoin(room, who('b'), 'school-a')).toEqual({ ok: true });
  expect(decideJoin(room, 'a', 'b', true, 0)).toEqual({ ok: true });
  return room;
}

/** Anda em passos válidos (velocidade do cliente) até o destino. */
function walk(room: Room, id: string, path: [number, number][], t0: number): number {
  let t = t0;
  for (const [x, y] of path) { t += 300; expect(applyMove(room, id, x, y, 'down', t)).toEqual({ ok: true }); }
  return t;
}

describe('salas privadas', () => {
  it('código de 4 letras sem vogais e sem repetir', () => {
    const taken = new Set(['BBBB']);
    let n = 0;
    const c = newCode(() => (n++ < 4 ? 0 : 0.3), x => taken.has(x));
    expect(c).not.toBe('BBBB');
    expect(c).toMatch(/^[B-DF-HJ-NP-TV-XZ]{4}$/);
  });

  it('entrar exige aprovação do anfitrião; outra escola nem vê a sala', () => {
    const room = createRoom('BCDF', 'school-a', who('a'), 0);
    expect(requestJoin(room, who('x'), 'school-b')).toEqual({ ok: false, code: 'room_not_found' });
    requestJoin(room, who('b'), 'school-a');
    expect(room.players).toHaveLength(1);
    expect(publicRoom(room, 'a').pending).toEqual([{ id: 'b', nickname: 'B' }]);
    expect(publicRoom(room, 'b').pending).toEqual([]);
    expect(decideJoin(room, 'b', 'b', true, 0)).toEqual({ ok: false, code: 'not_host' });
    decideJoin(room, 'a', 'b', false, 0);
    expect(room.players).toHaveLength(1);
  });

  it('dupla cheia; papéis divididos; o id do aluno nunca vai para o cliente', () => {
    const room = pair();
    expect(requestJoin(room, who('c'), 'school-a')).toEqual({ ok: false, code: 'room_full' });
    expect(room.players.map(p => p.role)).toEqual(['map', 'key']);
    expect(JSON.stringify(publicRoom(room, 'a'))).not.toContain('s-a');
  });

  it('servidor recusa teleporte e parede', () => {
    const room = pair();
    expect(applyMove(room, 'a', 30, 20, 'down', 100).ok).toBe(false);
    expect(applyMove(room, 'a', 0, 0, 'down', 5000).ok).toBe(false); // árvore da borda
    expect(applyMove(room, 'a', 29, 4, 'down', 5000).ok).toBe(false); // ponte ainda dormindo
  });

  it('a ponte só acorda com os dois, um em cada pedra; o cristal exige a chave e o time junto', () => {
    const room = pair();
    room.players.forEach(p => { p.x = 27; p.y = 4; p.lastMoveAt = 0; });
    let t = walk(room, 'a', [[28, 4], [STONES[0].x, STONES[0].y]], 0);
    expect(room.bridgeAwake).toBe(false);
    t = walk(room, 'b', [[28, 4], [STONES[1].x, STONES[1].y]], t);
    expect(room.bridgeAwake).toBe(true);
    // atravessam até o santuário
    const toShrine: [number, number][] = [[28, 4], [29, 4], [30, 4], [31, 4], [32, 4], [33, 4], [34, 4]];
    t = walk(room, 'a', toShrine, t);
    expect(touchShrine(room, 'a')).toEqual({ ok: false, code: 'not_ready' }); // 'a' é o mapa, não tem a chave
    expect(touchShrine(room, 'b')).toEqual({ ok: false, code: 'not_ready' }); // 'b' ainda longe
    walk(room, 'b', toShrine, t);
    expect(Math.abs(Math.round(room.players[1].x) - SHRINE.x) + Math.abs(Math.round(room.players[1].y) - SHRINE.y)).toBe(1);
    expect(touchShrine(room, 'b')).toEqual({ ok: true });
    expect(room.crystal).toBe(true);
  });

  it('chat só com frases da lista e sem flood', () => {
    const room = pair();
    expect(canSay(room, 'a', 'Follow me!', 10_000)).toEqual({ ok: true });
    expect(canSay(room, 'a', 'Hello!', 10_100)).toEqual({ ok: false, code: 'too_fast' });
    expect(canSay(room, 'a', 'my phone is 1199999', 20_000)).toEqual({ ok: false, code: 'bad_phrase' });
  });

  it('bloquear tira o colega e ele não volta; anfitrião que sai passa a vez', () => {
    const room = pair();
    blockPartner(room, 'a');
    expect(room.players.map(p => p.id)).toEqual(['a']);
    expect(requestJoin(room, who('b'), 'school-a')).toEqual({ ok: false, code: 'blocked' });
    const r2 = pair();
    expect(leave(r2, 'a')).toBe('left');
    expect(r2.hostId).toBe('b');
    expect(leave(r2, 'b')).toBe('empty');
  });
});
