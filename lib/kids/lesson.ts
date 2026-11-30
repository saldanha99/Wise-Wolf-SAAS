// Gerador da aula de 30 minutos do iZolve Kids.
//
// A aula alterna mecânicas (visual, memória, ação, escuta, montagem, fala) e
// revisita as MESMAS estruturas-foco com mecânicas diferentes ao longo da aula
// (memória → completar → portões da corrida → montar frase → responder em voz alta).
// Toda etapa de jogo termina num "momento do professor": a cada 2–3 minutos
// há interação de verdade com quem está do outro lado do Meet.

import { allChallenges, seededShuffle, type KidsChallenge, type KidsLevel, type SkillId } from './content';
import { skillsNeedingWork, type SkillRecord } from './mastery';
import { STAGE_LEVELS, stageOfLevel, type TopicId } from './topics';

export type Mechanic =
  | 'welcome' | 'picture' | 'listen' | 'bridge' | 'repair' | 'potion' | 'train' | 'spell'
  | 'dialogue' | 'story' | 'letters' | 'memory' | 'runner' | 'build' | 'speak' | 'mission'
  | 'wheel' | 'farewell';

export type RegionId = 'forest' | 'islands' | 'temple' | 'valley' | 'castle';

export interface LessonStep {
  id: string;
  mechanic: Mechanic;
  title: string;
  /** Fala do WISE ao abrir a etapa. {name} vira o nome do aluno. */
  intro: string;
  introPt: string;
  minutes: number;
  region: RegionId;
  challenges: KidsChallenge[];
  /** Pergunta para o aluno responder ao professor ao fim da etapa. */
  teacherMoment?: string;
  /** Etapa em que a fala é o centro: sem aviso de inatividade. */
  speakingStep: boolean;
  useName: boolean;
}

export interface LessonPlan {
  id: string;
  level: KidsLevel;
  focusSkills: SkillId[];
  focusStructures: string[];
  /** Temas do livro escolhidos pela professora (vazio = o nível inteiro). */
  topics: TopicId[];
  steps: LessonStep[];
  totalMinutes: number;
}

export interface LessonOptions {
  level: KidsLevel;
  records: Partial<Record<SkillId, SkillRecord>>;
  objectives?: SkillId[];
  seed: string;
  /** Aula focada (um tema) ou revisão mista. */
  mode?: 'focused' | 'mixed';
  /** Temas do livro (emoções, casa, rotina…). Sem tema, a aula usa o nível inteiro. */
  topics?: TopicId[];
}

const GAP_VARIANTS: Mechanic[] = ['repair', 'potion', 'train', 'spell', 'dialogue'];

function pick<T>(items: T[], n: number, seed: string): T[] {
  return seededShuffle(items, seed).slice(0, n);
}

function uniqueAnswers(items: KidsChallenge[], n: number): KidsChallenge[] {
  const seen = new Set<string>();
  const out: KidsChallenge[] = [];
  for (const c of items) {
    if (seen.has(c.answer)) continue;
    seen.add(c.answer);
    out.push(c);
    if (out.length === n) break;
  }
  return out;
}

