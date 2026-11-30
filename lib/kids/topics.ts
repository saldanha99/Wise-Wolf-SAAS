// Etapas do livro (A1, A2) e temas do iZolve Kids.
//
// Pedido da Teacher Débora (29/11/2026): os jogos seguem as etapas do livro Kids
// da escola (A1 e A2, por tema) e a professora escolhe o tema da aula — por
// exemplo, para um aluno A1: emoções, dias da semana, cômodos da casa e rotina.
//
// Tudo aqui é regra pura e determinística (testada em `topics.test.ts`): os
// desafios novos nascem por moldes fechados, com a resposta certa e distratores
// que, por construção, não são também corretos.

import type { KidsChallenge, KidsLevel, SkillId } from './content';

export type KidsStage = 'A1' | 'A2';

/** Níveis internos do jogo em cada etapa do livro. */
export const STAGE_LEVELS: Record<KidsStage, KidsLevel[]> = { A1: [1, 2, 3], A2: [4, 5] };

export function stageOfLevel(level: KidsLevel): KidsStage {
  return level >= 4 ? 'A2' : 'A1';
}

/** Posição do nível dentro da etapa (A1 · etapa 1, 2, 3; A2 · etapa 1, 2). */
export function stageStep(level: KidsLevel): number {
  return STAGE_LEVELS[stageOfLevel(level)].indexOf(level) + 1;
}

export type TopicId =
  | 'feelings'
  | 'days'
  | 'house'
  | 'routine'
  | 'animals'
  | 'food'
  | 'school'
  | 'colors_numbers'
  | 'family'
  | 'free_time'
  | 'time'
  | 'my_things';

export interface KidsTopic {
  id: TopicId;
  en: string;
  pt: string;
  emoji: string;
  stages: KidsStage[];
}

export const TOPICS: KidsTopic[] = [
  { id: 'feelings', en: 'Feelings', pt: 'Emoções', emoji: '😀', stages: ['A1'] },
  { id: 'days', en: 'Days of the week', pt: 'Dias da semana', emoji: '📅', stages: ['A1'] },
  { id: 'house', en: 'Rooms of the house', pt: 'Cômodos da casa', emoji: '🏠', stages: ['A1', 'A2'] },
  { id: 'routine', en: 'Daily routine', pt: 'Rotina', emoji: '⏰', stages: ['A1', 'A2'] },
  { id: 'animals', en: 'Animals', pt: 'Animais', emoji: '🐶', stages: ['A1'] },
  { id: 'food', en: 'Food and drinks', pt: 'Comidas e bebidas', emoji: '🍕', stages: ['A1', 'A2'] },
  { id: 'school', en: 'School', pt: 'Escola', emoji: '🎒', stages: ['A1'] },
  { id: 'colors_numbers', en: 'Colors and numbers', pt: 'Cores e números', emoji: '🎨', stages: ['A1'] },
  { id: 'family', en: 'Family', pt: 'Família', emoji: '👨‍👩‍👧', stages: ['A1', 'A2'] },
  { id: 'free_time', en: 'Free time', pt: 'Tempo livre', emoji: '⚽', stages: ['A2'] },
  { id: 'time', en: 'Telling the time', pt: 'Horas', emoji: '🕗', stages: ['A2'] },
  { id: 'my_things', en: 'My home and my things', pt: 'Minha casa e minhas coisas', emoji: '🧸', stages: ['A2'] },
];

export const topicById = (id: string | null | undefined): KidsTopic | undefined => TOPICS.find(t => t.id === id);

export function topicsForStage(stage: KidsStage): KidsTopic[] {
  return TOPICS.filter(t => t.stages.includes(stage));
}

