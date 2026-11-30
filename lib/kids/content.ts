// Banco de desafios do iZolve Kids (7–9 anos, Pré-A1 → A1).
//
// Os desafios são gerados por moldes fechados, não por IA: cada um nasce com a
// resposta certa e distratores que, por construção, não são também corretos.
// O teste `content.test.ts` confere isso para os 300+ itens.

import { inferTopic, topicChallenges, type TopicId } from './topics';

export type KidsLevel = 1 | 2 | 3 | 4 | 5;

export type SkillId =
  | 'vocabulary'
  | 'verb_to_be'
  | 'personal_pronouns'
  | 'possessive_adjectives'
  | 'possessive_pronouns'
  | 'present_affirmative'
  | 'present_negative'
  | 'present_questions'
  | 'third_person'
  | 'days_of_week'
  | 'telling_time'
  | 'daily_routines'
  | 'listening'
  | 'speaking'
  | 'sentence_construction';

export type ChallengeKind = 'gap' | 'picture' | 'letters' | 'build' | 'speak' | 'story' | 'teacher';

export type TeacherMissionType =
  | 'ask_teacher'
  | 'teacher_clue'
  | 'teacher_mistake'
  | 'describe_image'
  | 'explain_puzzle'
  | 'create_sentence';

export interface KidsChallenge {
  id: string;
  level: KidsLevel;
  skill: SkillId;
  kind: ChallengeKind;
  objective: string;
  /** Frase com "___" (gap/story), palavra (picture/letters) ou pergunta (speak/teacher). */
  prompt: string;
  options: string[];
  answer: string;
  /** Respostas também aceitas (digitação). */
  accepted: string[];
  hint: string;
  explanation: string;
  explanationPt: string;
  seconds: number;
  audioText?: string;
  teacherPrompt?: string;
  /** Mesma estrutura gramatical, para revisitar com outra mecânica. */
  structureId?: string;
  /** Frase completa (gap) — base para montar frase e para a corrida de portões. */
  full?: string;
  /** Palavra errada usada na oficina de conserto. */
  wrong?: string;
  /** Diálogo: fala do WISE antes da lacuna do aluno. */
  wiseLine?: string;
  emoji?: string;
  /** Letras: posições que faltam. */
  missing?: number[];
  /** Montar frase: palavras na ordem certa. */
  words?: string[];
  /** História: várias lacunas. */
  answers?: string[];
  storyOptions?: string[][];
  mission?: TeacherMissionType;
  /** Tema do livro (emoções, casa, rotina…), para a professora escolher a aula. */
  topic?: TopicId;
}

export const SKILL_LABELS: Record<SkillId, { en: string; pt: string }> = {
  vocabulary: { en: 'Words & pictures', pt: 'Vocabulário' },
  verb_to_be: { en: 'Verb to be', pt: 'Verbo to be' },
  personal_pronouns: { en: 'Personal pronouns', pt: 'Pronomes pessoais' },
  possessive_adjectives: { en: 'Possessive adjectives', pt: 'Adjetivos possessivos' },
  possessive_pronouns: { en: 'Possessive pronouns', pt: 'Pronomes possessivos' },
  present_affirmative: { en: 'Present Simple (+)', pt: 'Present Simple afirmativo' },
  present_negative: { en: 'Present Simple (−)', pt: 'Present Simple negativo' },
  present_questions: { en: 'Present Simple (?)', pt: 'Perguntas no Present Simple' },
  third_person: { en: 'He / She / It + s', pt: 'Terceira pessoa (s)' },
  days_of_week: { en: 'Days of the week', pt: 'Dias da semana' },
  telling_time: { en: 'Telling the time', pt: 'Horas' },
  daily_routines: { en: 'Daily routines', pt: 'Rotina' },
  listening: { en: 'Listening', pt: 'Compreensão oral' },
  speaking: { en: 'Speaking (teacher)', pt: 'Fala (confirmada pelo professor)' },
  sentence_construction: { en: 'Building sentences', pt: 'Montar frases' },
};

export const LEVELS: Record<KidsLevel, { name: string; namePt: string; target: string; skills: SkillId[] }> = {
  1: { name: 'Little Explorer', namePt: 'Pequeno Explorador', target: 'Pré-A1 inicial', skills: ['vocabulary', 'personal_pronouns', 'verb_to_be', 'listening', 'speaking'] },
  2: { name: 'Junior Adventurer', namePt: 'Aventureiro Júnior', target: 'Pré-A1 em desenvolvimento', skills: ['verb_to_be', 'personal_pronouns', 'possessive_adjectives', 'days_of_week', 'daily_routines', 'present_affirmative', 'listening', 'speaking', 'sentence_construction'] },
  3: { name: 'Magic Guardian', namePt: 'Guardião Mágico', target: 'A1 inicial', skills: ['present_affirmative', 'third_person', 'daily_routines', 'telling_time', 'present_negative', 'sentence_construction', 'listening', 'speaking'] },
  4: { name: 'Crystal Master', namePt: 'Mestre dos Cristais', target: 'A1 em desenvolvimento', skills: ['present_questions', 'present_negative', 'possessive_pronouns', 'third_person', 'listening', 'sentence_construction', 'speaking'] },
  5: { name: 'Legendary Hero', namePt: 'Herói Lendário', target: 'A1 consolidado', skills: ['present_questions', 'present_negative', 'third_person', 'possessive_pronouns', 'possessive_adjectives', 'sentence_construction', 'speaking', 'listening'] },
};