export function buildLesson(opts: LessonOptions): LessonPlan {
  const { level, records, seed } = opts;
  const topics = opts.topics ?? [];
  const everything = allChallenges();
  // Com tema: os desafios do tema em toda a etapa do livro (A1 ou A2) vêm na frente;
  // o resto do nível completa quando o tema não tem itens suficientes para a mecânica.
  const stageLevels = STAGE_LEVELS[stageOfLevel(level)];
  // No máximo um nível acima do aluno (etapa 1 não recebe a 3ª pessoa da etapa 3).
  const onTopic = (c: KidsChallenge) => topics.length > 0 && !!c.topic && topics.includes(c.topic) && stageLevels.includes(c.level) && c.level <= level + 1;
  const topicItems = everything.filter(onTopic);
  const all = topics.length ? [...topicItems, ...everything.filter(c => !onTopic(c))] : everything;
  const atLevel = topics.length ? all.filter(c => onTopic(c) || c.level === level) : all.filter(c => c.level === level);
  const below = all.filter(c => c.level === Math.max(1, level - 1));
  const gaps = atLevel.filter(c => c.kind === 'gap' && !c.wiseLine);
  const favor = (pool: KidsChallenge[], n: number) => {
    if (!topics.length) return pool;
    const t = pool.filter(onTopic);
    return t.length >= n ? t : pool;
  };

  const needing = skillsNeedingWork(level, records);
  const focusSkills = (opts.objectives?.length ? opts.objectives : needing).filter(s => gaps.some(g => g.skill === s)).slice(0, opts.mode === 'mixed' ? 4 : 2);
  const focusGaps = gaps.filter(g => focusSkills.includes(g.skill));
  const structures = Array.from(new Set(seededShuffle(focusGaps, `${seed}-st`).map(g => g.structureId).filter((s): s is string => !!s))).slice(0, 3);
  const inFocus = (c: KidsChallenge) => !!c.structureId && structures.includes(c.structureId);
  const focusPool = focusGaps.filter(inFocus);
  const topicGaps = gaps.filter(onTopic);
  const focusShuffled = seededShuffle(topicGaps.length >= 4 ? topicGaps : focusPool.length >= 4 ? focusPool : gaps, `${seed}-f`);
  const used = new Set<string>();
  const take = (pool: KidsChallenge[], n: number, s: string, unique = false) => {
    const fresh = pool.filter(c => !used.has(c.id));
    const chosen = unique ? uniqueAnswers(seededShuffle(fresh, s), n) : pick(fresh.length >= n ? fresh : pool, n, s);
    chosen.forEach(c => used.add(c.id));
    return chosen;
  };

  const pictures = favor(atLevel.filter(c => c.kind === 'picture').concat(level > 1 ? all.filter(c => c.level === 1 && c.kind === 'picture') : []), 5);
  const letters = atLevel.filter(c => c.kind === 'letters').concat(all.filter(c => c.kind === 'letters' && c.level <= level));
  const builds = atLevel.filter(c => c.kind === 'build');
  const focusBuilds = builds.filter(inFocus);
  const speaks = favor(atLevel.filter(c => c.kind === 'speak'), 4);
  const missions = atLevel.filter(c => c.kind === 'teacher');
  const stories = all.filter(c => c.kind === 'story' && c.level <= level).sort((a, b) => b.level - a.level);
  const dialogues = all.filter(c => c.wiseLine && c.level <= level && c.level >= level - 1);
  const reviewPool = below.filter(c => c.kind === 'gap').length ? below.filter(c => c.kind === 'gap') : gaps;

  const rotation = seededShuffle(GAP_VARIANTS.filter(m => (m !== 'dialogue' || dialogues.length) && (m !== 'spell' || level >= 2)), `${seed}-rot`);
  const reviewMechanic: Mechanic = rotation[0] === 'spell' ? 'potion' : rotation[0];
  const mixedMechanic: Mechanic = stories.length ? 'story' : rotation[1];
  const extraMechanic: Mechanic = rotation.find(m => m !== reviewMechanic) ?? 'train';
  const gapsFor = (m: Mechanic, n: number, s: string) => m === 'dialogue' ? take(dialogues, n, s) : take(gaps, n, s);

  const steps: LessonStep[] = [
    { id: 'welcome', mechanic: 'welcome', title: 'Welcome', intro: 'Hello! Welcome to iZolve Kids!', introPt: 'Boas-vindas!', minutes: 1, region: 'castle', challenges: [], speakingStep: true, useName: true },
    { id: 'review', mechanic: reviewMechanic, title: 'Warm-up review', intro: 'Let’s remember! {name}, can you help me?', introPt: 'Vamos lembrar o que já praticamos.', minutes: 2, region: 'forest', challenges: reviewMechanic === 'dialogue' ? take(dialogues, 3, `${seed}-rv`) : take(reviewPool, 3, `${seed}-rv`), teacherMoment: 'Tell your teacher one word you remember!', speakingStep: false, useName: true },
    { id: 'visual', mechanic: 'picture', title: 'Crystal Forest', intro: 'Find the right picture!', introPt: 'Encontre a figura certa.', minutes: 2, region: 'forest', challenges: take(pictures, 5, `${seed}-pic`), teacherMoment: 'Point at the screen and say the word to your teacher.', speakingStep: false, useName: false },
    { id: 'mission-1', mechanic: 'mission', title: 'Teacher mission', intro: 'Your turn! Ask your teacher!', introPt: 'Missão com o professor.', minutes: 2, region: 'islands', challenges: take(missions, 1, `${seed}-m1`), speakingStep: true, useName: true },
    { id: 'bridge', mechanic: 'bridge', title: 'Crystal Bridge', intro: 'Find the missing word to build the bridge!', introPt: 'Complete as frases para construir a ponte.', minutes: 3, region: 'islands', challenges: take(focusShuffled, 4, `${seed}-br`), teacherMoment: 'Read one sentence aloud to your teacher.', speakingStep: false, useName: false },
    { id: 'letters', mechanic: 'letters', title: 'Missing Magic Letters', intro: 'Some letters are missing. Can you find them?', introPt: 'Descubra as letras que faltam.', minutes: 2, region: 'temple', challenges: take(letters, 3, `${seed}-let`), teacherMoment: 'Spell one word for your teacher: letter by letter!', speakingStep: false, useName: false },
    { id: 'memory', mechanic: 'memory', title: 'Memory Temple', intro: 'Match the sentence with the magic word!', introPt: 'Jogo da memória: frase com a palavra que falta.', minutes: 2, region: 'temple', challenges: take(focusShuffled, 4, `${seed}-mem`, true), teacherMoment: 'Say one complete sentence from the cards.', speakingStep: false, useName: false },
    { id: 'speak-1', mechanic: 'speak', title: 'Speaking stone', intro: '{name}, listen carefully and answer!', introPt: 'Responda em voz alta para o professor.', minutes: 2, region: 'temple', challenges: take(speaks, 1, `${seed}-s1`), speakingStep: true, useName: true },
    { id: 'runner', mechanic: 'runner', title: 'Dragon Valley Run', intro: 'Run! Choose the right gate!', introPt: 'Corra e escolha o portão com a palavra certa.', minutes: 3, region: 'valley', challenges: take(focusShuffled, 5, `${seed}-run`), teacherMoment: 'Tell your teacher: which gate was the hardest?', speakingStep: false, useName: false },
    { id: 'listen', mechanic: 'listen', title: 'Listening cave', intro: 'Listen carefully!', introPt: 'Ouça e escolha a figura.', minutes: 2, region: 'valley', challenges: take(pictures, 4, `${seed}-lis`), teacherMoment: 'Your teacher says a word. Find it in the room!', speakingStep: false, useName: true },
    { id: 'build', mechanic: 'build', title: 'Sentence Train Station', intro: 'Put the words in order!', introPt: 'Coloque as palavras na ordem.', minutes: 3, region: 'castle', challenges: take(focusBuilds.length >= 2 ? focusBuilds : builds, 3, `${seed}-bld`), teacherMoment: 'Make a new sentence with one of these words!', speakingStep: false, useName: false },
    { id: 'speak-2', mechanic: 'wheel', title: 'Wheel of Questions', intro: 'Spin the wheel! You and your teacher take turns.', introPt: 'Girem a roda e respondam, um de cada vez.', minutes: 2, region: 'castle', challenges: take(speaks, 4, `${seed}-wh`), speakingStep: true, useName: true },
    { id: 'mixed', mechanic: mixedMechanic, title: 'Final quest', intro: 'Final quest! Use all your magic!', introPt: 'Revisão final misturada.', minutes: 2, region: 'castle', challenges: mixedMechanic === 'story' ? stories.slice(0, 1) : gapsFor(mixedMechanic, 3, `${seed}-mx`), teacherMoment: 'Tell your teacher your favorite part of the lesson.', speakingStep: false, useName: false },
    { id: 'extra', mechanic: extraMechanic, title: 'Magic workshop', intro: 'One more spell! Ready?', introPt: 'Mais um desafio mágico.', minutes: 1, region: 'castle', challenges: gapsFor(extraMechanic, 2, `${seed}-ex`), speakingStep: false, useName: false },
    { id: 'farewell', mechanic: 'farewell', title: 'See you next time', intro: 'Excellent work today, {name}! You are a great Language Hero. See you next time!', introPt: 'Despedida.', minutes: 1, region: 'castle', challenges: [], speakingStep: true, useName: true },
  ];

  const filtered = steps.filter(s => s.mechanic === 'welcome' || s.mechanic === 'farewell' || s.challenges.length > 0);
  return {
    id: `lesson-${seed}`,
    level,
    focusSkills,
    focusStructures: structures,
    topics,
    steps: filtered,
    totalMinutes: filtered.reduce((t, s) => t + s.minutes, 0),
  };
}