/** Tema de um desafio já existente, pelo id e pela habilidade (não muda o banco antigo). */
export function inferTopic(c: Pick<KidsChallenge, 'id' | 'skill' | 'prompt'>): TopicId | undefined {
  const id = c.id;
  if (/-color-|-num-/.test(id)) return 'colors_numbers';
  if (/-pic-/.test(id)) {
    const word = c.prompt;
    if (['apple', 'pizza', 'cake'].includes(word)) return 'food';
    if (['book'].includes(word)) return 'school';
    return 'animals';
  }
  if (/-day-|days/.test(id)) return 'days';
  if (/-rout-|routine/.test(id)) return 'routine';
  if (/-time-|clock/.test(id)) return 'time';
  if (/-poss-|possessive/.test(id)) return 'my_things';
  if (/-be-/.test(id)) return 'feelings';
  if (/-pron-/.test(id)) return 'family';
  if (c.skill === 'daily_routines') return 'routine';
  if (c.skill === 'days_of_week') return 'days';
  if (c.skill === 'telling_time') return 'time';
  if (c.skill === 'possessive_pronouns' || c.skill === 'possessive_adjectives') return 'my_things';
  if (['present_affirmative', 'present_negative', 'present_questions', 'third_person'].includes(c.skill)) return 'free_time';
  return undefined;
}

// --- desafios novos por tema -------------------------------------------------

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function stableShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = (h >>> 0) || 1;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface GapSpec {
  id: string; level: KidsLevel; skill: SkillId; topic: TopicId; prompt: string; answer: string; options: string[];
  hint: string; explanation: string; explanationPt: string; structureId: string; emoji?: string;
}

function topicGap(s: GapSpec): KidsChallenge & { topic: TopicId } {
  const options = stableShuffle(Array.from(new Set(s.options)), s.id);
  return {
    id: s.id, level: s.level, skill: s.skill, kind: 'gap', objective: s.explanation, prompt: s.prompt, options, answer: s.answer,
    accepted: [], hint: s.hint, explanation: s.explanation, explanationPt: s.explanationPt, seconds: 25,
    structureId: s.structureId, full: s.prompt.replace('___', s.answer), wrong: options.find(o => o !== s.answer), emoji: s.emoji, topic: s.topic,
  };
}

function picture(id: string, level: KidsLevel, skill: SkillId, topic: TopicId, word: string, emoji: string, distractors: string[], hint: string, pt: string, audio?: string): KidsChallenge & { topic: TopicId } {
  return {
    id, level, skill, kind: 'picture', objective: 'Match word and picture', prompt: word, emoji,
    options: stableShuffle([emoji, ...distractors], id), answer: emoji, accepted: [], hint,
    explanation: `${cap(word)}!`,
    explanationPt: pt, seconds: 15, audioText: audio ?? word, topic,
  };
}

/** Emoções: rostos distintos (nunca dois parecidos na mesma tela) e frases com contexto. */
const FEELINGS: [string, string, string][] = [
  ['happy', '😀', 'feliz'], ['sad', '😢', 'triste'], ['tired', '😴', 'cansado'], ['excited', '🤩', 'animado'],
  ['scared', '😱', 'com medo'], ['angry', '😠', 'bravo'], ['hungry', '🤤', 'com fome'],
];
/** Contexto → só UMA emoção combina (as outras da lista não fazem sentido ali). */
const FEELING_CONTEXTS: { ctx: string; answer: string; wrong: string[] }[] = [
  { ctx: 'It is my birthday party! I am ___.', answer: 'excited', wrong: ['tired', 'sad'] },
  { ctx: 'It is late at night and I want to sleep. I am ___.', answer: 'tired', wrong: ['excited', 'hungry'] },
  { ctx: 'My ice cream fell on the floor. I am ___.', answer: 'sad', wrong: ['happy', 'excited'] },
  { ctx: 'I see a big spider! I am ___.', answer: 'scared', wrong: ['happy', 'hungry'] },
  { ctx: 'It is lunch time and I have no food. I am ___.', answer: 'hungry', wrong: ['scared', 'excited'] },
  { ctx: 'I got a new puppy! I am ___.', answer: 'happy', wrong: ['angry', 'tired'] },
];

const ROOMS: [string, string, string][] = [
  ['kitchen', '🍳', 'cozinha'], ['bedroom', '🛏️', 'quarto'], ['bathroom', '🛁', 'banheiro'],
  ['living room', '🛋️', 'sala'], ['garden', '🌷', 'jardim'], ['garage', '🚗', 'garagem'],
];
/** Ação → cômodo. Distratores são cômodos onde a ação não acontece. */
const ROOM_ACTIONS: { prompt: string; answer: string; wrong: string[] }[] = [
  { prompt: 'I sleep in the ___.', answer: 'bedroom', wrong: ['kitchen', 'garage'] },
  { prompt: 'Mom cooks in the ___.', answer: 'kitchen', wrong: ['bathroom', 'garden'] },
  { prompt: 'I take a shower in the ___.', answer: 'bathroom', wrong: ['living room', 'kitchen'] },
  { prompt: 'We watch TV in the ___.', answer: 'living room', wrong: ['bathroom', 'garage'] },
  { prompt: 'The flowers are in the ___.', answer: 'garden', wrong: ['bedroom', 'bathroom'] },
  { prompt: 'Dad’s car is in the ___.', answer: 'garage', wrong: ['bedroom', 'kitchen'] },
];

