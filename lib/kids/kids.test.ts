import { describe, expect, it } from 'vitest';
import { allChallenges, isAcceptedAnswer, LEVELS, type KidsLevel } from './content';
import { emptyRecord, recordObservation, skillState, supportFrom, type Observation } from './mastery';
import { buildLesson, quickChallenge } from './lesson';
import { sanitizeName } from './speech';

const LEVEL_LIST: KidsLevel[] = [1, 2, 3, 4, 5];

describe('banco de desafios', () => {
  const all = allChallenges();

  it('tem pelo menos 300 desafios e todos os níveis', () => {
    expect(all.length).toBeGreaterThanOrEqual(300);
    LEVEL_LIST.forEach(l => expect(all.filter(c => c.level === l).length).toBeGreaterThan(30));
  });

  it('ids únicos e campos obrigatórios preenchidos', () => {
    expect(new Set(all.map(c => c.id)).size).toBe(all.length);
    all.forEach(c => {
      expect(c.objective, c.id).toBeTruthy();
      expect(c.hint, c.id).toBeTruthy();
      expect(c.explanation, c.id).toBeTruthy();
      expect(c.seconds, c.id).toBeGreaterThan(0);
    });
  });

  it('lacuna: resposta entre as opções, sem opção repetida, uma lacuna só', () => {
    all.filter(c => c.kind === 'gap').forEach(c => {
      expect(c.options, c.id).toContain(c.answer);
      expect(new Set(c.options).size, c.id).toBe(c.options.length);
      expect(c.prompt.split('___').length - 1, c.id).toBe(1);
      expect(c.wrong, c.id).not.toBe(c.answer);
    });
  });

  it('figura: resposta entre as opções', () => {
    all.filter(c => c.kind === 'picture').forEach(c => expect(c.options, c.id).toContain(c.answer));
  });

  it('história: uma resposta e uma lista de opções por lacuna', () => {
    all.filter(c => c.kind === 'story').forEach(c => {
      const blanks = c.prompt.split('___').length - 1;
      expect(c.answers?.length, c.id).toBe(blanks);
      c.answers!.forEach((a, i) => expect(c.storyOptions![i], c.id).toContain(a));
    });
  });

  it('montar frase: as palavras formam a frase', () => {
    all.filter(c => c.kind === 'build').forEach(c => {
      expect(c.words!.join(' ').replace(/[.?!]$/, ''), c.id).toBe(c.answer.replace(/[.?!]$/, ''));
      expect([...c.options].sort(), c.id).toEqual([...c.words!].sort());
    });
  });

  it('o nível 1 traz o exemplo do I ___ happy (am/is)', () => {
    const c = all.find(x => x.id === 'l1-be-i-happy')!;
    expect(c.options.sort()).toEqual(['am', 'is']);
    expect(c.answer).toBe('am');
  });

  it('aceita caixa e pontuação diferentes', () => {
    expect(isAcceptedAnswer({ answer: "doesn't", accepted: [] }, "Doesn’t.")).toBe(true);
    expect(isAcceptedAnswer({ answer: 'three', accepted: ['3'] }, ' 3 ')).toBe(true);
    expect(isAcceptedAnswer({ answer: 'plays', accepted: [] }, 'play')).toBe(false);
  });
});

