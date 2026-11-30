import { describe, expect, it } from 'vitest';
import { allChallenges, type KidsLevel } from './content';
import { buildLesson } from './lesson';
import {
  STAGE_LEVELS, TOPICS, adaptiveOptions, difficultyFrom, explainWrong, memoryPreviewSeconds, stageOfLevel,
  topicChallenges, wiseAnswerFor, wiseQuestions,
} from './topics';

describe('etapas do livro', () => {
  it('A1 = níveis 1–3 e A2 = 4–5', () => {
    expect(STAGE_LEVELS.A1).toEqual([1, 2, 3]);
    expect(STAGE_LEVELS.A2).toEqual([4, 5]);
    ([1, 2, 3] as KidsLevel[]).forEach(l => expect(stageOfLevel(l)).toBe('A1'));
    ([4, 5] as KidsLevel[]).forEach(l => expect(stageOfLevel(l)).toBe('A2'));
  });
});

describe('desafios por tema', () => {
  const items = topicChallenges();
  it('cobre o exemplo do Levi (A1): emoções, dias, cômodos e rotina', () => {
    for (const t of ['feelings', 'days', 'house', 'routine'] as const) {
      expect(items.filter(c => c.topic === t && c.level <= 3).length).toBeGreaterThanOrEqual(6);
    }
  });
  it('cada lacuna tem uma só resposta certa entre as opções, sem repetição', () => {
    for (const c of items.filter(i => i.kind === 'gap')) {
      expect(c.options.filter(o => o === c.answer)).toHaveLength(1);
      expect(new Set(c.options).size).toBe(c.options.length);
      expect(c.options.length).toBeGreaterThanOrEqual(3);
      expect(c.prompt).toContain('___');
    }
  });
  it('figura certa está nas opções e as figuras não se repetem', () => {
    for (const c of items.filter(i => i.kind === 'picture')) {
      expect(c.options).toContain(c.answer);
      expect(new Set(c.options).size).toBe(c.options.length);
    }
  });
  it('ids únicos no banco inteiro e todo tema tem etapa', () => {
    const all = allChallenges();
    expect(new Set(all.map(c => c.id)).size).toBe(all.length);
    TOPICS.forEach(t => expect(t.stages.length).toBeGreaterThan(0));
  });
});

describe('aula por tema', () => {
  it('aula A1 com emoções + casa + rotina + dias usa os temas nas lacunas e figuras', () => {
    const topics = ['feelings', 'house', 'routine', 'days'] as const;
    const plan = buildLesson({ level: 1, records: {}, seed: 'levi', topics: [...topics] });
    expect(plan.topics).toEqual([...topics]);
    const bridge = plan.steps.find(s => s.id === 'bridge')!;
    expect(bridge.challenges.every(c => c.topic && (topics as readonly string[]).includes(c.topic))).toBe(true);
    const visual = plan.steps.find(s => s.id === 'visual')!;
    expect(visual.challenges.every(c => c.topic && (topics as readonly string[]).includes(c.topic))).toBe(true);
    // etapa 1 do A1: nada acima da etapa 2 (nem de A2)
    plan.steps.flatMap(s => s.challenges).forEach(c => expect(c.level).toBeLessThanOrEqual(2));
  });
  it('sem tema a aula é a de antes (nível inteiro)', () => {
    const plan = buildLesson({ level: 2, records: {}, seed: 'x' });
    expect(plan.topics).toEqual([]);
    expect(plan.steps.length).toBeGreaterThan(5);
  });
});