export type QuickKind = 'wheel' | 'mystery' | 'find' | 'pop' | 'memory' | 'listen' | 'complete' | 'act';

/** Desafio-relâmpago (15–45 s) para recuperar a atenção. */
export function quickChallenge(level: KidsLevel, seed: string): LessonStep {
  const all = allChallenges();
  const kinds: QuickKind[] = ['wheel', 'mystery', 'find', 'pop', 'memory', 'listen', 'complete', 'act'];
  const kind = seededShuffle(kinds, seed)[0];
  const pics = all.filter(c => c.kind === 'picture' && c.level <= Math.max(1, level));
  const gaps = all.filter(c => c.kind === 'gap' && c.level === level && !c.wiseLine);
  const speaks = all.filter(c => c.kind === 'speak' && c.level === level);
  const map: Record<QuickKind, { mechanic: Mechanic; challenges: KidsChallenge[]; intro: string }> = {
    wheel: { mechanic: 'wheel', challenges: pick(speaks, 3, seed), intro: 'Quick wheel! Spin and answer!' },
    mystery: { mechanic: 'potion', challenges: pick(gaps, 1, seed), intro: 'Mystery box! Find the magic word!' },
    find: { mechanic: 'picture', challenges: pick(pics, 2, seed), intro: 'Find the picture! Quick!' },
    pop: { mechanic: 'runner', challenges: pick(gaps, 2, seed), intro: 'Pop the correct word!' },
    memory: { mechanic: 'memory', challenges: uniqueAnswers(seededShuffle(gaps, seed), 2), intro: 'Mini memory challenge!' },
    listen: { mechanic: 'listen', challenges: pick(pics, 2, seed), intro: 'Listen and choose!' },
    complete: { mechanic: 'train', challenges: pick(gaps, 1, seed), intro: 'Complete the sentence!' },
    act: { mechanic: 'speak', challenges: [{ ...pick(speaks, 1, seed)[0], prompt: 'Act and speak! Show your teacher an action and say it: "I swim!" "I jump!"', teacherPrompt: 'Say an action word. The student acts it and says the sentence.' }], intro: 'Act and speak!' },
  };
  const m = map[kind];
  return { id: `quick-${seed}`, mechanic: m.mechanic, title: 'Quick challenge', intro: m.intro, introPt: 'Desafio-relâmpago.', minutes: 0.5, region: 'islands', challenges: m.challenges, speakingStep: m.mechanic === 'speak' || m.mechanic === 'wheel', useName: true };
}
