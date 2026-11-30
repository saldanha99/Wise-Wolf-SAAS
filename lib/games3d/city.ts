// Missão na Cidade (Teens, A1/A2): o aluno anda por uma praça em 3D, fala com
// moradores (cada um com voz própria), escolhe a resposta certa — ouvindo cada
// opção — e o morador manda para o próximo lugar. Regra pura (teste em
// `city.test.ts`): as opções erradas são frases que NÃO respondem à pergunta
// (não são só "menos educadas"), para o gabarito ser único.

import type { SkillId } from '../kids/content';
import { seededShuffle } from '../kids/content';
import type { GameVoice, VoiceLine } from './voice';

export type CityStage = 'A1' | 'A2';

export type PlaceId = 'bakery' | 'fruit_stand' | 'bus_stop' | 'park' | 'library' | 'cafe' | 'pharmacy' | 'school';

export interface Place {
  id: PlaceId;
  en: string;
  pt: string;
  /** Centro do prédio/ponto. */
  pos: [number, number];
  /** Tamanho do prédio (0 = ponto aberto, sem colisão). */
  size: [number, number];
  color: string;
  roof: string;
  /** Onde o morador fica (na frente). */
  npcPos: [number, number];
}

export const CITY_HALF = 22;

export const PLACES: Place[] = [
  { id: 'bakery', en: 'bakery', pt: 'padaria', pos: [-12, -12], size: [6, 5], color: '#f6c48f', roof: '#c2410c', npcPos: [-12, -8.6] },
  { id: 'library', en: 'library', pt: 'biblioteca', pos: [0, -14], size: [8, 5], color: '#c7d2fe', roof: '#3730a3', npcPos: [0, -10.6] },
  { id: 'cafe', en: 'café', pt: 'café', pos: [12, -12], size: [6, 5], color: '#fde68a', roof: '#92400e', npcPos: [12, -8.6] },
  { id: 'pharmacy', en: 'pharmacy', pt: 'farmácia', pos: [-14, 2], size: [5, 6], color: '#bbf7d0', roof: '#15803d', npcPos: [-10.6, 2] },
  { id: 'school', en: 'school', pt: 'escola', pos: [14, 2], size: [6, 7], color: '#fecaca', roof: '#b91c1c', npcPos: [10.4, 2] },
  { id: 'fruit_stand', en: 'fruit stand', pt: 'banca de frutas', pos: [-8, 12], size: [0, 0], color: '#fb923c', roof: '#16a34a', npcPos: [-8, 10.6] },
  { id: 'bus_stop', en: 'bus stop', pt: 'ponto de ônibus', pos: [8, 13], size: [0, 0], color: '#60a5fa', roof: '#1e3a8a', npcPos: [8, 11.4] },
  { id: 'park', en: 'park', pt: 'parque', pos: [0, 4], size: [0, 0], color: '#86efac', roof: '#166534', npcPos: [0, 6.2] },
];

export const placeById = (id: PlaceId) => PLACES.find(p => p.id === id)!;

export interface Npc {
  id: string;
  name: string;
  role: string;
  rolePt: string;
  voice: GameVoice;
  shirt: string;
  skin: string;
  hair: string;
}