const ROUTINE_PICS: [string, string, string][] = [
  ['wake up', '⏰', 'acordar'], ['brush my teeth', '🪥', 'escovar os dentes'], ['eat breakfast', '🥣', 'tomar café da manhã'],
  ['take a shower', '🚿', 'tomar banho'], ['go to school', '🎒', 'ir para a escola'], ['go to bed', '🛏️', 'ir para a cama'],
];
/** Sequência da manhã/noite: a próxima ação é única pela ordem. */
const ROUTINE_ORDER: { prompt: string; answer: string; wrong: string[] }[] = [
  { prompt: 'First I wake up. Then I ___ my teeth.', answer: 'brush', wrong: ['sleep', 'eat'] },
  { prompt: 'I wake up and I ___ breakfast.', answer: 'eat', wrong: ['brush', 'sleep'] },
  { prompt: 'After breakfast I ___ to school.', answer: 'go', wrong: ['wake', 'brush'] },
  { prompt: 'At night I ___ to bed.', answer: 'go', wrong: ['eat', 'wake'] },
  { prompt: 'In the morning I ___ up at seven.', answer: 'wake', wrong: ['go', 'eat'] },
  { prompt: 'I am dirty! I ___ a shower.', answer: 'take', wrong: ['eat', 'wake'] },
];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const FOODS: [string, string][] = [['banana', '🍌'], ['milk', '🥛'], ['bread', '🍞'], ['egg', '🥚'], ['juice', '🧃'], ['cheese', '🧀'], ['carrot', '🥕'], ['water', '💧']];
const SCHOOL: [string, string][] = [['pencil', '✏️'], ['backpack', '🎒'], ['ruler', '📏'], ['scissors', '✂️'], ['book', '📘'], ['crayon', '🖍️']];