// --- utilidades determinísticas -------------------------------------------

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Embaralha de forma estável pela semente (mesmo desafio, mesma ordem). */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  let s = hash(seed) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function gap(c: Omit<KidsChallenge, 'kind' | 'accepted' | 'seconds' | 'options'> & { options: string[]; seconds?: number; accepted?: string[] }): KidsChallenge {
  const options = seededShuffle(Array.from(new Set(c.options)), c.id);
  return {
    seconds: 25,
    accepted: [],
    ...c,
    kind: 'gap',
    options,
    full: c.full ?? c.prompt.replace('___', c.answer),
    wrong: c.wrong ?? options.find(o => o !== c.answer),
  };
}

// --- dados -----------------------------------------------------------------

const COLORS: [string, string][] = [['red', '🔴'], ['blue', '🔵'], ['green', '🟢'], ['yellow', '🟡'], ['purple', '🟣'], ['orange', '🟠'], ['black', '⚫'], ['white', '⚪'], ['brown', '🟤']];
const ANIMALS: [string, string][] = [['cat', '🐱'], ['dog', '🐶'], ['fish', '🐟'], ['bird', '🐦'], ['horse', '🐴'], ['rabbit', '🐰'], ['frog', '🐸'], ['lion', '🦁'], ['monkey', '🐵'], ['cow', '🐮'], ['pig', '🐷'], ['duck', '🦆']];
const THINGS: [string, string][] = [['apple', '🍎'], ['book', '📘'], ['ball', '⚽'], ['house', '🏠'], ['car', '🚗'], ['sun', '☀️'], ['tree', '🌳'], ['pizza', '🍕'], ['cake', '🎂'], ['star', '⭐'], ['bike', '🚲'], ['hat', '🎩']];
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER_EMOJI = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const CLOCKS = ['🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗', '🕘', '🕙', '🕚', '🕛'];
const HOURS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ADJECTIVES = ['happy', 'tall', 'hungry', 'tired', 'ready', 'cold', 'excited', 'sleepy'];
const BE: Record<string, string> = { I: 'am', You: 'are', He: 'is', She: 'is', It: 'is', We: 'are', They: 'are' };
const OBJ_PRONOUN_FOR: Record<string, string> = { I: 'My', You: 'Your', He: 'His', She: 'Her', We: 'Our', They: 'Their' };
const POSS_PRONOUN: Record<string, string> = { I: 'mine', You: 'yours', He: 'his', She: 'hers', We: 'ours', They: 'theirs' };

interface Verb { base: string; third: string; ing: string; rest: string }
const VERBS: Verb[] = [
  { base: 'play', third: 'plays', ing: 'playing', rest: 'football' },
  { base: 'watch', third: 'watches', ing: 'watching', rest: 'TV' },
  { base: 'go', third: 'goes', ing: 'going', rest: 'to school' },
  { base: 'eat', third: 'eats', ing: 'eating', rest: 'apples' },
  { base: 'read', third: 'reads', ing: 'reading', rest: 'books' },
  { base: 'drink', third: 'drinks', ing: 'drinking', rest: 'milk' },
  { base: 'ride', third: 'rides', ing: 'riding', rest: 'a bike' },
  { base: 'study', third: 'studies', ing: 'studying', rest: 'English' },
  { base: 'sing', third: 'sings', ing: 'singing', rest: 'songs' },
  { base: 'draw', third: 'draws', ing: 'drawing', rest: 'pictures' },
  { base: 'swim', third: 'swims', ing: 'swimming', rest: 'in the pool' },
  { base: 'like', third: 'likes', ing: 'liking', rest: 'cats' },
];
const ROUTINES: { base: string; third: string; ing: string; rest: string; emoji: string }[] = [
  { base: 'get', third: 'gets', ing: 'getting', rest: 'up at seven', emoji: '⏰' },
  { base: 'have', third: 'has', ing: 'having', rest: 'breakfast', emoji: '🥣' },
  { base: 'brush', third: 'brushes', ing: 'brushing', rest: 'my teeth', emoji: '🪥' },
  { base: 'go', third: 'goes', ing: 'going', rest: 'to bed at nine', emoji: '🛏️' },
  { base: 'take', third: 'takes', ing: 'taking', rest: 'a shower', emoji: '🚿' },
  { base: 'do', third: 'does', ing: 'doing', rest: 'my homework', emoji: '📝' },
];
const FOODS = ['pizza', 'broccoli', 'carrots', 'ice cream', 'bananas', 'fish'];
const NAMES_3P: [string, 'He' | 'She'][] = [['Mia', 'She'], ['Leo', 'He'], ['Ana', 'She'], ['Tom', 'He'], ['Sofia', 'She'], ['Ben', 'He']];

// --- geradores por nível ---------------------------------------------------

