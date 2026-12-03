// Campanha M03–M09 + camada de aventura (revisão pedagógica, 03/12/2026).
// Cada missão: textos EN+PT, fluxo Olhe → Repita → Agora diga → Pergunta e resposta, verificação antes da próxima,
// prova de saída sem ajuda; baús que só abrem entendendo a pista; ponte que só abre com a M09.
import { describe, expect, it } from 'vitest';
import { newGame, parseSave, walkable, type GameState } from '../state';
import { SPOTS } from '../data';
import { basketKey, checkAnswer, missingTranslations, missionPassed, newProgress, normalizeTokens, submit, tileToken } from './engine';
import { CAMPAIGN, activeMission, ensureStarted, finishMission, gateLines, pilotObjective, pilotRoute, pilotTarget, progressOf, withProgress } from './pilot';
import { CHESTS } from './chests';
import { chestsReady, keepsakes, REGIONS, regionImage, regionOpen } from './adventure';
import type { MissionDef, MissionProgress, StepDef } from './types';
import { REGION_IMAGE } from '../portraits';

const avatar = { hair: 'short' as const, hairColor: '#111827', eyes: '#1e293b', skin: '#f1c9a5', outfit: '#2563eb', accessory: 'none' as const, cls: 'explorer' as const };
const NEW = CAMPAIGN.filter(m => !['M01', 'M02'].includes(m.id));

/** Resposta certa de cada etapa (montagem: o 1º alvo). */
function rightAnswer(st: StepDef, age?: number): string | string[] {
  const a = st.activity;
  switch (a.kind) {
    case 'choose': case 'gap': return a.answer;
    case 'basket': return basketKey(a.answer);
    case 'build': return a.targets[0].map(t => tileToken(t, age));
    case 'name': return a.names[0];
  }
}

function play(def: MissionDef, p: MissionProgress, stopAt?: string): MissionProgress {
  let cur = p;
  for (let guard = 0; !cur.done && def.steps[cur.step] && def.steps[cur.step].id !== stopAt; guard++) {
    if (guard > 50) throw new Error(`${def.id}: travou na etapa ${def.steps[cur.step].id}`);
    const st = def.steps[cur.step];
    const ans = rightAnswer(st, cur.age);
    const r = submit(def, cur, ans, 'tiles');
    if (!r.advanced) {
      throw new Error(`play stuck at ${def.id}.${st.id}: answer=${JSON.stringify(ans)} verdict=${JSON.stringify(r.verdict)}`);
    }
    cur = r.progress;
  }
  return cur;
}

/** Save com M01…`upTo` concluídas e recompensadas. */
function through(upTo: string): GameState {
  let s = newGame('Ana', avatar, 'lumi');
  for (const def of CAMPAIGN) {
    s = ensureStarted(s, def);
    let p = progressOf(s, def.id);
    if (def.id === 'M01') p = { ...p, started: true };
    s = withProgress(s, play(def, p));
    s = finishMission(s, def.id).state;
    if (def.id === upTo) break;
  }
  return s;
}

describe('M03–M09 · conteúdo', () => {
  it.each(NEW.map(m => [m.id, m] as const))('%s: todo texto tem inglês e português', (_id, m) => {
    expect(missingTranslations(m)).toEqual([]);
  });
  it.each(NEW.map(m => [m.id, m] as const))('%s: Olhe → Repita → Agora diga → Pergunta e resposta, com prova sem ajuda', (_id, m) => {
    const ids = m.steps.map(s => s.id);
    expect(ids.slice(0, 2)).toEqual(['L1', 'L2']);
    expect(ids).toContain('R1'); expect(ids).toContain('S1'); expect(ids).toContain('Q1');
    expect(ids.indexOf('R1')).toBeLessThan(ids.indexOf('S1'));
    expect(ids.indexOf('S1')).toBeLessThan(ids.indexOf('Q1'));
    expect(m.required).toEqual(ids);
    expect(m.independent.length).toBeGreaterThanOrEqual(2);
    m.independent.forEach(id => expect(id.startsWith('Q')).toBe(true));
    // Repetição guiada: as etapas R mostram a frase (repeat: true).
    m.steps.filter(s => s.id.startsWith('R')).forEach(s => expect(s.activity.kind === 'build' && s.activity.repeat).toBe(true));
    // Produção: nenhuma etapa Q de montagem mostra a frase pronta.
    m.steps.filter(s => s.id.startsWith('Q') && s.activity.kind === 'build').forEach(s => expect(s.activity.kind === 'build' && s.activity.repeat).toBe(false));
  });
  it.each(NEW.map(m => [m.id, m] as const))('%s: a cena nunca traz a frase-alvo pronta', (_id, m) => {
    m.steps.forEach(st => {
      if (st.activity.kind !== 'build' || st.activity.repeat) return;
      const model = st.activity.model.en.toLowerCase().replace(/[.?!]/g, '');
      expect((st.picture?.caption?.en ?? '').toLowerCase()).not.toContain(model);
    });
  });
  it.each(NEW.map(m => [m.id, m] as const))('%s: respostas certas concluem; resposta errada não avança', (_id, m) => {
    const p0 = { ...progressOf(newGame('A', avatar, 'lumi'), m.id), started: true };
    const done = play(m, p0);
    expect(done.done).toBe(true);
    expect(missionPassed(m, done)).toBe(true);
    // Em cada prova (Q), uma resposta errada volta com retorno e não libera a etapa.
    for (const st of m.steps.filter(s => s.id.startsWith('Q'))) {
      const at = play(m, p0, st.id);
      const wrong = st.activity.kind === 'build' ? ['banana'] : st.activity.kind === 'basket' ? 'apple:9' : 'nope';
      const r = submit(m, at, wrong, 'tiles');
      expect(r.advanced).toBe(false);
      expect(r.progress.step).toBe(at.step);
    }
  });
});

