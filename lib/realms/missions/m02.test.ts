// M02 · The Gate Card: conteúdo, cartão de idade fictício e prova de saída 2/2 (doc 02).
import { describe, expect, it } from 'vitest';
import { newGame, parseSave } from '../state';
import { missingTranslations, normalizeTokens, numberWord, submit, tileToken } from './engine';
import { M01 } from './m01';
import { M02 } from './m02';
import { NPCS } from '../data';
import { activeMission, ageCardFor, pilotTarget, ensureStarted, finishMission, gateLines, pilotOf, pilotRoute, progressOf, withProgress } from './pilot';
import type { MissionProgress } from './types';

const avatar = { hair: 'short' as const, hairColor: '#111827', eyes: '#1e293b', skin: '#f1c9a5', outfit: '#2563eb', accessory: 'none' as const, cls: 'explorer' as const };
const tiles = (age: number, ...t: string[]) => t.map(x => tileToken(x, age));

/** Save com a M01 concluída e recompensada (ponto de partida da M02). */
function afterM01() {
  let s = newGame('Ana', avatar, 'lumi');
  s = withProgress(s, { ...pilotOf(s), started: true, name: 'Sky', step: M01.steps.length, done: true, results: Object.fromEntries(M01.required.map(id => [id, { ok: true, mode: 'tiles' as const, helped: false, attempts: 1 }])) });
  return finishMission(s, 'M01').state;
}

function play(p: MissionProgress, stopAt?: string): MissionProgress {
  const a = p.age!;
  const answers: Record<string, () => string | string[]> = {
    L1: () => '7', L2: () => '9',
    R1: () => tiles(a, 'How', 'old', 'are', 'you'), R2: () => tiles(a, 'I', 'am', 'seven', 'years', 'old'),
    S1: () => 'am', S2: () => tiles(a, 'I', 'am', '{age}', 'years', 'old'),
    Q1: () => normalizeTokens('How old are you?', 'Sky'), Q2: () => normalizeTokens(`I am ${a} years old.`, 'Sky'),
  };
  let cur = p;
  while (!cur.done && M02.steps[cur.step] && M02.steps[cur.step].id !== stopAt) {
    const id = M02.steps[cur.step].id;
    cur = submit(M02, cur, answers[id](), id.startsWith('Q') ? 'typed' : 'tiles').progress;
  }
  return cur;
}

describe('M02 — conteúdo e campanha', () => {
  it('toda instrução tem inglês e português', () => {
    expect(missingTranslations(M02)).toEqual([]);
  });
  it('depois da M01, a M02 abre com o Kai no portão', () => {
    const s = afterM01();
    expect(activeMission(s)?.def.id).toBe('M02');
    expect(pilotRoute(s, 'kai')).toEqual({ kind: 'activity' });
    expect(pilotRoute(s, 'momo')?.kind).toBe('lines');
    expect(gateLines(s)[0].text).toBe('The gate is closed. Talk to Kai.');
  });
  it('o cartão de idade é fictício (6–9), estável e entregue ao começar', () => {
    const s = ensureStarted(afterM01(), M02);
    const p = progressOf(s, 'M02');
    expect(p.started).toBe(true);
    expect(p.age).toBe(ageCardFor(s, 'M02'));
    expect(p.age! >= 6 && p.age! <= 9).toBe(true);
    expect(ensureStarted(s, M02)).toBe(s); // não sorteia de novo
  });
});

describe('M02 — prova de saída', () => {
  const start = () => progressOf(ensureStarted(afterM01(), M02), 'M02');

  it('fluxo completo L1 → Q2 conclui', () => {
    expect(play(start()).done).toBe(true);
  });
  it('Q2 aceita o algarismo ("I’m 8 years old") e recusa a idade errada', () => {
    const p = play(start(), 'Q2');
    const ok = submit(M02, p, normalizeTokens(`I’m ${p.age} years old!`, 'Sky'), 'typed');
    expect(ok.completed).toBe(true);
    const wrongAge = p.age === 9 ? 6 : p.age! + 1;
    const bad = submit(M02, p, normalizeTokens(`I am ${numberWord(wrongAge)} years old`, 'Sky'), 'typed');
    expect(bad.verdict).toMatchObject({ kind: 'wrong', feedback: { en: 'Check your card.' } });
  });
  it('“I am eight” sem “years old” funciona em conversa, mas pede a frase inteira', () => {
    const p = play(start(), 'Q2');
    const r = submit(M02, p, normalizeTokens(`I am ${p.age}`, 'Sky'), 'typed');
    expect(r.verdict.kind).toBe('alsoValid');
    expect(r.advanced).toBe(false);
  });
  it('Q1 com modelo vira treino e a transferência vai para o Momo', () => {
    let p = play(start(), 'Q1');
    p = submit(M02, { ...p, helped: true }, normalizeTokens('How old are you', 'Sky'), 'typed').progress;
    expect(p.variant).toBe(1);
    expect(M02.steps[p.step].variants![p.variant].npc).toBe('momo');
  });
  it('recompensa uma vez e o portão abre para a M03 (Kai); o save guarda a M02', () => {
    let s = afterM01();
    s = withProgress(s, play(progressOf(ensureStarted(s, M02), 'M02')));
    const coins = s.petals;
    const a = finishMission(s, 'M02'); const b = finishMission(a.state, 'M02');
    expect(b.rewards).toEqual([]);
    expect(b.state.petals).toBe(coins + 5);
    const reloaded = parseSave(JSON.parse(JSON.stringify(b.state)))!;
    expect(progressOf(reloaded, 'M02')).toMatchObject({ done: true, rewarded: true });
    expect(activeMission(reloaded)?.def.id).toBe('M03');
    expect(gateLines(reloaded)[0]).toMatchObject({ text: 'The gate is open. Talk to Kai.', pt: 'O portão está aberto. Fale com o Kai.' });
  });

  it('dica do {age}: “I am eight old” pede “years old”, não “am” (Revisor)', () => {
    const p = play(start(), 'Q2');
    const r = submit(M02, p, normalizeTokens(`I am ${numberWord(p.age!)} old`, 'Sky'), 'typed');
    expect(r.verdict).toMatchObject({ kind: 'wrong', feedback: { en: 'Add ‘years old’.' } });
    const s2 = play(start(), 'S2');
    const r2 = submit(M02, s2, ['i', 'am', numberWord(s2.age!), 'old'], 'tiles');
    expect(r2.verdict.kind).toBe('wrong');
    expect((r2.verdict as { feedback?: { en: string } }).feedback?.en).not.toBe('Use ‘am’ after ‘I’.');
  });
  it('M02 concluída: a seta vai para o Kai (M03); M02 começada sem idade ganha o cartão', () => {
    let s = afterM01();
    s = withProgress(s, play(progressOf(ensureStarted(s, M02), 'M02')));
    s = finishMission(s, 'M02').state;
    expect(pilotTarget(s)).toEqual(NPCS.find(n => n.id === 'kai')!.pos);
    const t = withProgress(afterM01(), { ...progressOf(afterM01(), 'M02'), started: true, age: undefined });
    expect(progressOf(ensureStarted(t, M02), 'M02').age).toBe(ageCardFor(t, 'M02'));
  });
});