function level1(): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  COLORS.forEach(([w, e], i) => {
    const distract = [COLORS[(i + 2) % COLORS.length][1], COLORS[(i + 5) % COLORS.length][1]];
    out.push({ id: `l1-color-${w}`, level: 1, skill: 'vocabulary', kind: 'picture', objective: 'Recognize colors', prompt: w, emoji: e, options: seededShuffle([e, ...distract], w), answer: e, accepted: [], hint: `Look for ${w}.`, explanation: `This is ${w}.`, explanationPt: `${cap(w)} é uma cor.`, seconds: 15, audioText: w });
  });
  [...ANIMALS, ...THINGS].forEach(([w, e], i, all) => {
    const distract = [all[(i + 3) % all.length][1], all[(i + 7) % all.length][1]];
    out.push({ id: `l1-pic-${w}`, level: 1, skill: i % 2 ? 'listening' : 'vocabulary', kind: 'picture', objective: 'Match word and picture', prompt: w, emoji: e, options: seededShuffle([e, ...distract], w), answer: e, accepted: [], hint: `Say "${w}" slowly.`, explanation: `This is a ${w}.`, explanationPt: `Isto é: ${w}.`, seconds: 15, audioText: `a ${w}` });
  });
  NUMBERS.forEach((w, i) => {
    const distract = [NUMBER_EMOJI[(i + 3) % 10], NUMBER_EMOJI[(i + 6) % 10]];
    out.push({ id: `l1-num-${w}`, level: 1, skill: 'vocabulary', kind: 'picture', objective: 'Recognize numbers', prompt: w, emoji: NUMBER_EMOJI[i], options: seededShuffle([NUMBER_EMOJI[i], ...distract], w), answer: NUMBER_EMOJI[i], accepted: [], hint: 'Count with your fingers!', explanation: `${cap(w)}!`, explanationPt: `${cap(w)} é o número ${i + 1}.`, seconds: 15, audioText: w });
  });
  ADJECTIVES.forEach(adj => {
    out.push(gap({ id: `l1-be-i-${adj}`, level: 1, skill: 'verb_to_be', objective: 'Use "I am"', prompt: `I ___ ${adj}.`, options: ['am', 'is'], answer: 'am', hint: 'With "I" we use "am".', explanation: 'I am.', explanationPt: 'Com "I" usamos "am".', structureId: 'be-i', teacherPrompt: `Ask: "Are you ${adj}?"` }));
  });
  ['He', 'She', 'It'].forEach(s => ADJECTIVES.slice(0, 4).forEach(adj => {
    out.push(gap({ id: `l1-be-${s}-${adj}`, level: 1, skill: 'verb_to_be', objective: 'Use "is"', prompt: `${s} ___ ${adj}.`, options: ['am', 'is'], answer: 'is', hint: `With "${s.toLowerCase()}" we use "is".`, explanation: `${s} is.`, explanationPt: `Com "${s}" usamos "is".`, structureId: 'be-is' }));
  }));
  [['boy', 'He'], ['girl', 'She'], ['dog', 'It']].forEach(([noun, pro]) => {
    out.push(gap({ id: `l1-pron-${noun}`, level: 1, skill: 'personal_pronouns', objective: 'Choose the pronoun', prompt: `The ${noun} is happy. ___ is happy.`, options: ['He', 'She', 'It'], answer: pro, hint: 'Boy = he, girl = she, animal = it.', explanation: `${pro} is happy.`, explanationPt: 'Menino = he, menina = she, animal/coisa = it.', structureId: 'pron-3' }));
  });
  ['cat', 'dog', 'sun', 'red', 'pig', 'hat', 'bus', 'cup', 'egg', 'ten'].forEach((w, i) => {
    out.push({ id: `l1-let-${w}`, level: 1, skill: 'vocabulary', kind: 'letters', objective: 'Spell short words', prompt: w, missing: [i % 3 === 0 ? 0 : 1], options: [], answer: w, accepted: [], hint: `Listen: ${w}.`, explanation: `${w.toUpperCase()}!`, explanationPt: `A palavra é ${w}.`, seconds: 20, audioText: w });
  });
  return out;
}

