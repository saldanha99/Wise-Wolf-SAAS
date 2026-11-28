import { describe, expect, it } from 'vitest';
import { act, COVER, initialState, isSafe, roomsFor, tick, verbsFor, wiseHint, type Action, type Room, type SneakState } from './sneak';
import type { KidsLevel } from './content';

const LEVELS: KidsLevel[] = [1, 2, 3, 4, 5];
const at = (room: Room, pos: number, patch: Partial<SneakState> = {}): SneakState => ({ ...initialState(room.level), pos, ...patch });
const toLooking = (room: Room, s: SneakState) => tick(room, tick(room, s, s.phaseLeft + 0.01), 100);

/** Jogador "perfeito": anda quando o guarda está de costas, se esconde antes de ele olhar. */
function solve(room: Room): SneakState {
  let s = initialState(room.level);
  const verbs = verbsFor(room.level);
  for (let step = 0; step < 2000 && !s.won; step++) {
    const tile = room.tiles[s.pos];
    const next = room.tiles[s.pos + 1];
    if (s.phase === 'away' && s.phaseLeft > 1.2) {
      if (tile.kind === 'key' && !s.hasKey) s = act(room, s, { verb: 'pickup' });
      else if (next?.kind === 'door' && !s.doorOpen) s = act(room, s, { verb: 'open' });
      else if (next?.kind === 'noise') s = act(room, s, { verb: 'jump' });
      else s = act(room, { ...s, posture: s.posture === 'crouch' ? 'stand' : s.posture } as SneakState, { verb: 'sneak' });
    } else if (!isSafe(room, s)) {
      if (tile.kind === 'cover') s = act(room, s, verbs.find(v => v.verb === 'hide' && (!v.prep || v.prep === COVER[tile.cover].prep))!);
      else if (tile.kind === 'wall') s = act(room, s, { verb: 'crouch' });
      else s = act(room, s, { verb: 'sneak' });
    }
    s = tick(room, s, 0.5);
  }
  return s;
}

describe('Shadow Sneak', () => {
  it('toda sala de todo nível tem saída sem ser pego', () => {
    LEVELS.forEach(level => roomsFor(level).forEach((room, i) => {
      const s = solve(room);
      expect(s.won, `nível ${level} sala ${i}`).toBe(true);
      expect(s.caught, `nível ${level} sala ${i}`).toBe(0);
    }));
  });

  it('parado no chão quando o guarda olha = pego e volta para a lanterna', () => {
    const room = roomsFor(1)[0];
    const s = toLooking(room, at(room, 1));
    expect(s.caught).toBe(1);
    expect(s.pos).toBe(0);
    expect(s.say?.en).toContain('Who’s there');
  });

  it('escondido na cobertura está seguro; sair na hora errada é pego', () => {
    const room = roomsFor(1)[0];
    const hidden = act(room, at(room, 2), { verb: 'hide' });
    expect(hidden.posture).toBe('hidden');
    const looking = toLooking(room, hidden);
    expect(looking.caught).toBe(0);
    expect(act(room, looking, { verb: 'sneak' }).caught).toBe(1);
  });

  it('nível 4: a preposição precisa combinar com o esconderijo', () => {
    const room = roomsFor(4)[0];
    const pos = room.tiles.findIndex(t => t.kind === 'cover' && t.cover === 'table');
    expect(act(room, at(room, pos), { verb: 'hide', prep: 'inside' }).say?.en).toBe('I can’t hide inside the table!');
    expect(act(room, at(room, pos), { verb: 'hide', prep: 'under' }).posture).toBe('hidden');
  });

  it('piso que range acorda o guarda; pular passa em silêncio', () => {
    const room = roomsFor(3)[0];
    const before = room.tiles.findIndex(t => t.kind === 'noise') - 1;
    expect(act(room, at(room, before), { verb: 'sneak' }).phase).toBe('warning');
    const jumped = act(room, at(room, before), { verb: 'jump' });
    expect(jumped.phase).toBe('away');
    expect(jumped.pos).toBe(before + 2);
  });

  it('porta fechada precisa da chave', () => {
    const room = roomsFor(5)[0];
    const door = room.tiles.findIndex(t => t.kind === 'door');
    expect(act(room, at(room, door - 1), { verb: 'open' }).say?.en).toBe('I need a key!');
    expect(act(room, at(room, door - 1), { verb: 'sneak' }).pos).toBe(door - 1);
    const open = act(room, at(room, door - 1, { hasKey: true }), { verb: 'open' });
    expect(open.doorOpen).toBe(true);
    expect(act(room, open, { verb: 'sneak' }).pos).toBe(door);
  });

  it('verbo fora de lugar vira frase em inglês, nunca erro', () => {
    const room = roomsFor(1)[0];
    expect(act(room, at(room, 0), { verb: 'hide' }).say?.en).toBe('There’s nowhere to hide here!');
  });

  it('níveis 1–2 têm o WISE dizendo o verbo; do 3 em diante, não', () => {
    const r1 = roomsFor(1)[0];
    expect(wiseHint(r1, at(r1, 0))).toEqual<Action>({ verb: 'sneak' });
    const r3 = roomsFor(3)[0];
    expect(wiseHint(r3, at(r3, 0))).toBeNull();
  });
});