export function topicChallenges(): (KidsChallenge & { topic: TopicId })[] {
  const out: (KidsChallenge & { topic: TopicId })[] = [];
  const faces = FEELINGS.map(f => f[1]);
  FEELINGS.forEach(([w, e, pt], i) => {
    const d = [faces[(i + 2) % faces.length], faces[(i + 4) % faces.length]];
    out.push(picture(`t-feel-pic-${w}`, 1, 'vocabulary', 'feelings', w, e, d, `How do you feel? ${cap(w)}!`, `${cap(w)} = ${pt}.`, `I am ${w}`));
  });
  FEELING_CONTEXTS.forEach((c, i) => out.push(topicGap({
    id: `t-feel-ctx-${i}`, level: 2, skill: 'vocabulary', topic: 'feelings', prompt: c.ctx, answer: c.answer, options: [c.answer, ...c.wrong],
    hint: 'Read the first sentence. How do you feel there?', explanation: c.ctx.replace('___', c.answer), explanationPt: 'Leia a situação: qual sentimento combina com ela?', structureId: 'feel-context',
  })));
  (['He', 'She', 'They'] as const).forEach((s, i) => {
    const [w] = FEELINGS[i + 1];
    const be = s === 'They' ? 'are' : 'is';
    out.push(topicGap({ id: `t-feel-be-${s}`, level: 1, skill: 'verb_to_be', topic: 'feelings', prompt: `${s} ___ ${w}.`, answer: be, options: ['am', 'is', 'are'], hint: 'I am · he/she is · they are.', explanation: `${s} ${be} ${w}.`, explanationPt: `Com "${s}" usamos "${be}".`, structureId: `be-${be}` }));
  });

  const roomEmojis = ROOMS.map(r => r[1]);
  ROOMS.forEach(([w, e, pt], i) => {
    const d = [roomEmojis[(i + 2) % roomEmojis.length], roomEmojis[(i + 3) % roomEmojis.length]];
    out.push(picture(`t-room-pic-${w.replace(' ', '-')}`, 1, 'vocabulary', 'house', w, e, d, `Find the ${w}.`, `${cap(w)} = ${pt}.`, `the ${w}`));
  });
  ROOM_ACTIONS.forEach((r, i) => out.push(topicGap({
    id: `t-room-act-${i}`, level: 2, skill: 'vocabulary', topic: 'house', prompt: r.prompt, answer: r.answer, options: [r.answer, ...r.wrong],
    hint: 'Where do you do this at home?', explanation: r.prompt.replace('___', r.answer), explanationPt: 'Pense em que cômodo da casa isso acontece.', structureId: 'room-action',
  })));
  ([['There is a bed in my ___.', 'bedroom', ['kitchen', 'garage']], ['There is a fridge in the ___.', 'kitchen', ['bedroom', 'garden']], ['There is a sofa in the ___.', 'living room', ['bathroom', 'garage']]] as [string, string, string[]][]).forEach(([p, a, w], i) => out.push(topicGap({
    id: `t-room-there-${i}`, level: 3, skill: 'vocabulary', topic: 'house', prompt: p, answer: a, options: [a, ...w], hint: 'Where is this thing at home?', explanation: p.replace('___', a), explanationPt: '"There is" = "tem / existe".', structureId: 'room-there',
  })));

  const routineEmojis = ROUTINE_PICS.map(r => r[1]);
  ROUTINE_PICS.forEach(([w, e, pt], i) => {
    const d = [routineEmojis[(i + 2) % routineEmojis.length], routineEmojis[(i + 4) % routineEmojis.length]];
    out.push(picture(`t-rout-pic-${w.replace(/ /g, '-')}`, 1, 'daily_routines', 'routine', w, e, d, `Every day I ${w}.`, `${cap(w)} = ${pt}.`, `I ${w}`));
  });
  ROUTINE_ORDER.forEach((r, i) => out.push(topicGap({
    id: `t-rout-order-${i}`, level: 2, skill: 'daily_routines', topic: 'routine', prompt: r.prompt, answer: r.answer, options: [r.answer, ...r.wrong],
    hint: 'Think about your morning: what comes next?', explanation: r.prompt.replace('___', r.answer), explanationPt: 'Pense na ordem da sua rotina.', structureId: 'routine-order',
  })));

  DAYS.forEach((d, i) => {
    const before = DAYS[(i + 6) % 7];
    out.push(topicGap({
      id: `t-day-before-${d}`, level: 2, skill: 'days_of_week', topic: 'days', prompt: `The day before ${d} is ___.`, answer: before,
      options: [before, DAYS[(i + 1) % 7], DAYS[(i + 3) % 7]], hint: 'Say the days backwards.', explanation: `${before}, then ${d}.`, explanationPt: `Antes de ${d} vem ${before}.`, structureId: 'days-before',
    }));
  });
  out.push(topicGap({ id: 't-day-weekend', level: 2, skill: 'days_of_week', topic: 'days', prompt: 'Saturday and ___ are the weekend.', answer: 'Sunday', options: ['Sunday', 'Monday', 'Wednesday'], hint: 'Which days have no school?', explanation: 'Saturday and Sunday are the weekend.', explanationPt: 'Sábado e domingo são o fim de semana.', structureId: 'days-weekend' }));

  const foodEmojis = FOODS.map(f => f[1]);
  FOODS.forEach(([w, e], i) => out.push(picture(`t-food-pic-${w}`, 1, 'vocabulary', 'food', w, e, [foodEmojis[(i + 3) % foodEmojis.length], foodEmojis[(i + 5) % foodEmojis.length]], `Yum! ${cap(w)}.`, `${cap(w)}.`, w)));
  const schoolEmojis = SCHOOL.map(s => s[1]);
  SCHOOL.forEach(([w, e], i) => out.push(picture(`t-school-pic-${w}`, 1, 'vocabulary', 'school', w, e, [schoolEmojis[(i + 2) % schoolEmojis.length], schoolEmojis[(i + 4) % schoolEmojis.length]], `Look in your backpack!`, `${cap(w)}.`, w)));
  TOPIC_SPEAK.forEach(([topic, level, prompt], i) => out.push({
    id: `t-speak-${topic}-${i}`, level, skill: 'speaking', kind: 'speak', objective: 'Answer aloud with a full sentence', prompt, options: [], answer: '', accepted: [],
    hint: 'Start with "I …" or "My …".', explanation: 'Great speaking!', explanationPt: 'Responder em voz alta, com frase completa.', seconds: 60,
    audioText: prompt.replace(/…/g, ''), teacherPrompt: 'Listen and confirm. Help with one word if needed.', topic,
  }));
  return out;
}