function level2(): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  Object.entries(BE).forEach(([s, be]) => ADJECTIVES.forEach(adj => {
    if (s === 'I' && ADJECTIVES.indexOf(adj) > 3) return;
    out.push(gap({ id: `l2-be-${s}-${adj}`, level: 2, skill: 'verb_to_be', objective: 'Verb to be with all pronouns', prompt: `${s} ___ ${adj}.`, options: ['am', 'is', 'are'], answer: be, hint: 'I am · he/she/it is · you/we/they are.', explanation: `${s} ${be}.`, explanationPt: 'I → am · he/she/it → is · you/we/they → are.', structureId: `be-${be}` }));
  }));
  ([['my sister', 'She', ['She', 'He', 'They']], ['my brother', 'He', ['He', 'She', 'We']], ['my friends', 'They', ['They', 'He', 'She']], ['my cat', 'It', ['It', 'She', 'They']], ['my mom and I', 'We', ['We', 'They', 'She']]] as [string, string, string[]][]).forEach(([who, pro, opts]) => {
    out.push(gap({ id: `l2-pron-${who}`, level: 2, skill: 'personal_pronouns', objective: 'Replace a noun with a pronoun', prompt: `${cap(who)} ${BE[pro] === 'is' ? 'is' : 'are'} here. ___ ${BE[pro]} nice.`, options: opts, answer: pro, hint: 'Who is it? One boy, one girl, or many?', explanation: `${pro} ${BE[pro]} nice.`, explanationPt: 'Troque o nome pelo pronome certo.', structureId: 'pron-replace' }));
  });
  Object.entries(OBJ_PRONOUN_FOR).forEach(([s, poss]) => ['dog', 'bag', 'book'].forEach(thing => {
    const verb = s === 'He' || s === 'She' ? 'has' : 'have';
    const pool = Object.values(OBJ_PRONOUN_FOR);
    const distract = pool.filter(p => p !== poss).slice((thing.length + s.length) % 3, ((thing.length + s.length) % 3) + 2);
    out.push(gap({ id: `l2-poss-${s}-${thing}`, level: 2, skill: 'possessive_adjectives', objective: 'Possessive adjectives', prompt: `${s} ${verb} a ${thing}. ___ ${thing} is blue.`, options: [poss, ...distract], answer: poss, hint: 'I → my · you → your · he → his · she → her · we → our · they → their.', explanation: `${poss} ${thing}.`, explanationPt: 'O possessivo combina com quem tem a coisa.', structureId: `poss-${s}` }));
  }));
  DAYS.forEach((d, i) => {
    const next = DAYS[(i + 1) % 7];
    out.push(gap({ id: `l2-day-after-${d}`, level: 2, skill: 'days_of_week', objective: 'Order of the days', prompt: `After ${d} comes ___.`, options: [next, DAYS[(i + 3) % 7], DAYS[(i + 5) % 7]], answer: next, hint: 'Say the days in order.', explanation: `${d}, ${next}…`, explanationPt: `Depois de ${d} vem ${next}.`, structureId: 'days-order' }));
    out.push({ id: `l2-day-let-${d}`, level: 2, skill: 'days_of_week', kind: 'letters', objective: 'Spell the days', prompt: d, missing: [1, d.length - 2], options: [], answer: d, accepted: [], hint: `Listen: ${d}.`, explanation: `${d}!`, explanationPt: `${d} é um dia da semana.`, seconds: 25, audioText: d });
  });
  ROUTINES.forEach(r => {
    ['I', 'We', 'They'].forEach(s => {
      const restFixed = r.rest.replace('my ', s === 'I' ? 'my ' : s === 'We' ? 'our ' : 'their ');
      out.push(gap({ id: `l2-rout-${s}-${r.base}`, level: 2, skill: 'daily_routines', objective: 'Daily routines (I / we / they)', prompt: `${s} ___ ${restFixed}.`, options: [r.base, r.third, r.ing], answer: r.base, hint: 'With I / we / they the verb has no "s".', explanation: `${s} ${r.base} ${restFixed}.`, explanationPt: 'Com I, we e they o verbo fica sem "s".', structureId: `rout-base-${r.base}`, emoji: r.emoji }));
    });
  });
  ([['Are you happy?', 'Yes, I ___.', 'am', ['am', 'is', 'are']], ['Is he tall?', 'Yes, he ___.', 'is', ['am', 'is', 'are']], ['Are they ready?', 'Yes, they ___.', 'are', ['am', 'is', 'are']], ['Is your cat black?', 'No, it ___.', "isn't", ["isn't", "aren't", "am not"]]] as [string, string, string, string[]][]).forEach(([q, a, ans, opts], i) => out.push(gap({ id: `l2-dialog-${i}`, level: 2, skill: 'verb_to_be', objective: 'Answer with the verb to be', prompt: a, wiseLine: q, options: opts, answer: ans, hint: 'Look at the question: is / are / am.', explanation: `${q} ${a.replace('___', ans)}`, explanationPt: 'A resposta curta usa o mesmo verbo da pergunta.', structureId: 'be-short' })));
  VERBS.slice(0, 8).forEach(v => {
    out.push(gap({ id: `l2-aff-I-${v.base}`, level: 2, skill: 'present_affirmative', objective: 'Present Simple with I', prompt: `I ___ ${v.rest} every day.`, options: [v.base, v.third, v.ing], answer: v.base, hint: 'With "I" the verb has no "s".', explanation: `I ${v.base}.`, explanationPt: 'Com "I" o verbo fica na forma base.', structureId: `aff-base-${v.base}` }));
  });
  return out;
}