describe('estruturas-alvo (contrações e erros típicos)', () => {
  const step = (id: string, sid: string) => CAMPAIGN.find(m => m.id === id)!.steps.find(s => s.id === sid)!.activity;
  it('M03: “She’s Mei” vale; “He is Mei” pede o cartão de nome', () => {
    expect(checkAnswer(step('M03', 'Q1'), normalizeTokens('She’s Mei.', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M03', 'Q1'), normalizeTokens('He is Mei', 'Sky'))).toMatchObject({ kind: 'wrong', feedback: { en: 'Look at the name card. Try again.' } });
  });
  it('M04: “I’m fishing” vale; “Taro is sleeping” pede “He”; faltando o verbo, “Say who and what…”', () => {
    expect(checkAnswer(step('M04', 'Q1'), normalizeTokens('I’m fishing', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M04', 'Q2'), normalizeTokens('Taro is sleeping', 'Sky')).kind).toBe('alsoValid');
    expect(checkAnswer(step('M04', 'Q2'), normalizeTokens('He is', 'Sky'))).toMatchObject({ feedback: { en: 'Say who and what they are doing.' } });
  });
  it('M05: “It’s a turtle” vale; “It is turtle” pede “It is a”', () => {
    expect(checkAnswer(step('M05', 'Q3'), normalizeTokens('It’s a turtle!', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M05', 'Q3'), normalizeTokens('It is turtle', 'Sky')).kind).toBe('wrong');
  });
  it('M06: a cesta confere quantidade; “a piece of bread” também vale', () => {
    const q1 = step('M06', 'Q1');
    expect(checkAnswer(q1, basketKey({ egg: 2, apple: 3 })).kind).toBe('correct');
    expect(checkAnswer(q1, basketKey({ apple: 2, egg: 2 }))).toMatchObject({ kind: 'wrong', feedback: { en: 'Count the apples and eggs again.' } });
    expect(checkAnswer(q1, basketKey({ apple: 3, egg: 2, berry: 1 })).kind).toBe('wrong');
    expect(checkAnswer(step('M06', 'Q2'), normalizeTokens('Can I have a piece of bread, please?', 'Sky')).kind).toBe('correct');
  });
  it('M06: corrigir a cesta depois de dois erros ainda conta como resposta independente', () => {
    const mission = CAMPAIGN.find(def => def.id === 'M06')!;
    const start = { ...newProgress('M06'), started: true };
    const basket = play(mission, start, 'Q1');
    const wrong = basketKey({ apple: 2, egg: 2 });
    const first = submit(mission, basket, wrong, 'text');
    const second = submit(mission, first.progress, wrong, 'text');
    expect(second.showModel).toBeFalsy();
    const corrected = submit(mission, second.progress, basketKey({ apple: 3, egg: 2 }), 'text');
    expect(corrected.advanced).toBe(true);
    expect(missionPassed(mission, play(mission, corrected.progress))).toBe(true);
  });
  it('M07: “It is yellow” e “This flower’s yellow” valem; a flor inteira não é a pétala', () => {
    expect(checkAnswer(step('M07', 'Q3'), normalizeTokens('It is yellow.', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M07', 'Q1'), 'red-flower')).toMatchObject({ kind: 'wrong' });
  });
  it('M08: “What’s he doing?” vale; “She is reading” só para a Ume', () => {
    expect(checkAnswer(step('M08', 'Q1'), normalizeTokens('What’s he doing?', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M08', 'Q3'), normalizeTokens('She’s reading', 'Sky')).kind).toBe('correct');
    expect(checkAnswer(step('M08', 'Q3'), normalizeTokens('She reading', 'Sky'))).toMatchObject({ feedback: { en: 'Use ‘is’ before the action.' } });
  });
  it('M09: a ponte só abre com a pedra certa ouvida', () => {
    expect(checkAnswer(step('M09', 'Q1'), 'left')).toMatchObject({ kind: 'wrong' });
    expect(checkAnswer(step('M09', 'Q1'), 'right').kind).toBe('correct');
    expect(checkAnswer(step('M09', 'Q2'), normalizeTokens('Lumi, can you help me?', 'Sky')).kind).toBe('correct');
  });
});

describe('campanha e aventura', () => {
  it('cada missão só abre depois da anterior; a seta e o diário seguem a ordem', () => {
    for (let i = 2; i < CAMPAIGN.length; i++) {
      const s = through(CAMPAIGN[i - 1].id);
      expect(activeMission(s)?.def.id).toBe(CAMPAIGN[i].id);
      expect(pilotObjective(s)).not.toBeNull();
    }
    expect(activeMission(through('M09'))).toBeNull();
  });
  it('regiões abrem por progresso: rio fechado antes da M03, aberto depois', () => {
    const river = REGIONS.find(r => r.id === 'river')!;
    expect(regionOpen(through('M02'), river)).toBe(false);
    expect(regionOpen(through('M03'), river)).toBe(true);
  });
  it('M09 acontece na ponte: seta na ponte, morador só indica o caminho; concluir acorda a ponte uma vez', () => {
    const s = through('M08');
    expect(activeMission(s)?.def.id).toBe('M09');
    expect(pilotTarget(s)).toEqual(SPOTS.crystalBridge);
    expect(pilotRoute(s, 'rowan')).toMatchObject({ kind: 'lines' });
    expect(walkable(s, 29, 4)).toBe(false);
    const after = through('M09');
    expect(walkable(after, 29, 4)).toBe(true);
    expect(regionImage(after, REGIONS.find(r => r.id === 'bridgeClosed')!)).toBe(REGION_IMAGE.bridgeOpen);
    expect(finishMission(after, 'M09').rewards).toEqual([]);
    expect(gateLines(after)[0].text).toBe('Cross the bridge and find the crystal.');
  });
  it('cada missão principal rende 5 moedas uma vez; o save guarda tudo', () => {
    const s = through('M09');
    expect(s.petals).toBe(newGame('Ana', avatar, 'lumi').petals + 5 * CAMPAIGN.length);
    const reloaded = parseSave(JSON.parse(JSON.stringify(s)))!;
    CAMPAIGN.forEach(m => expect(progressOf(reloaded, m.id)).toMatchObject({ done: true, rewarded: true }));
    expect(keepsakes(reloaded).map(k => k.id)).toEqual(['rod', 'basket', 'lantern', 'glasses', 'key']);
  });
  it('baús: aparecem depois da missão certa, só abrem com a pista entendida e rendem 2 moedas uma vez', () => {
    expect(chestsReady(through('M01')).map(c => c.id)).toEqual([]);
    expect(chestsReady(through('M02')).map(c => c.id)).toEqual(['C01']);
    let s = through('M05');
    expect(chestsReady(s).map(c => c.id)).toEqual(['C01', 'C02']);
    const c1 = CHESTS[0];
    s = ensureStarted(s, c1);
    const wrong = submit(c1, progressOf(s, 'C01'), 'tree', 'audio');
    expect(wrong.advanced).toBe(false);
    expect(wrong.verdict.kind).toBe('wrong');
    expect(c1.steps[0].wrong.en).toBe('Look under the bridge.');
    s = withProgress(s, submit(c1, progressOf(s, 'C01'), 'bridge', 'audio').progress);
    const coins = s.petals;
    const a = finishMission(s, 'C01'); const b = finishMission(a.state, 'C01');
    expect(b.state.petals).toBe(coins + 2);
    expect(chestsReady(b.state).map(c => c.id)).toEqual(['C02']);
    expect(keepsakes(b.state).some(k => k.id === 'blue-scarf')).toBe(true);
    expect(activeMission(b.state)?.def.id).toBe('M06');
    const c2 = CHESTS[1];
    const bothOpened = withProgress(b.state, play(c2, progressOf(ensureStarted(b.state, c2), c2.id)));
    const bothRewarded = finishMission(bothOpened, c2.id).state;
    const reloaded = parseSave(JSON.parse(JSON.stringify(bothRewarded)))!;
    expect(chestsReady(reloaded)).toEqual([]);
    expect(keepsakes(reloaded)).toEqual(keepsakes(bothRewarded));
    for (const chest of CHESTS) {
      expect(progressOf(reloaded, chest.id)).toMatchObject({ done: true, rewarded: true });
      expect(finishMission(reloaded, chest.id).state.petals).toBe(coins + 4);
    }
  });
});