/** Perguntas da Roda e da pedra que fala, por tema (o aluno responde em voz alta). */
const TOPIC_SPEAK: [TopicId, KidsLevel, string][] = [
  ['feelings', 1, 'How do you feel today? I am …'], ['feelings', 1, 'Are you hungry now?'], ['feelings', 2, 'What makes you happy? I am happy when …'], ['feelings', 2, 'When are you tired?'],
  ['days', 1, 'What day is today? Today is …'], ['days', 2, 'What is your favorite day? Why?'], ['days', 2, 'What do you do on Saturday?'], ['days', 2, 'Say the days of the week!'],
  ['house', 1, 'Where do you sleep? I sleep in …'], ['house', 1, 'What is your favorite room?'], ['house', 2, 'What is in your bedroom? There is …'], ['house', 2, 'Where do you eat? I eat in …'],
  ['routine', 1, 'Do you brush your teeth every day?'], ['routine', 2, 'What time do you wake up? I wake up at …'], ['routine', 2, 'What do you do in the morning? First I …'], ['routine', 2, 'What do you eat for breakfast?'],
  ['food', 1, 'What is your favorite food?'], ['food', 2, 'Do you like bananas?'],
  ['school', 1, 'What is in your backpack?'], ['school', 2, 'What color is your pencil?'],
  ['animals', 1, 'Do you have a pet?'], ['animals', 1, 'What is your favorite animal?'],
];

// --- dificuldade adaptativa: um distrator a mais quando o aluno está voando ----

/** Famílias de palavras: o distrator extra vem da MESMA família (plausível), nunca da resposta. */
const FAMILIES: string[][] = [
  ['am', 'is', 'are'],
  ["isn't", "aren't", "am not"],
  ['do', 'does', 'is'],
  ["don't", "doesn't", "isn't"],
  ['my', 'your', 'his', 'her', 'our', 'their'],
  ['mine', 'yours', 'his', 'hers', 'ours', 'theirs'],
  ['He', 'She', 'It', 'They', 'We'],
  DAYS,
];

/**
 * Opções sem resposta óbvia: nunca menos de 3 quando a palavra tem família
 * (am/is → am/is/are); com dificuldade 2, uma 4ª. Só acrescenta palavra da mesma
 * família que NÃO é a resposta nem aceita: o desafio continua com uma só certa.
 */
export function adaptiveOptions(c: Pick<KidsChallenge, 'id' | 'answer' | 'accepted' | 'options'>, difficulty: number): string[] {
  const target = Math.min(4, Math.max(3, c.options.length) + (difficulty >= 2 ? 1 : 0));
  if (c.options.length >= target) return c.options;
  const fam = FAMILIES.find(f => f.some(w => w.toLowerCase() === c.answer.toLowerCase()));
  if (!fam) return c.options;
  const casing = (w: string) => (/^[A-Z]/.test(c.answer) && !DAYS.includes(w) ? cap(w) : w);
  const forbidden = new Set([c.answer, ...c.accepted].map(w => w.toLowerCase()));
  const extra = stableShuffle(fam, `${c.id}-adapt`).map(casing).filter(w => !forbidden.has(w.toLowerCase()) && !c.options.some(o => o.toLowerCase() === w.toLowerCase()));
  const out = [...c.options];
  for (const w of extra) { if (out.length >= target) break; out.push(w); }
  return stableShuffle(out, `${c.id}-adapt-order`);
}

/** Dificuldade 0–2 a partir dos últimos resultados (acerto de 1ª, sem dica). */
export function difficultyFrom(recent: { firstTry: boolean }[]): number {
  const last = recent.slice(-6);
  if (last.length < 3) return 0;
  const streak = (() => { let n = 0; for (let i = last.length - 1; i >= 0 && last[i].firstTry; i--) n++; return n; })();
  const misses = last.filter(r => !r.firstTry).length;
  if (misses >= 3) return 0;
  if (streak >= 5) return 2;
  if (streak >= 3) return 1;
  return 0;
}