function level3(): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  VERBS.forEach(v => {
    ['He', 'She'].forEach(s => {
      out.push(gap({ id: `l3-3p-${s}-${v.base}`, level: 3, skill: 'third_person', objective: 'He / she + verb with s', prompt: `${s} ___ ${v.rest} every day.`, options: [v.base, v.third, v.ing], answer: v.third, hint: 'He / she / it → add "s" to the verb.', explanation: `${s} ${v.third}.`, explanationPt: 'Com he, she e it o verbo ganha "s" (ou "es").', structureId: `3p-${v.base}`, teacherPrompt: `Ask: "Who ${v.third} ${v.rest} in your family?"` }));
    });
  });
  NAMES_3P.forEach(([n], i) => {
    const v = VERBS[(i * 5) % VERBS.length];
    out.push(gap({ id: `l3-name-${n}`, level: 3, skill: 'third_person', objective: 'Names take the s too', prompt: `${n} ___ ${v.rest} on Saturday.`, options: [v.base, v.third, v.ing], answer: v.third, hint: `${n} = he or she.`, explanation: `${n} ${v.third}.`, explanationPt: `${n} é uma pessoa só: o verbo ganha "s".`, structureId: `3p-${v.base}` }));
  });
  ROUTINES.forEach(r => {
    ['He', 'She'].forEach(s => {
      const rest = r.rest.replace('my ', s === 'He' ? 'his ' : 'her ');
      out.push(gap({ id: `l3-rout-${s}-${r.base}`, level: 3, skill: 'daily_routines', objective: 'Routines in the third person', prompt: `${s} ___ ${rest}.`, options: [r.base, r.third], answer: r.third, hint: 'He / she → verb with s.', explanation: `${s} ${r.third} ${rest}.`, explanationPt: 'Rotina de outra pessoa: verbo com "s".', structureId: `rout-3p-${r.base}`, emoji: r.emoji }));
    });
  });
  CLOCKS.forEach((c, i) => {
    out.push(gap({ id: `l3-time-${i + 1}`, level: 3, skill: 'telling_time', objective: 'Tell the time (o’clock)', prompt: `${c} It's ___ o'clock.`, options: [HOURS[i], HOURS[(i + 2) % 12], HOURS[(i + 7) % 12]], answer: HOURS[i], hint: 'Look at the short hand.', explanation: `It's ${HOURS[i]} o'clock.`, explanationPt: `São ${i + 1} horas.`, structureId: 'time-oclock', emoji: c, accepted: [String(i + 1)] }));
  });
  ([['What does Leo do on Monday?', 'He ___ football.', 'plays', ['play', 'plays', 'playing']], ['What does Mia eat for breakfast?', 'She ___ cereal.', 'eats', ['eat', 'eats', 'eating']], ['Do you like pizza?', "No, I ___ like pizza.", "don't", ["don't", "doesn't", "isn't"]]] as [string, string, string, string[]][]).forEach(([q, a, ans, opts], i) => out.push(gap({ id: `l3-dialog-${i}`, level: 3, skill: i < 2 ? 'third_person' : 'present_negative', objective: 'Answer in a conversation', prompt: a, wiseLine: q, options: opts, answer: ans, hint: 'He / she → verb with s. I → no s.', explanation: `${q} ${a.replace('___', ans)}`, explanationPt: 'Responda pensando em quem faz a ação.', structureId: i < 2 ? '3p-dialog' : 'neg-dont' })));
  FOODS.forEach((f, i) => {
    out.push(gap({ id: `l3-like-${i}`, level: 3, skill: 'present_affirmative', objective: 'Likes', prompt: `My friend ___ ${f}.`, options: ['like', 'likes', 'liking'], answer: 'likes', hint: 'My friend = he or she.', explanation: `My friend likes ${f}.`, explanationPt: '"My friend" é uma pessoa: likes.', structureId: '3p-like' }));
    ['I', 'They'].forEach(s => out.push(gap({ id: `l3-neg-${s}-${i}`, level: 3, skill: 'present_negative', objective: "Negative with don't", prompt: `${s} ___ like ${f}.`, options: ["don't", "doesn't", "isn't"], answer: "don't", hint: "I / you / we / they → don't.", explanation: `${s} don't like ${f}.`, explanationPt: 'Com I, you, we e they o negativo é "don\'t".', structureId: 'neg-dont' })));
  });
  return out;
}

function level4(): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  FOODS.forEach((f, i) => {
    ['He', 'She'].forEach(s => out.push(gap({ id: `l4-neg-${s}-${i}`, level: 4, skill: 'present_negative', objective: "Negative with doesn't", prompt: `${s} ___ like ${f}.`, options: ["don't", "doesn't", "isn't"], answer: "doesn't", hint: "He / she / it → doesn't.", explanation: `${s} doesn't like ${f}.`, explanationPt: 'Com he, she e it o negativo é "doesn\'t".', structureId: 'neg-doesnt' })));
  });
  VERBS.slice(0, 10).forEach((v, i) => {
    const s = i % 2 ? 'he' : 'she';
    out.push(gap({ id: `l4-q-does-${v.base}`, level: 4, skill: 'present_questions', objective: 'Questions with does', prompt: `___ ${s} ${v.base} ${v.rest}?`, options: ['Do', 'Does', 'Is'], answer: 'Does', hint: 'He / she → Does …?', explanation: `Does ${s} ${v.base} ${v.rest}?`, explanationPt: 'Pergunta com he/she começa com "Does".', structureId: 'q-does' }));
    out.push(gap({ id: `l4-q-base-${v.base}`, level: 4, skill: 'present_questions', objective: 'After does, the verb has no s', prompt: `Does ${s} ___ ${v.rest} on Monday?`, options: [v.third, v.base, v.ing], answer: v.base, hint: 'After "does" the verb loses the s.', explanation: `Does ${s} ${v.base}?`, explanationPt: 'Depois de "does" o verbo volta à forma base.', structureId: 'q-does-base' }));
    out.push(gap({ id: `l4-q-do-${v.base}`, level: 4, skill: 'present_questions', objective: 'Questions with do', prompt: `___ you ${v.base} ${v.rest}?`, options: ['Do', 'Does', 'Are'], answer: 'Do', hint: 'You / we / they → Do …?', explanation: `Do you ${v.base} ${v.rest}?`, explanationPt: 'Pergunta com you/we/they começa com "Do".', structureId: 'q-do' }));
  });
  const shorts: [string, string, string, string[]][] = [
    ['Do you like pizza?', 'Yes, I ___.', 'do', ['do', 'does', 'am']],
    ['Does she like cats?', 'Yes, she ___.', 'does', ['do', 'does', 'is']],
    ['Does he play tennis?', 'No, he ___.', "doesn't", ["don't", "doesn't", "isn't"]],
    ['Do they swim?', 'No, they ___.', "don't", ["don't", "doesn't", "aren't"]],
    ['Is she happy?', 'Yes, she ___.', 'is', ['is', 'does', 'are']],
    ['Are you ready?', 'Yes, I ___.', 'am', ['am', 'do', 'is']],
    ['Do you have a pet?', 'Yes, I ___.', 'do', ['do', 'have', 'am']],
    ['Does your mom read books?', 'Yes, she ___.', 'does', ['do', 'does', 'reads']],
    ['Is it cold today?', 'No, it ___.', "isn't", ["isn't", "doesn't", "don't"]],
    ['Do we have English today?', 'Yes, we ___.', 'do', ['do', 'does', 'are']],
  ];
  shorts.forEach(([q, a, ans, opts], i) => out.push(gap({ id: `l4-short-${i}`, level: 4, skill: 'present_questions', objective: 'Short answers', prompt: a, wiseLine: q, options: opts, answer: ans, hint: 'Answer with the same helper word as the question.', explanation: `${q} ${a.replace('___', ans)}`, explanationPt: 'A resposta curta repete o auxiliar da pergunta.', structureId: 'short-answer' })));
  Object.entries(POSS_PRONOUN).forEach(([s, pron]) => ['pencil', 'ball'].forEach(t => {
    const adj = OBJ_PRONOUN_FOR[s].toLowerCase();
    const pool = Object.values(POSS_PRONOUN).filter(p => p !== pron);
    out.push(gap({ id: `l4-posspron-${s}-${t}`, level: 4, skill: 'possessive_pronouns', objective: 'Possessive pronouns', prompt: `This is ${adj} ${t}. It's ___.`, options: [pron, pool[t.length % pool.length], pool[(t.length + 2) % pool.length]], answer: pron, hint: 'my → mine · your → yours · his → his · her → hers · our → ours · their → theirs.', explanation: `It's ${pron}.`, explanationPt: 'O pronome possessivo substitui "possessivo + coisa".', structureId: `posspron-${s}` }));
  }));
  return out;
}