export const NPCS: Record<string, Npc> = {
  maya: { id: 'maya', name: 'Maya', role: 'baker', rolePt: 'padeira', voice: 'coral', shirt: '#f97316', skin: '#8d5524', hair: '#1f1300' },
  leo: { id: 'leo', name: 'Leo', role: 'fruit seller', rolePt: 'vendedor de frutas', voice: 'ash', shirt: '#16a34a', skin: '#f1c27d', hair: '#4a2c0a' },
  nina: { id: 'nina', name: 'Nina', role: 'student', rolePt: 'estudante', voice: 'marin', shirt: '#8b5cf6', skin: '#c68642', hair: '#2b1b0e' },
  sam: { id: 'sam', name: 'Sam', role: 'commuter', rolePt: 'passageiro no ponto', voice: 'sage', shirt: '#0ea5e9', skin: '#e0ac69', hair: '#111827' },
  ruth: { id: 'ruth', name: 'Ruth', role: 'librarian', rolePt: 'bibliotecária', voice: 'coral', shirt: '#4f46e5', skin: '#ffdbac', hair: '#9ca3af' },
  ben: { id: 'ben', name: 'Ben', role: 'waiter', rolePt: 'garçom', voice: 'ash', shirt: '#111827', skin: '#8d5524', hair: '#000000' },
  ana: { id: 'ana', name: 'Ana', role: 'pharmacist', rolePt: 'farmacêutica', voice: 'marin', shirt: '#ffffff', skin: '#f1c27d', hair: '#7c2d12' },
  tom: { id: 'tom', name: 'Mr. Tom', role: 'teacher', rolePt: 'professor', voice: 'sage', shirt: '#dc2626', skin: '#e0ac69', hair: '#374151' },
};

export interface CityOption {
  text: string;
  /** Por que está errada (pt) — só nas erradas. */
  whyPt?: string;
}

export interface CityStep {
  id: string;
  npc: string;
  place: PlaceId;
  /** O que o morador diz (com a voz dele). */
  line: string;
  linePt: string;
  /** Opções: a primeira é a certa (embaralhadas na tela). */
  options: [CityOption, CityOption, CityOption];
  /** Resposta do morador depois do acerto: leva ao próximo lugar. */
  reply: string;
  replyPt: string;
  skill: SkillId;
  /** Objetivo mostrado no topo antes de falar com ele. */
  goalPt: string;
}

export interface CityMission {
  id: string;
  stage: CityStage;
  title: string;
  titlePt: string;
  introPt: string;
  intro: string;
  steps: CityStep[];
  outro: string;
  outroPt: string;
}

