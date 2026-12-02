import { describe, expect, it } from 'vitest';
import { MAP, MAP_H, MAP_W, MISSIONS, NPCS, SPOTS, START, type NpcId, type Point } from './data';
import { interact, objective, quickChat, talkTo, type Talk } from './dialogs';
import { craft, feed, findPath, newGame, parseSave, walkable, type GameState } from './state';

const avatar = { hair: 'short', hairColor: '#111', eyes: '#111', skin: '#fde3c8', outfit: '#2563eb', accessory: 'none', cls: 'explorer' } as const;

/** Escolhe a opção cujo texto contém `pick` (ou a primeira) e devolve o resultado. */
function answer(t: Talk, pick?: string): Talk {
  if (!t.choices?.length) return t;
  const c = t.choices.find(x => !pick || x.text.includes(pick)) ?? t.choices[0];
  return c.run(t.state);
}
const talk = (s: GameState, id: NpcId, ...picks: string[]) => { let t = talkTo(s, id); for (const p of picks) t = answer(t, p); while (t.choices?.length) t = answer(t); return t.state; };
const touch = (s: GameState, p: Point, pick?: string) => { const t = interact(s, p.x, p.y, Date.now()); expect(t, `nada em ${p.x},${p.y}`).not.toBeNull(); return answer(t!, pick).state; };
const findTile = (ch: string) => { for (let y = 0; y < MAP_H; y++) { const x = MAP[y].indexOf(ch); if (x >= 0) return { x, y }; } throw new Error(ch); };

function reachable(s: GameState | null, from: Point): Set<string> {
  const seen = new Set([`${from.x},${from.y}`]); const q = [from];
  while (q.length) { const p = q.shift()!; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = p.x + dx, y = p.y + dy, k = `${x},${y}`; if (!seen.has(k) && walkable(s, x, y)) { seen.add(k); q.push({ x, y }); } } }
  return seen;
}
const adjacentReachable = (r: Set<string>, p: Point) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => r.has(`${p.x + dx},${p.y + dy}`));

describe('RPG — mapa', () => {
  it('mapa retangular, borda fechada, início andável', () => {
    expect(MAP.every(r => r.length === MAP_W)).toBe(true);
    expect(walkable(null, START.x, START.y)).toBe(true);
  });

  it('todo morador e todo lugar de missão alcançável a pé (o santuário só com a ponte acordada)', () => {
    const asleep = reachable(null, START);
    NPCS.forEach(n => expect(adjacentReachable(asleep, n.pos), n.id).toBe(true));
    (Object.keys(SPOTS) as (keyof typeof SPOTS)[]).filter(k => k !== 'shrine').forEach(k => expect(adjacentReachable(asleep, SPOTS[k]), k).toBe(true));
    expect(adjacentReachable(asleep, SPOTS.shrine)).toBe(false);
    const awake = { ...newGame('A', avatar, 'lumi'), flags: { bridgeAwake: 1 } };
    expect(adjacentReachable(reachable(awake, START), SPOTS.shrine)).toBe(true);
  });

  it('caminho por toque contorna obstáculos', () => {
    const p = findPath(null, START, NPCS.find(n => n.id === 'momo')!.pos);
    expect(p.length).toBeGreaterThan(3);
    p.forEach(step => expect(walkable(null, step.x, step.y)).toBe(true));
  });
});