function level5(): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  NAMES_3P.forEach(([n, pro], i) => {
    const v = VERBS[(i * 3 + 1) % VERBS.length];
    out.push(gap({ id: `l5-detect-${n}`, level: 5, skill: 'present_questions', objective: 'Detective: find the right question', prompt: `What ___ ${n} do on Saturdays? ${pro} ${v.third} ${v.rest}.`, options: ['do', 'does', 'is'], answer: 'does', hint: `${n} = ${pro.toLowerCase()} → does.`, explanation: `What does ${n} do?`, explanationPt: 'Pergunta sobre uma pessoa: "What does … do?".', structureId: 'q-what-does' }));
    out.push(gap({ id: `l5-mix-${n}`, level: 5, skill: 'present_negative', objective: 'Mixed grammar', prompt: `${n} ${v.third} ${v.rest}, but ${pro.toLowerCase()} ___ like ${FOODS[i]}.`, options: ["don't", "doesn't", "isn't"], answer: "doesn't", hint: `${pro} → doesn't.`, explanation: `${pro} doesn't like ${FOODS[i]}.`, explanationPt: 'Negativo de he/she: doesn\'t.', structureId: 'neg-doesnt' }));
  });
  NAMES_3P.forEach(([n], i) => VERBS.slice(i, i + 3).forEach(v => out.push(gap({ id: `l5-q-${n}-${v.base}`, level: 5, skill: 'present_questions', objective: 'Ask about another person', prompt: `___ ${n} ${v.base} ${v.rest} after school?`, options: ['Do', 'Does', 'Is'], answer: 'Does', hint: `${n} = he or she → Does.`, explanation: `Does ${n} ${v.base} ${v.rest}?`, explanationPt: 'Pergunta sobre uma pessoa começa com "Does".', structureId: 'q-does-name', teacherPrompt: `Answer the question about ${n}, then ask the student a similar one.` }))));
  ['your friends', 'your parents', 'the kids'].forEach((who, i) => VERBS.slice(i * 2, i * 2 + 4).forEach(v => out.push(gap({ id: `l5-q-do-${i}-${v.base}`, level: 5, skill: 'present_questions', objective: 'Ask about many people', prompt: `___ ${who} ${v.base} ${v.rest} on Sundays?`, options: ['Do', 'Does', 'Are'], answer: 'Do', hint: 'Many people (they) → Do.', explanation: `Do ${who} ${v.base} ${v.rest}?`, explanationPt: 'Pergunta sobre várias pessoas começa com "Do".', structureId: 'q-do-they' }))));
  const cluesAndAnswers: [string, string, string[]][] = [
    ['My bag is red. Your bag is blue. The red bag is ___.', 'mine', ['mine', 'yours', 'his']],
    ['Tom has a dog. The dog is ___.', 'his', ['his', 'hers', 'ours']],
    ['Mia and Leo have a car. It is ___.', 'theirs', ['theirs', 'ours', 'hers']],
    ['Ana has a hat. The hat is ___.', 'hers', ['hers', 'his', 'mine']],
  ];
  cluesAndAnswers.forEach(([p, a, o], i) => out.push(gap({ id: `l5-posspron-${i}`, level: 5, skill: 'possessive_pronouns', objective: 'Problem-solving with possessives', prompt: p, options: o, answer: a, hint: 'Who owns it?', explanation: p.replace('___', a), explanationPt: 'Descubra de quem é a coisa.', structureId: 'posspron-mix' })));
  [['her', 'Sofia'], ['his', 'Ben'], ['their', 'the twins']].forEach(([p, who], i) => out.push(gap({ id: `l5-possadj-${i}`, level: 5, skill: 'possessive_adjectives', objective: 'Possessive adjectives in context', prompt: `${cap(who)} ${who === 'the twins' ? 'love' : 'loves'} ___ grandma.`, options: ['her', 'his', 'their'], answer: p, hint: 'Who loves the grandma?', explanation: `${cap(who)} loves ${p} grandma.`, explanationPt: 'O possessivo combina com a pessoa.', structureId: 'possadj-mix' })));
  return out;
}