export const MISSIONS: CityMission[] = [
  {
    id: 'picnic', stage: 'A1', title: 'Picnic Day', titlePt: 'Dia de piquenique',
    intro: 'Your friend Nina is waiting in the park. Get food for the picnic!',
    introPt: 'Sua amiga Nina espera no parque. Compre a comida do piquenique!',
    outro: 'Mission complete! Great picnic!', outroPt: 'Missão cumprida! Que piquenique!',
    steps: [
      {
        id: 'picnic-1', npc: 'maya', place: 'bakery', skill: 'speaking', goalPt: 'Vá à padaria (bakery) e fale com a Maya.',
        line: 'Good morning! What would you like?', linePt: 'Bom dia! O que você gostaria?',
        options: [
          { text: 'Two sandwiches, please.' },
          { text: "I'm fourteen years old.", whyPt: 'Ela perguntou o que você quer, não a sua idade.' },
          { text: "It's Monday.", whyPt: 'Isso diz o dia da semana; ela perguntou o que você quer comprar.' },
        ],
        reply: 'Here you are! Now get some fruit at the fruit stand.', replyPt: 'Aqui está! Agora compre frutas na banca de frutas.',
      },
      {
        id: 'picnic-2', npc: 'leo', place: 'fruit_stand', skill: 'vocabulary', goalPt: 'Ache a banca de frutas (fruit stand) e fale com o Leo.',
        line: 'Hi! How many apples do you want?', linePt: 'Oi! Quantas maçãs você quer?',
        options: [
          { text: 'Three apples, please.' },
          { text: 'They are red.', whyPt: '"How many" pede quantidade (um número), não a cor.' },
          { text: 'Yes, I do.', whyPt: '"How many" não se responde com sim ou não: diga quantas.' },
        ],
        reply: 'Three apples. Here! Is the bus late? Ask at the bus stop.', replyPt: 'Três maçãs. Toma! O ônibus atrasou? Pergunte no ponto de ônibus.',
      },
      {
        id: 'picnic-3', npc: 'sam', place: 'bus_stop', skill: 'telling_time', goalPt: 'Vá ao ponto de ônibus (bus stop) e fale com o Sam.',
        line: 'Excuse me, what time is it?', linePt: 'Com licença, que horas são?',
        options: [
          { text: "It's ten o'clock." },
          { text: "It's sunny.", whyPt: 'Isso fala do tempo (clima); "what time" pergunta as horas.' },
          { text: "I'm fine, thanks.", whyPt: 'Isso responde "How are you?", não "What time is it?".' },
        ],
        reply: 'Thank you! Your friend is in the park, near the fountain.', replyPt: 'Obrigado! Sua amiga está no parque, perto da fonte.',
      },
      {
        id: 'picnic-4', npc: 'nina', place: 'park', skill: 'present_questions', goalPt: 'Encontre a Nina no parque (park).',
        line: 'Hi! Do you have the sandwiches?', linePt: 'Oi! Você trouxe os sanduíches?',
        options: [
          { text: 'Yes, I do. Here they are!' },
          { text: "Yes, I am.", whyPt: 'Pergunta com "Do you…?" se responde com "Yes, I do", não "I am".' },
          { text: "No, she doesn't.", whyPt: 'Ela perguntou de VOCÊ (you): a resposta é "I", não "she".' },
        ],
        reply: "Yummy! Let's eat!", replyPt: 'Que delícia! Vamos comer!',
      },
    ],
  },
  {
    id: 'lost-phone', stage: 'A2', title: 'The Lost Phone', titlePt: 'O celular perdido',
    intro: "Oh no! You lost your phone yesterday. Ask people around town.",
    introPt: 'Ah, não! Você perdeu o celular ontem. Pergunte para as pessoas da cidade.',
    outro: 'You found your phone! Mission complete!', outroPt: 'Você achou o celular! Missão cumprida!',
    steps: [
      {
        id: 'phone-1', npc: 'ben', place: 'cafe', skill: 'present_questions', goalPt: 'Vá ao café e fale com o Ben.',
        line: 'Hi there! Can I help you?', linePt: 'Olá! Posso ajudar?',
        options: [
          { text: 'Yes, please. I lost my phone. Did you see it?' },
          { text: 'Yes, I can swim.', whyPt: '"Can I help you?" é oferta de ajuda; não é sobre o que você sabe fazer.' },
          { text: "No, I can't help you.", whyPt: 'Ele está oferecendo ajuda a VOCÊ; diga o que aconteceu (I lost my phone).' },
        ],
        reply: "Sorry, I didn't see it. You were at the library yesterday, right?", replyPt: 'Desculpe, não vi. Você estava na biblioteca ontem, certo?',
      },
      {
        id: 'phone-2', npc: 'ruth', place: 'library', skill: 'listening', goalPt: 'Vá à biblioteca (library) e fale com a Ruth.',
        line: 'Hello. What did you do here yesterday?', linePt: 'Olá. O que você fez aqui ontem?',
        options: [
          { text: 'I read a book and did my homework.' },
          { text: 'I am reading a book now.', whyPt: 'Ela perguntou sobre ONTEM (did): use o passado, "I read", não "I am reading".' },
          { text: "I'm going to read tomorrow.", whyPt: 'Isso é futuro; a pergunta é sobre ontem.' },
        ],
        reply: "I see. A student found a phone. Ask Mr. Tom at the school.", replyPt: 'Entendi. Um aluno achou um celular. Pergunte ao Mr. Tom na escola.',
      },
      {
        id: 'phone-3', npc: 'tom', place: 'school', skill: 'possessive_pronouns', goalPt: 'Vá à escola (school) e fale com o Mr. Tom.',
        line: 'We have a black phone and a blue phone. Which one is yours?', linePt: 'Temos um celular preto e um azul. Qual é o seu?',
        options: [
          { text: 'The blue one is mine.' },
          { text: 'The blue one is my.', whyPt: '"My" precisa de um substantivo depois (my phone). Sozinho, é "mine".' },
          { text: 'Yes, it is yours.', whyPt: 'Ele perguntou QUAL; e "yours" seria o dele, não o seu.' },
        ],
        reply: "Here it is! The battery is dead. The pharmacy sells chargers.", replyPt: 'Aqui está! A bateria acabou. A farmácia vende carregadores.',
      },
      {
        id: 'phone-4', npc: 'ana', place: 'pharmacy', skill: 'sentence_construction', goalPt: 'Vá à farmácia (pharmacy) e fale com a Ana.',
        line: 'Good afternoon! How can I help you?', linePt: 'Boa tarde! Como posso ajudar?',
        options: [
          { text: "I'd like a phone charger, please." },
          { text: 'I like phone charger.', whyPt: '"I like" é gostar; para pedir, use "I\'d like" (eu gostaria) e "a" antes do objeto.' },
          { text: 'How much are you?', whyPt: 'Isso pergunta o preço de uma pessoa! Pergunte "How much is it?".' },
        ],
        reply: "Here you are. That's eight dollars. Have a nice day!", replyPt: 'Aqui está. São oito dólares. Tenha um bom dia!',
      },
    ],
  },
];