/** Segundos de pré-visualização do jogo da memória: menos tempo para quem está indo bem. */
export function memoryPreviewSeconds(pairs: number, difficulty: number): number {
  return Math.max(3, Math.min(8, pairs * 1.5 + 2 - difficulty * 1.5));
}

// --- feedback que explica o erro ------------------------------------------------

const SUBJECT_BE: Record<string, string> = { i: 'am', you: 'are', he: 'is', she: 'is', it: 'is', we: 'are', they: 'are' };
const POSS_OWNER: Record<string, string> = { my: 'I', your: 'you', his: 'a boy (he)', her: 'a girl (she)', our: 'we', their: 'they' };

function subjectOf(prompt: string): string | null {
  const before = prompt.split('___')[0].trim();
  const last = before.split(/[\s.!?]+/).filter(Boolean).pop()?.toLowerCase() ?? '';
  if (SUBJECT_BE[last]) return last;
  const first = before.split(' ')[0]?.toLowerCase() ?? '';
  return SUBJECT_BE[first] ? first : null;
}

/**
 * Por que a palavra escolhida está errada (curto, em inglês simples, com versão
 * em português). Sem regra conhecida, cai na dica do próprio desafio.
 */
export function explainWrong(c: Pick<KidsChallenge, 'prompt' | 'answer' | 'hint' | 'explanationPt' | 'skill'>, picked: string): { en: string; pt: string } {
  const p = picked.toLowerCase();
  const a = c.answer.toLowerCase();
  const subj = subjectOf(c.prompt);
  if (['am', 'is', 'are'].includes(p) && ['am', 'is', 'are'].includes(a) && subj) {
    return { en: `"${picked}" doesn't go with "${cap(subj)}". We say "${cap(subj)} ${a}".`, pt: `"${picked}" não combina com "${subj}". Dizemos "${subj} ${a}".` };
  }
  if (p.endsWith('ing') && !a.endsWith('ing')) {
    return { en: `"${picked}" needs "am / is / are" before it. Here we use "${c.answer}".`, pt: `"${picked}" precisa de am/is/are antes. Aqui usamos "${c.answer}".` };
  }
  if (subj && ['he', 'she', 'it'].includes(subj) && a.endsWith('s') && !p.endsWith('s') && a.startsWith(p.slice(0, 2))) {
    return { en: `With "${cap(subj)}" the verb gets an "s": ${c.answer}.`, pt: `Com "${subj}" o verbo ganha "s": ${c.answer}.` };
  }
  if (subj && ['i', 'you', 'we', 'they'].includes(subj) && p.endsWith('s') && p.startsWith(a.slice(0, 2))) {
    return { en: `With "${cap(subj)}" the verb has no "s": ${c.answer}.`, pt: `Com "${subj}" o verbo fica sem "s": ${c.answer}.` };
  }
  if (POSS_OWNER[p] && POSS_OWNER[a]) {
    return { en: `"${cap(p)}" is for ${POSS_OWNER[p]}. Here the owner is ${POSS_OWNER[a]}: "${cap(a)}".`, pt: `"${p}" é de ${POSS_OWNER[p]}; aqui o dono é ${POSS_OWNER[a]}: "${a}".` };
  }
  if (DAYS.map(d => d.toLowerCase()).includes(p)) {
    return { en: `Not ${picked}. Say the days in order: ${DAYS.join(', ')}.`, pt: `Não é ${picked}. Fale os dias na ordem.` };
  }
  if (['he', 'she', 'it', 'they', 'we'].includes(p)) {
    return { en: `"${cap(p)}" is not right here. Boy = he, girl = she, animal or thing = it, many = they.`, pt: 'Menino = he, menina = she, animal/coisa = it, vários = they.' };
  }
  const sentence = c.prompt.replace('___', picked);
  return { en: `"${sentence}" doesn't make sense. ${c.hint}`, pt: c.explanationPt };
}

// --- Roda das Perguntas sozinho: o WISE responde ------------------------------------