// --- montar frase, histórias, fala e missões ---------------------------------

function buildsFrom(items: KidsChallenge[], level: KidsLevel, limit: number): KidsChallenge[] {
  return items.filter(c => c.kind === 'gap' && c.full && !c.wiseLine && !c.emoji && !c.full.slice(0, -1).includes('. ') && !c.full.slice(0, -1).includes(', ') && !c.full.slice(0, -1).includes('? '))
    .filter((_, i) => i % 3 === 0).slice(0, limit)
    .map(c => {
      const sentence = c.full!.trim();
      const words = sentence.replace(/[.?!]$/, '').split(' ');
      return { id: `${c.id}-build`, level, skill: 'sentence_construction' as SkillId, kind: 'build' as ChallengeKind, objective: 'Build the sentence', prompt: sentence, options: seededShuffle(words, c.id), answer: sentence, accepted: [], hint: `Start with "${words[0]}".`, explanation: sentence, explanationPt: c.explanationPt, seconds: 35, words, structureId: c.structureId, audioText: sentence };
    });
}

const STORIES: { level: KidsLevel; text: string; answers: string[]; options: string[][] }[] = [
  { level: 1, text: 'This is Tom. He ___ happy. I ___ happy too!', answers: ['is', 'am'], options: [['is', 'am'], ['am', 'is']] },
  { level: 1, text: 'Look! It ___ a cat. It ___ black.', answers: ['is', 'is'], options: [['am', 'is'], ['is', 'am']] },
  { level: 2, text: 'This is Mia. She ___ seven years old. ___ dog is brown.', answers: ['is', 'Her'], options: [['is', 'are', 'am'], ['Her', 'His', 'My']] },
  { level: 2, text: 'Today is Monday. Tomorrow is ___. We ___ happy!', answers: ['Tuesday', 'are'], options: [['Tuesday', 'Friday', 'Sunday'], ['are', 'is', 'am']] },
  { level: 3, text: 'This is Mia. She ___ chocolate. She ___ to school on Monday.', answers: ['likes', 'goes'], options: [['like', 'likes', 'liking'], ['go', 'goes', 'going']] },
  { level: 3, text: 'Leo ___ up at seven. He ___ breakfast at eight.', answers: ['gets', 'has'], options: [['get', 'gets'], ['have', 'has']] },
  { level: 4, text: '___ Ana like dogs? Yes, she ___. She ___ like spiders!', answers: ['Does', 'does', "doesn't"], options: [['Do', 'Does', 'Is'], ['do', 'does', 'is'], ["don't", "doesn't", "isn't"]] },
  { level: 4, text: 'This is my ball. It is ___. That ball is Tom’s. It is ___.', answers: ['mine', 'his'], options: [['mine', 'yours', 'hers'], ['his', 'hers', 'mine']] },
  { level: 5, text: 'Sofia ___ football on Saturdays. Her brother ___ play football. He ___ books.', answers: ['plays', "doesn't", 'reads'], options: [['play', 'plays', 'playing'], ["don't", "doesn't", "isn't"], ['read', 'reads', 'reading']] },
  { level: 5, text: 'What ___ Ben do after school? He ___ his homework and ___ TV.', answers: ['does', 'does', 'watches'], options: [['do', 'does', 'is'], ['do', 'does', 'did'], ['watch', 'watches', 'watching']] },
];

const SPEAK: Record<KidsLevel, string[]> = {
  1: ['What color is the sun? It’s …', 'How old are you? I am …', 'What is your favorite animal?', 'Are you happy today?', 'Count from one to five!', 'What color is your shirt?'],
  2: ['What day is today?', 'Who is your best friend? He / She is …', 'Is your bag big or small? My bag is …', 'What do you do in the morning? I …', 'Tell me three days of the week.', 'Do you have a pet? What color is it?'],
  3: ['What does your mom do every day?', 'What time do you get up?', 'What do you like to eat? I like …', 'What don’t you like? I don’t like …', 'What does your friend play?', 'Tell me your morning routine.'],
  4: ['Ask me a question with "Do you …?"', 'Does your dad like pizza?', 'Ask me a question with "Does she …?"', 'Is this pencil yours or mine?', 'What doesn’t your friend like?', 'Do you play video games? Answer with a short answer.'],
  5: ['What does your friend do on Saturdays?', 'Describe your best day of the week.', 'Ask me three questions about my weekend.', 'What does your family do on Sundays?', 'Tell me one thing you do and one thing you don’t do.', 'Who has the biggest bag? Is it yours or mine?'],
};