export function missionFor(stage: CityStage): CityMission {
  return MISSIONS.find(m => m.stage === stage) ?? MISSIONS[0];
}

/** Ordem das opções na tela: determinística e a certa nunca sempre na mesma posição. */
export function shuffledOptions(step: CityStep, seed: string): Array<CityOption & { correct: boolean }> {
  const tagged = step.options.map((o, i) => ({ ...o, correct: i === 0 }));
  return seededShuffle(tagged, `${seed}:${step.id}`);
}

export interface CityAnswer {
  correct: boolean;
  /** Fala do morador depois da escolha. */
  line: VoiceLine;
  pt: string;
}

export function judgeCityAnswer(step: CityStep, optionText: string): CityAnswer {
  const npc = NPCS[step.npc];
  const opt = step.options.find(o => o.text === optionText);
  if (opt && opt === step.options[0]) {
    return { correct: true, line: { text: step.reply, voice: npc.voice }, pt: step.replyPt };
  }
  return {
    correct: false,
    line: { text: retryLine(step), voice: npc.voice },
    pt: opt?.whyPt ?? 'Essa frase não responde à pergunta. Ouça de novo.',
  };
}

export function retryLine(step: CityStep): string {
  return `Sorry? ${step.line.replace(/^(Hi there!|Hi!|Hello\.|Good morning!|Good afternoon!)\s*/, '')}`;
}

export const npcLine = (step: CityStep): VoiceLine => ({ text: step.line, voice: NPCS[step.npc].voice });
export const optionLine = (o: CityOption): VoiceLine => ({ text: o.text, voice: 'cedar' });

export const notNowLine = (voice: GameVoice): VoiceLine => ({ text: 'Hi! Not now, sorry.', voice });
export const goToLine = (place: PlaceId): VoiceLine => ({ text: `Go to the ${placeById(place).en}.`, voice: 'cedar' });

/** Distância em que o morador "escuta" o jogador. */
export const TALK_RADIUS = 2.6;

export function allCityLines(): VoiceLine[] {
  const lines: VoiceLine[] = [];
  for (const m of MISSIONS) {
    lines.push({ text: m.intro, voice: 'cedar' }, { text: m.outro, voice: 'cedar' });
    for (const s of m.steps) {
      const v = NPCS[s.npc].voice;
      lines.push({ text: s.line, voice: v }, { text: s.reply, voice: v }, { text: retryLine(s), voice: v });
      for (const o of s.options) lines.push(optionLine(o));
    }
  }
  for (const n of Object.values(NPCS)) lines.push(notNowLine(n.voice));
  for (const p of PLACES) lines.push(goToLine(p.id));
  const seen = new Set<string>();
  return lines.filter(l => {
    const k = `${l.voice}|${l.text}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}