describe('sem resposta óbvia e dificuldade adaptativa', () => {
  it('am/is vira am/is/are e continua com uma só certa', () => {
    const opts = adaptiveOptions({ id: 'x', answer: 'is', accepted: [], options: ['am', 'is'] }, 0);
    expect(opts.sort()).toEqual(['am', 'are', 'is']);
  });
  it('dificuldade 2 põe a 4ª opção da mesma família', () => {
    const opts = adaptiveOptions({ id: 'y', answer: 'His', accepted: [], options: ['His', 'Her', 'My'] }, 2);
    expect(opts).toHaveLength(4);
    expect(opts.filter(o => o === 'His')).toHaveLength(1);
  });
  it('nunca acrescenta resposta aceita', () => {
    const opts = adaptiveOptions({ id: 'z', answer: 'is', accepted: ['are'], options: ['is', 'am'] }, 2);
    expect(opts).not.toContain('are');
  });
  it('no banco inteiro, a opção adaptada nunca cria uma 2ª resposta certa', () => {
    for (const c of allChallenges().filter(i => i.kind === 'gap')) {
      const opts = adaptiveOptions(c, 2);
      expect(opts.filter(o => o === c.answer)).toHaveLength(1);
      expect(new Set(opts).size).toBe(opts.length);
    }
  });
  it('sobe com acertos seguidos e desce com erros', () => {
    const ok = { firstTry: true }, no = { firstTry: false };
    expect(difficultyFrom([ok, ok])).toBe(0);
    expect(difficultyFrom([ok, ok, ok])).toBe(1);
    expect(difficultyFrom([ok, ok, ok, ok, ok])).toBe(2);
    expect(difficultyFrom([ok, ok, ok, ok, ok, no])).toBe(0);
    expect(difficultyFrom([no, no, no, ok, ok, ok])).toBe(0);
  });
  it('pré-visualização da memória entre 3 e 8 s, menor para quem vai bem', () => {
    expect(memoryPreviewSeconds(4, 0)).toBeGreaterThan(memoryPreviewSeconds(4, 2));
    for (const d of [0, 1, 2]) for (const n of [2, 4, 6]) {
      const s = memoryPreviewSeconds(n, d);
      expect(s).toBeGreaterThanOrEqual(3);
      expect(s).toBeLessThanOrEqual(8);
    }
  });
});

describe('feedback que explica o erro', () => {
  const base = { hint: 'h', explanationPt: 'p', skill: 'verb_to_be' as const };
  it('verbo to be com o sujeito', () => {
    expect(explainWrong({ ...base, prompt: 'He ___ tall.', answer: 'is' }, 'am').en).toContain('He is');
  });
  it('terceira pessoa sem "s"', () => {
    expect(explainWrong({ ...base, prompt: 'She ___ football.', answer: 'plays' }, 'play').en).toContain('gets an "s"');
  });
  it('"s" com I/we/they', () => {
    expect(explainWrong({ ...base, prompt: 'I ___ football every day.', answer: 'play' }, 'plays').en).toContain('no "s"');
  });
  it('-ing sem am/is/are', () => {
    expect(explainWrong({ ...base, prompt: 'I ___ milk every day.', answer: 'drink' }, 'drinking').en).toContain('am / is / are');
  });
  it('possessivo explica de quem é', () => {
    expect(explainWrong({ ...base, prompt: 'She has a dog. ___ dog is blue.', answer: 'Her' }, 'His').en).toContain('a girl');
  });
  it('sem regra conhecida, mostra a frase errada e a dica', () => {
    const r = explainWrong({ ...base, prompt: 'I sleep in the ___.', answer: 'bedroom', hint: 'Where do you do this at home?' }, 'kitchen');
    expect(r.en).toContain('I sleep in the kitchen.');
    expect(r.en).toContain('Where do you do this at home?');
  });
});

describe('Roda das Perguntas sozinho', () => {
  it('três perguntas, do tema primeiro', () => {
    const qs = wiseQuestions('A1', 'house', 'seed');
    expect(qs).toHaveLength(3);
    expect(qs[0].topic).toBe('house');
    qs.forEach(q => expect(q.a.length).toBeGreaterThan(5));
  });
  it('A1 não recebe pergunta de A2', () => {
    wiseQuestions('A1', null, 's', 20).forEach(q => expect(q.stage).toBe('A1'));
  });
  it('pergunta digitada acha a resposta parecida; sem nada, devolve a pergunta', () => {
    expect(wiseAnswerFor('what is your favourite color')).toContain('blue');
    expect(wiseAnswerFor('where do you sleep?')).toContain('bedroom');
    expect(wiseAnswerFor('xyz')).toContain('what about you');
  });
});