const MISSIONS: { mission: TeacherMissionType; prompt: string; teacherPrompt: string; minLevel: KidsLevel }[] = [
  { mission: 'ask_teacher', prompt: 'Ask your teacher: "What is your favorite color?"', teacherPrompt: 'Answer in English and ask it back.', minLevel: 1 },
  { mission: 'teacher_clue', prompt: 'Listen to your teacher and find the picture!', teacherPrompt: 'Describe one of the pictures: "It is small. It is green. It jumps."', minLevel: 1 },
  { mission: 'describe_image', prompt: 'Look at the picture. Tell your teacher what you see!', teacherPrompt: 'Help with "I see a …" / "It is …".', minLevel: 1 },
  { mission: 'teacher_mistake', prompt: 'Your teacher will say a sentence with a mistake. Can you fix it?', teacherPrompt: 'Read: "She go to school every day." (correct: goes)', minLevel: 3 },
  { mission: 'teacher_mistake', prompt: 'Find the teacher’s mistake!', teacherPrompt: 'Read: "He don’t like pizza." (correct: doesn’t)', minLevel: 4 },
  { mission: 'teacher_mistake', prompt: 'Oops! Your teacher made a mistake. Fix it!', teacherPrompt: 'Read: "I is happy." (correct: am)', minLevel: 1 },
  { mission: 'ask_teacher', prompt: 'Ask your teacher: "Do you like pizza?"', teacherPrompt: 'Answer with a short answer: "Yes, I do." / "No, I don’t."', minLevel: 3 },
  { mission: 'ask_teacher', prompt: 'Ask your teacher: "What time do you get up?"', teacherPrompt: 'Answer: "I get up at …".', minLevel: 3 },
  { mission: 'explain_puzzle', prompt: 'Tell your teacher how you solved the last puzzle.', teacherPrompt: 'Accept simple English: "I choose … because …". Portuguese help is OK.', minLevel: 2 },
  { mission: 'create_sentence', prompt: 'Make a sentence with the magic word!', teacherPrompt: 'Help the student say a full sentence with the word on the screen.', minLevel: 2 },
  { mission: 'ask_teacher', prompt: 'Ask your teacher: "What does your friend do on Saturdays?"', teacherPrompt: 'Answer with a full sentence and ask it back.', minLevel: 5 },
  { mission: 'teacher_clue', prompt: 'Your teacher is thinking of an animal. Ask "Is it big?" "Is it brown?"', teacherPrompt: 'Answer only "Yes, it is." / "No, it isn’t." until the student guesses.', minLevel: 2 },
];

function extras(byLevel: Record<KidsLevel, KidsChallenge[]>): KidsChallenge[] {
  const out: KidsChallenge[] = [];
  ([1, 2, 3, 4, 5] as KidsLevel[]).forEach(level => {
    out.push(...buildsFrom(byLevel[level], level, level === 1 ? 6 : 10));
    SPEAK[level].forEach((p, i) => out.push({ id: `l${level}-speak-${i}`, level, skill: 'speaking', kind: 'speak', objective: 'Answer aloud with a full sentence', prompt: p, options: [], answer: '', accepted: [], hint: 'Start with "I …" or "He / She …".', explanation: 'Great speaking!', explanationPt: 'Responder em voz alta, com o professor ouvindo.', seconds: 60, audioText: p.replace(/…/g, ''), teacherPrompt: 'Listen and confirm. Help with one word if needed.' }));
    MISSIONS.filter(m => m.minLevel <= level).forEach((m, i) => out.push({ id: `l${level}-mission-${i}`, level, skill: 'speaking', kind: 'teacher', mission: m.mission, objective: 'Teacher–student mission', prompt: m.prompt, options: [], answer: '', accepted: [], hint: 'Your teacher can help!', explanation: 'Team work!', explanationPt: 'Missão em dupla com o professor.', seconds: 90, teacherPrompt: m.teacherPrompt }));
  });
  STORIES.forEach((s, i) => out.push({ id: `story-${i}`, level: s.level, skill: s.level >= 3 ? 'third_person' : 'verb_to_be', kind: 'story', objective: 'Complete the story', prompt: s.text, options: [], answer: s.answers.join(' '), answers: s.answers, storyOptions: s.options.map((o, j) => seededShuffle(o, `story-${i}-${j}`)), accepted: [], hint: 'Read the whole story first.', explanation: s.answers.reduce((t, a) => t.replace('___', a), s.text), explanationPt: 'Leia a história inteira antes de completar.', seconds: 60, audioText: s.answers.reduce((t, a) => t.replace('___', a), s.text) }));
  return out;
}

let cache: KidsChallenge[] | null = null;

/** Todos os desafios (gerados uma vez). */
export function allChallenges(): KidsChallenge[] {
  if (cache) return cache;
  const byLevel: Record<KidsLevel, KidsChallenge[]> = { 1: level1(), 2: level2(), 3: level3(), 4: level4(), 5: level5() };
  const base = [...byLevel[1], ...byLevel[2], ...byLevel[3], ...byLevel[4], ...byLevel[5], ...extras(byLevel)];
  cache = [...base.map(c => (c.topic ? c : { ...c, topic: inferTopic(c) })), ...topicChallenges()];
  return cache;
}

/** Normaliza resposta digitada: caixa, pontuação e apóstrofos curvos não contam. */
export function normalizeAnswer(text: string): string {
  return text.toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:"]/g, '').replace(/\s+/g, ' ').trim();
}

export function isAcceptedAnswer(challenge: Pick<KidsChallenge, 'answer' | 'accepted'>, typed: string): boolean {
  const t = normalizeAnswer(typed);
  return [challenge.answer, ...challenge.accepted].some(a => normalizeAnswer(a) === t);
}