describe('domínio por habilidade', () => {
  const obs = (correct: boolean, mechanic: string, lessonId: string, support: Observation['support'] = 'independent', at = 1000): Observation => ({ correct, mechanic, lessonId, support, at });

  it('uma resposta certa não é domínio', () => {
    const r = recordObservation(emptyRecord('third_person'), obs(true, 'bridge', 'a'));
    expect(skillState(r, 2000)).toBe('learning');
  });

  it('domínio exige 3 mecânicas e 2 aulas', () => {
    let r = emptyRecord('third_person');
    ['bridge', 'bridge', 'bridge', 'bridge', 'bridge', 'bridge'].forEach(m => { r = recordObservation(r, obs(true, m, 'a')); });
    expect(skillState(r, 2000)).not.toBe('mastered');
    let r2 = emptyRecord('third_person');
    ['bridge', 'memory', 'runner', 'build', 'bridge', 'memory'].forEach((m, i) => { r2 = recordObservation(r2, obs(true, m, i < 3 ? 'a' : 'b')); });
    expect(skillState(r2, 2000)).toBe('mastered');
  });

  it('acerto com ajuda do professor não vira domínio', () => {
    let r = emptyRecord('verb_to_be');
    ['bridge', 'memory', 'runner', 'build', 'bridge', 'memory'].forEach((m, i) => { r = recordObservation(r, obs(true, m, i < 3 ? 'a' : 'b', 'teacher')); });
    expect(skillState(r, 2000)).not.toBe('mastered');
  });

  it('domínio antigo vira revisão depois de 14 dias', () => {
    let r = emptyRecord('verb_to_be');
    ['bridge', 'memory', 'runner', 'build', 'bridge', 'memory'].forEach((m, i) => { r = recordObservation(r, obs(true, m, i < 3 ? 'a' : 'b')); });
    expect(skillState(r, 1000 + 15 * 86400000)).toBe('review');
  });

  it('apoio mais forte vence', () => {
    expect(supportFrom(1, false, false)).toBe('independent');
    expect(supportFrom(3, false, false)).toBe('retries');
    expect(supportFrom(2, true, false)).toBe('hint');
    expect(supportFrom(1, true, true)).toBe('teacher');
  });
});

describe('aula de 30 minutos', () => {
  LEVEL_LIST.forEach(level => {
    it(`nível ${level}: 30 min, começa e termina com o nome, conteúdo do nível`, () => {
      const plan = buildLesson({ level, records: {}, seed: `t${level}` });
      expect(plan.totalMinutes).toBe(30);
      expect(plan.steps[0].mechanic).toBe('welcome');
      expect(plan.steps[plan.steps.length - 1].mechanic).toBe('farewell');
      const speaking = plan.steps.filter(s => ['speak', 'mission', 'wheel'].includes(s.mechanic));
      expect(speaking.length).toBeGreaterThanOrEqual(3);
      const mechanics = plan.steps.map(s => s.mechanic);
      for (let i = 1; i < mechanics.length; i++) expect(mechanics[i]).not.toBe(mechanics[i - 1]);
      const gameplay = plan.steps.flatMap(s => s.challenges).filter(c => c.kind === 'gap' || c.kind === 'build');
      gameplay.forEach(c => expect(c.level).toBeGreaterThanOrEqual(Math.max(1, level - 1)));
      expect(plan.steps.find(s => s.id === 'bridge')!.challenges.every(c => c.level === level)).toBe(true);
    });
  });

  it('a mesma estrutura volta em mecânicas diferentes', () => {
    const plan = buildLesson({ level: 3, records: {}, seed: 'spaced', objectives: ['third_person'] });
    const mechanicsByStructure = new Map<string, Set<string>>();
    plan.steps.forEach(s => s.challenges.forEach(c => {
      if (!c.structureId || !plan.focusStructures.includes(c.structureId)) return;
      mechanicsByStructure.set(c.structureId, (mechanicsByStructure.get(c.structureId) ?? new Set()).add(s.mechanic));
    }));
    expect(Math.max(...[...mechanicsByStructure.values()].map(v => v.size))).toBeGreaterThanOrEqual(3);
  });

  it('níveis recebem conteúdo diferente', () => {
    const l1 = buildLesson({ level: 1, records: {}, seed: 'x' }).steps.find(s => s.id === 'bridge')!.challenges.map(c => c.id);
    const l4 = buildLesson({ level: 4, records: {}, seed: 'x' }).steps.find(s => s.id === 'bridge')!.challenges.map(c => c.id);
    expect(l1.some(id => l4.includes(id))).toBe(false);
    expect(LEVELS[4].name).toBe('Crystal Master');
  });

  it('desafio-relâmpago sempre tem conteúdo', () => {
    LEVEL_LIST.forEach(l => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].forEach(s => {
      expect(quickChallenge(l, s).challenges.length).toBeGreaterThan(0);
    }));
  });
});

describe('nome do aluno', () => {
  it('limpa e capitaliza', () => {
    expect(sanitizeName('  daniel  ')).toBe('Daniel');
    expect(sanitizeName('<script>davi</script>')).toBe('Scriptdaviscript'.slice(0, 20));
    expect(sanitizeName('maria clara')).toBe('Maria Clara');
    expect(sanitizeName('João')).toBe('João');
    expect(sanitizeName('a'.repeat(40)).length).toBe(20);
  });
});