export interface WiseQA { q: string; a: string; topic?: TopicId; stage: KidsStage }

/** Perguntas que o aluno faz ao WISE e as respostas prontas dele (inglês do nível). */
export const WISE_QA: WiseQA[] = [
  { q: 'What is your favorite color?', a: 'My favorite color is blue, like my magic crystal!', stage: 'A1', topic: 'colors_numbers' },
  { q: 'How old are you?', a: 'I am ten wolf years old!', stage: 'A1' },
  { q: 'Are you happy today?', a: 'Yes, I am! I am happy because I am playing with you!', stage: 'A1', topic: 'feelings' },
  { q: 'Are you tired?', a: 'No, I am not. I am excited!', stage: 'A1', topic: 'feelings' },
  { q: 'What is your favorite animal?', a: 'My favorite animal is the owl. Owls are wise, like me!', stage: 'A1', topic: 'animals' },
  { q: 'What day is today?', a: 'Every day is a magic day! Look at the calendar and tell me!', stage: 'A1', topic: 'days' },
  { q: 'What is your favorite day?', a: 'My favorite day is Saturday. I play in the forest!', stage: 'A1', topic: 'days' },
  { q: 'Where do you sleep?', a: 'I sleep in my bedroom, in a cozy cave!', stage: 'A1', topic: 'house' },
  { q: 'What is your favorite room?', a: 'My favorite room is the kitchen. I love cookies!', stage: 'A1', topic: 'house' },
  { q: 'Do you brush your teeth?', a: 'Yes, I do! I brush my teeth every morning. Wolves have big teeth!', stage: 'A1', topic: 'routine' },
  { q: 'What do you eat for breakfast?', a: 'I eat bread and I drink milk.', stage: 'A1', topic: 'food' },
  { q: 'Do you like pizza?', a: 'Yes, I do! I like cheese pizza.', stage: 'A1', topic: 'food' },
  { q: 'Do you have a backpack?', a: 'Yes, I do. My backpack is green.', stage: 'A1', topic: 'school' },
  { q: 'What time do you get up?', a: 'I get up at seven o’clock.', stage: 'A2', topic: 'time' },
  { q: 'What do you do after school?', a: 'I play football and I read books.', stage: 'A2', topic: 'free_time' },
  { q: 'Does your friend like dogs?', a: 'Yes, he does. My friend Rowan likes dogs a lot.', stage: 'A2', topic: 'free_time' },
  { q: 'What does your family do on Sundays?', a: 'We go to the park and we have a picnic.', stage: 'A2', topic: 'family' },
  { q: 'Is this ball yours or mine?', a: 'It is yours! Mine is blue.', stage: 'A2', topic: 'my_things' },
  { q: 'What don’t you like?', a: 'I don’t like spiders and I don’t like rain.', stage: 'A2', topic: 'food' },
  { q: 'Do you watch TV in the living room?', a: 'Yes, I do. I watch cartoons in the living room.', stage: 'A2', topic: 'house' },
];

/** Três perguntas para o aluno escolher (do tema quando houver, senão da etapa). */
export function wiseQuestions(stage: KidsStage, topic: TopicId | null, seed: string, n = 3): WiseQA[] {
  const pool = WISE_QA.filter(x => x.stage === stage || (stage === 'A2' && x.stage === 'A1'));
  const onTopic = topic ? pool.filter(x => x.topic === topic) : [];
  const rest = stableShuffle(pool.filter(x => !onTopic.includes(x)), seed);
  return [...stableShuffle(onTopic, seed), ...rest].slice(0, n);
}

/**
 * Pergunta digitada pelo aluno → resposta pronta mais parecida (palavras em
 * comum). Sem nada parecido, o WISE elogia e devolve a pergunta (nunca inventa fato).
 */
export function wiseAnswerFor(question: string): string {
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['what', 'you', 'your', 'the', 'are', 'does', 'and'].includes(w)));
  const asked = words(question);
  let best: WiseQA | null = null;
  let score = 0;
  for (const qa of WISE_QA) {
    const common = [...words(qa.q)].filter(w => asked.has(w)).length;
    if (common > score) { score = common; best = qa; }
  }
  if (best && score >= 1) return best.a;
  return 'Great question! Hmm… what about you? Tell me!';
}