describe('RPG — as 8 missões do começo ao fim', () => {
  it('jogo completo', () => {
    let s = newGame('Davi', avatar, 'sprout');
    expect(objective(s)).toBe('Talk to Elder Rowan.');

    // m1: apresentações
    s = talk(s, 'rowan', 'My name is Davi', 'Yes, I am');
    expect(s.active).toBe('m1');
    for (const n of ['hana', 'momo', 'kai'] as NpcId[]) s = talk(s, n, 'Hello! I’m Davi');
    s = talk(s, 'rowan');
    expect(s.done).toContain('m1');
    expect(s.inventory.map).toBe(1);

    // m2: luzes atrás, embaixo, ao lado
    s = talk(s, 'rowan', 'Yes, I can');
    s = touch(s, SPOTS.bigTree); s = touch(s, SPOTS.underBridge); s = touch(s, SPOTS.nextToWell);
    expect(Object.values(s.wisplings).filter(w => w.found)).toHaveLength(2);
    s = talk(s, 'rowan');
    expect(s.done).toContain('m2');

    // m3: padaria (maçãs nas macieiras, ovos no galinheiro)
    s = talk(s, 'momo', 'Sure!');
    let t = 0;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (MAP[y][x] === 'A' && t < 2) { s = touch(s, { x, y }); t++; }
    for (let i = 0; i < 3; i++) s = { ...touch(s, SPOTS.coop), picked: {} };
    s = talk(s, 'momo');
    expect(s.done).toContain('m3');
    expect(s.inventory.bread).toBe(2);

    // m4: lanternas fora de ordem recusam, na ordem acendem; acorda o 3º Wispling
    s = talk(s, 'hana', 'Okay!');
    const wrong = interact(s, SPOTS.lantern3.x, SPOTS.lantern3.y, Date.now())!;
    expect(wrong.lines[0].text).toContain('Next, light the red lantern');
    for (const k of ['lantern1', 'lantern2', 'lantern3', 'lantern4'] as const) s = touch(s, SPOTS[k]);
    s = talk(s, 'hana');
    expect(s.done).toContain('m4');
    expect(Object.values(s.wisplings).every(w => w.found)).toBe(true);

    // m5: chapéu azul E bolsa amarela
    s = talk(s, 'kai', 'Don’t worry');
    expect(answer(talkTo(s, 'yuki'), 'Are you Aya?').lines[0].text).toContain('No, I’m not');
    expect(answer(talkTo(s, 'mei'), 'Are you Aya?').lines[0].text).toContain('No, I’m not');
    s = talk(s, 'aya', 'Are you Aya?', 'Yes!');
    s = talk(s, 'kai');
    expect(s.done).toContain('m5');

    // m6 (A2): What are you doing? → óculos ao lado do Taro
    s = talk(s, 'rowan', 'Sure!');
    expect(interact(s, SPOTS.bench.x, SPOTS.bench.y, Date.now())!.state.inventory.glasses).toBeUndefined();
    for (const n of ['ume', 'mina', 'kenji'] as NpcId[]) s = talk(s, n, 'What are you doing?');
    s = touch(s, SPOTS.bench);
    expect(s.inventory.glasses).toBe(1);
    s = talk(s, 'rowan');
    expect(s.done).toContain('m6');

    // m7 (A2): testemunhas no passado, Pebble empurra a pedra, história em ordem
    s = talk(s, 'rowan', 'Let’s find');
    expect(interact(s, SPOTS.oldRock.x, SPOTS.oldRock.y, Date.now())!.lines[0].text).toContain('first');
    for (const n of ['hana', 'kenji', 'fern'] as NpcId[]) s = talkTo(s, n).state;
    s = touch(s, SPOTS.oldRock, 'Pebble');
    expect(s.inventory.bell).toBe(1);
    let story = talkTo(s, 'rowan');
    story = answer(story, 'took'); story = answer(story, 'ran across'); story = answer(story, 'pushed');
    s = story.state;
    expect(s.done).toContain('m7');

    // cooperativa (versão solo): perguntar ao WISE, Lumi acorda a ponte, a chave abre o cristal
    s = talk(s, 'rowan', 'Let’s go!');
    expect(s.inventory['bridge key']).toBe(1);
    expect(walkable(s, 29, 4)).toBe(false);
    s = quickChat(s, 'Where is the crystal?').state;
    s = touch(s, SPOTS.crystalBridge, 'Lumi');
    expect(walkable(s, 29, 4)).toBe(true);
    s = touch(s, SPOTS.shrine, 'I have the key');
    expect(s.done).toEqual(MISSIONS.map(m => m.id));
    expect(objective(s)).toBe('Explore Sakura Valley!');

    // save volta igual
    expect(parseSave(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('história no presente vira recast gentil, sem travar', () => {
    let s = newGame('Ana', avatar, 'pebble');
    s = { ...s, done: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'], active: 'm7', inventory: { bell: 1 } };
    let t = talkTo(s, 'rowan');
    // Auditoria 02/12: o presente mostra o modelo e pede de novo, na MESMA etapa (não avança).
    t = answer(t, 'takes');
    expect(t.lines[0].text).toContain('Listen again. Yesterday, a little fox took the bell. Try again.');
    expect(t.state.done).not.toContain('m7');
    t = answer(t, 'took');
    t = answer(t, 'runs');
    expect(t.lines[0].text).toContain('Try again');
    t = answer(t, 'ran'); t = answer(t, 'pushes'); t = answer(t, 'pushed');
    expect(t.state.done).toContain('m7');
    expect(t.events?.some(e => e.kind === 'recast')).toBe(true);
  });
});

describe('RPG — Wisplings e oficina', () => {
  it('comida preferida vale mais coração', () => {
    const s = { ...newGame('A', avatar, 'pebble'), inventory: { apple: 1, berry: 1 } };
    const loved = feed(s, 'pebble', 'apple');
    expect(loved.text).toContain('loves apples');
    expect(loved.state.wisplings.pebble.hearts).toBe(5);
    expect(feed(s, 'pebble', 'berry').state.wisplings.pebble.hearts).toBe(4);
  });

  it('coroa de flores precisa das três cores', () => {
    const s = { ...newGame('A', avatar, 'lumi'), inventory: { 'red flower': 1, 'yellow flower': 1 } };
    expect(craft(s, 'flower crown').ok).toBe(false);
    const ok = craft({ ...s, inventory: { ...s.inventory, 'blue flower': 1 } }, 'flower crown');
    expect(ok.ok).toBe(true);
    expect(ok.state.inventory['flower crown']).toBe(1);
  });

  it('save estranho é recusado', () => {
    expect(parseSave({ v: 2 })).toBeNull();
    expect(parseSave(null)).toBeNull();
    expect(parseSave({ v: 1, nickname: 'x' })).toBeNull();
  });

  it('o lobo está sempre lá: Elder Rowan é um lobo e o WISE responde no chat', () => {
    expect(NPCS.find(n => n.id === 'rowan')!.look.kind).toBe('wolf');
    expect(quickChat(newGame('A', avatar, 'lumi'), 'Hello!').lines[0].who).toBe('WISE');
  });
});
