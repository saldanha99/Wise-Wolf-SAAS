// Testes de aceite do piloto M01 (doc 04 da direção pedagógica, 02/12/2026) + regras do executor.
import { describe, expect, it } from 'vitest';
import { newGame, parseSave, type GameState } from '../state';
import { checkAnswer, currentNpc, missingTranslations, normalizeTokens, requestModel, submit, tileToken } from './engine';
import { M01 } from './m01';
import { finishPilot, gateLines, pilotObjective, pilotOf, pilotRoute, withPilot } from './pilot';
import type { MissionProgress } from './types';

const avatar = { hair: 'short' as const, hairColor: '#111827', eyes: '#1e293b', skin: '#f1c9a5', outfit: '#2563eb', accessory: 'none' as const, cls: 'explorer' as const };
const toks = (sentence: string, name = 'Sky') => normalizeTokens(sentence, name);
const tiles = (...t: string[]) => t.map(tileToken);

/** Joga do P0 até antes da etapa `stopAt` (ou até o fim), sem ajuda. */
function playUntil(p: MissionProgress, stopAt?: string): MissionProgress {
  const answers: Record<string, () => string | string[]> = {
    P0: () => 'Sky', L1: () => 'rowan', L2: () => 'explorer',
    R1: () => tiles('My', 'name', 'is', '{name}'), R2: () => tiles('I', 'am', 'a', 'new', 'explorer'),
    S1: () => 'is', S2: () => 'am',
    Q1: () => toks('My name is Sky.'), Q2: () => toks('I am a new explorer'),
  };
  let cur = p;
  while (!cur.done && M01.steps[cur.step] && M01.steps[cur.step].id !== stopAt) {
    const id = M01.steps[cur.step].id;
    cur = submit(M01, cur, answers[id](), id.startsWith('Q') ? 'typed' : 'tiles').progress;
  }
  return cur;
}

const fresh = () => newGame('Ana', avatar, 'lumi');

describe('M01 — conteúdo', () => {
  it('toda instrução, fala, opção e retorno tem inglês e português', () => {
    expect(missingTranslations(M01)).toEqual([]);
  });
  it('fluxo P0 → L1 → L2 → R1 → R2 → S1 → S2 → Q1 → Q2', () => {
    expect(M01.steps.map(s => s.id)).toEqual(['P0', 'L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2']);
  });
});

describe('M01 — destino do diário', () => {
  it('S2 diz “Go back to Rowan.” e a atividade pede “Finish the sentence.”', () => {
    const p = playUntil(pilotOf(fresh()), 'S2');
    expect(pilotObjective(withPilot(fresh(), p))).toEqual({ en: 'Go back to Rowan.', pt: 'Volte ao Rowan.' });
    expect(M01.steps[p.step].instruction).toEqual({ en: 'Finish the sentence.', pt: 'Complete a frase.' });
  });
});

describe('M01 — normalização da resposta digitada', () => {
  it('aceita caixa, espaços, pontuação, cumprimento inicial e apóstrofo tipográfico', () => {
    expect(toks('  hello,   MY name is sky!! ')).toEqual(['my', 'name', 'is', '{name}']);
    expect(toks('I’m a new explorer!')).toEqual(['i', 'am', 'a', 'new', 'explorer']);
    expect(toks("Hi! I'm a new explorer.")).toEqual(['i', 'am', 'a', 'new', 'explorer']);
  });
  it('chaves e apelido colado não passam (Revisor 02/12)', () => {
    expect(checkAnswer(M01.steps[7].activity, toks('My name is {name}'))).toMatchObject({ kind: 'wrong' });
    expect(checkAnswer(M01.steps[7].activity, toks('My name issky'))).toMatchObject({ kind: 'wrong' });
    expect(checkAnswer(M01.steps[7].activity, toks('My name is Skyler'))).toMatchObject({ kind: 'wrong' });
    expect(checkAnswer(M01.steps[7].activity, toks('my name is SKY'))).toMatchObject({ kind: 'correct' });
  });
  it('nome diferente do cartão não vale como o apelido', () => {
    expect(checkAnswer(M01.steps[7].activity, toks('My name is Pedro'))).toMatchObject({ kind: 'wrong' });
  });
});

describe('M01 — testes de aceite (doc 04)', () => {
  it('1. falar com Momo antes de L1 ou clicar em Next não marca prova nem recompensa', () => {
    const s = fresh();
    const r = pilotRoute(s, 'momo');
    expect(r?.kind).toBe('lines');
    expect(pilotOf(s).results).toEqual({});
    expect(pilotObjective(s)).toEqual({ en: 'Talk to Rowan.', pt: 'Fale com o Rowan.' });
    expect(finishPilot(s).rewards).toEqual([]);
  });

  it('2. ouvir Rowan e tocar Momo: retorno e nova tentativa, sem avançar', () => {
    let p = playUntil(pilotOf(fresh()), 'L1');
    const r = submit(M01, p, 'momo', 'audio');
    expect(r.verdict.kind).toBe('wrong');
    expect(r.advanced).toBe(false);
    expect(M01.steps[r.progress.step].id).toBe('L1');
    p = submit(M01, r.progress, 'rowan', 'audio').progress;
    expect(M01.steps[p.step].id).toBe('L2');
  });

  it('3. áudio de saída falha: a leitura permite avançar e registra compreensão por texto', () => {
    const p = playUntil(pilotOf(fresh()), 'L1');
    const r = submit(M01, p, 'rowan', 'text');
    expect(r.advanced).toBe(true);
    expect(r.progress.results.L1).toMatchObject({ ok: true, mode: 'text' });
  });

  it('4. sem microfone: montagem na mesma etapa, sem fala verificada', () => {
    const p = playUntil(pilotOf(fresh()), 'R1');
    const r = submit(M01, p, tiles('My', 'name', 'is', '{name}'), 'tiles');
    expect(r.progress.results.R1).toMatchObject({ ok: true, mode: 'tiles' });
    expect(Object.values(r.progress.results).some(x => (x.mode as string) === 'speech')).toBe(false);
  });

  it('5. montar “I is a new explorer” duas vezes: corrige “am”, mostra o modelo e exige transferência', () => {
    let p = playUntil(pilotOf(fresh()), 'Q2');
    let r = submit(M01, p, tiles('I', 'is', 'a', 'new', 'explorer'), 'tiles');
    expect(r.verdict).toMatchObject({ kind: 'wrong', feedback: { en: 'Say ‘I am’ before ‘a new explorer’.' } });
    r = submit(M01, r.progress, tiles('I', 'is', 'a', 'new', 'explorer'), 'tiles');
    expect(r.showModel).toBe(true);
    r = submit(M01, r.progress, tiles('I', 'am', 'a', 'new', 'explorer'), 'tiles');
    expect(r.transfer).toBe(true);
    expect(r.progress.done).toBe(false);
    expect(currentNpc(M01, r.progress)).toBe('rowan'); // variante: Rowan no portão
    p = submit(M01, r.progress, tiles('I', 'am', 'a', 'new', 'explorer'), 'tiles').progress;
    expect(p.done).toBe(true);
    expect(p.results.Q2).toMatchObject({ ok: true, helped: false, usedHelp: true });
  });

  it('5b. "Show me" também vira treino e pede a transferência', () => {
    const p = requestModel(M01, playUntil(pilotOf(fresh()), 'Q1'));
    const r = submit(M01, p, toks('My name is Sky'), 'typed');
    expect(r.transfer).toBe(true);
    expect(currentNpc(M01, r.progress)).toBe('hana'); // Q1 alternativo: Hana no balcão
  });

  it('6. digitar “I’m a new explorer!” em Q2 conclui quando o resto passou', () => {
    const p = playUntil(pilotOf(fresh()), 'Q2');
    const r = submit(M01, p, toks('I’m a new explorer!'), 'typed');
    expect(r.completed).toBe(true);
  });

  it('6b. “I am Sky” em Q1 funciona em conversa, mas pede o alvo', () => {
    const p = playUntil(pilotOf(fresh()), 'Q1');
    const r = submit(M01, p, toks('I am Sky'), 'typed');
    expect(r.verdict).toMatchObject({ kind: 'alsoValid', feedback: { en: 'That works, too. Try the other way.' } });
    expect(r.advanced).toBe(false);
  });

  it('7. recarregar no meio da transferência retoma a etapa e a variante', () => {
    let p = playUntil(pilotOf(fresh()), 'Q1');
    p = submit(M01, requestModel(M01, p), toks('My name is Sky'), 'typed').progress;
    const saved = withPilot(fresh(), p);
    const reloaded = parseSave(JSON.parse(JSON.stringify(saved)))!;
    expect(pilotOf(reloaded)).toMatchObject({ step: p.step, variant: 1, name: 'Sky' });
  });

  it('8. clique duplo no envio certo ou reabrir o Kai: um carimbo, um mapa e cinco moedas uma vez', () => {
    let s = fresh();
    const before = s.petals;
    s = withPilot(s, playUntil(pilotOf(s)));
    const first = finishPilot(s);
    const second = finishPilot(first.state);
    expect(second.rewards).toEqual([]);
    expect(first.state.inventory.map).toBe(1);
    expect(first.state.inventory['explorer pass']).toBeUndefined(); // passe vem de missions.M01 (jogo antigo não quebra)
    expect(pilotOf(first.state)).toMatchObject({ done: true, rewarded: true });
    expect(second.state.petals).toBe(before + 5);
    expect(pilotRoute(second.state, 'kai')).toEqual({ kind: 'activity' }); // Kai agora abre a M02 (campanha)
  });

  it('9. save legado: progresso antigo preservado, piloto como revisão sem repetir mapa e moedas', () => {
    const legacy = { ...fresh(), done: ['m1', 'm2'], inventory: { map: 1 }, petals: 30 } as GameState;
    delete (legacy as Partial<GameState>).missions; delete (legacy as Partial<GameState>).rev;
    const s = parseSave(JSON.parse(JSON.stringify(legacy)))!;
    expect(s.done).toEqual(['m1', 'm2']);
    expect(pilotOf(s).review).toBe(true);
    expect(pilotRoute(s, 'momo')).toBeNull(); // missões antigas continuam
    expect(pilotRoute(s, 'rowan')).toEqual({ kind: 'offer-review' });
    const done = finishPilot(withPilot(s, playUntil({ ...pilotOf(s), started: true })));
    expect(done.state.inventory.map).toBe(1);
    expect(done.state.petals).toBe(30);
  });

  it('10. finalizar antes da M02: M01 persiste e o portão manda falar com o Kai', () => {
    const s = finishPilot(withPilot(fresh(), playUntil(pilotOf(fresh())))).state;
    const reloaded = parseSave(JSON.parse(JSON.stringify(s)))!;
    expect(pilotOf(reloaded)).toMatchObject({ done: true, rewarded: true });
    expect(gateLines(reloaded)[0]).toMatchObject({ text: 'The gate is closed. Talk to Kai.', pt: 'O portão está fechado. Fale com o Kai.' });
    expect(reloaded.done).toContain('m1');
  });

  it('conclusão exige Q1 e Q2 sem ajuda (só treino com modelo não conclui)', () => {
    let p = playUntil(pilotOf(fresh()), 'Q2');
    p = submit(M01, requestModel(M01, p), tiles('I', 'am', 'a', 'new', 'explorer'), 'tiles').progress;
    expect(p.done).toBe(false);
  });
});
