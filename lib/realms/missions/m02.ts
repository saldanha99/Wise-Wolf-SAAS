// M02 · The Gate Card / O cartão do portão.
// Fonte: /data/OpenBot/Shared/wisewolf/rpg-revisao/02-curriculo-e-roteiros.md (direção pedagógica, 02/12/2026).
// Prova de saída: montar "How old are you?" e responder com a idade do cartão do personagem, 2/2 (Q1, Q2).
// O avatar recebe um cartão de idade FICTÍCIO (6–9): a criança nunca diz a própria idade.
// Textos marcados com [DEV] não estão no roteiro e esperam a revisão do Conteúdo Pedagógico.
import type { MissionDef } from './types';
import { PORTRAITS } from '../portraits';

const card = (n: number, word: string) => ({ id: String(n), label: { en: word, pt: String(n) }, icon: `🪪 ${n}` });

export const M02: MissionDef = {
  id: 'M02',
  giver: 'kai',
  region: 'gate',
  ageCard: true,
  startGoTo: { en: 'Go to the gate.', pt: 'Vá até o portão.' },
  title: { en: 'The Gate Card', pt: 'O cartão do portão' },
  objective: {
    en: 'Ask “How old are you?” and answer with the age on your card.',
    pt: 'Pergunte “How old are you?” e responda com a idade do seu cartão.',
  },
  steps: [
    {
      id: 'L1', npc: 'kai',
      says: { en: 'Listen to Kai.', pt: 'Ouça o Kai.' },
      instruction: { en: 'Tap the right card.', pt: 'Toque no cartão certo.' },
      activity: {
        kind: 'choose',
        listen: { who: 'kai', line: { en: 'I am seven years old.', pt: 'Eu tenho sete anos.' } },
        options: [card(6, 'six'), card(7, 'seven'), card(8, 'eight')],
        answer: '7',
        readInstead: true,
      },
      right: { en: 'Yes! Kai is seven years old.', pt: 'Isso! O Kai tem sete anos.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'kai',
      instruction: { en: 'Find nine.', pt: 'Encontre o nove.' },
      activity: { kind: 'choose', options: [card(8, 'eight'), card(9, 'nine'), card(6, 'six')], answer: '9' },
      right: { en: 'That’s nine.', pt: 'Esse é o nove.' }, // [DEV]
      wrong: { en: 'Look for nine.', pt: 'Procure o nove.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'kai', output: true,
      instruction: { en: 'Repeat: How old are you?', pt: 'Repita: Quantos anos você tem?' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'How old are you?', pt: 'Quantos anos você tem?' },
        tiles: ['How', 'old', 'are', 'you'],
        targets: [['how', 'old', 'are', 'you']],
        hints: [{ startsNotWith: ['how', 'old'], feedback: { en: 'Start with ‘How old’.', pt: 'Comece com ‘How old’.' } }], // [DEV]
      },
      right: { en: 'Great question!', pt: 'Ótima pergunta!' }, // [DEV]
    },
    {
      id: 'R2', npc: 'kai', output: true,
      instruction: { en: 'Repeat: I am seven years old.', pt: 'Repita: Eu tenho sete anos.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'I am seven years old.', pt: 'Eu tenho sete anos.' },
        tiles: ['I', 'am', 'seven', 'years', 'old'],
        targets: [['i', 'am', 'seven', 'years', 'old']],
        hints: [{ before: ['am', 'seven'], feedback: { en: 'Say ‘I am’ before the number.', pt: 'Diga ‘I am’ antes do número.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'kai', output: true,
      instruction: { en: 'Finish Kai’s answer.', pt: 'Complete a resposta do Kai.' },
      activity: { kind: 'gap', before: 'I', after: 'seven years old.', options: ['am', 'is', 'are'], answer: 'am', wrong: { en: 'Use ‘am’ after ‘I’.', pt: 'Use ‘am’ depois de ‘I’.' } },
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'kai', output: true,
      says: { en: 'Use the age on your card.', pt: 'Use a idade do seu cartão.' },
      instruction: { en: 'Build your answer.', pt: 'Monte a sua resposta.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'I am {age} years old.', pt: 'Eu tenho {age} anos.' },
        tiles: ['I', 'am', '{age}', 'years', 'old', 'is'],
        targets: [['i', 'am', '{age}', 'years', 'old']],
        hints: [
          { missing: '{age}', feedback: { en: 'Check your card.', pt: 'Confira seu cartão.' } },
          { before: ['am', '{age}'], feedback: { en: 'Use ‘am’ after ‘I’.', pt: 'Use ‘am’ depois de ‘I’.' } },
        ],
      },
      right: { en: 'Now ask Hana.', pt: 'Agora pergunte à Hana.' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'hana', output: true,
      goTo: { en: 'Ask Hana her age.', pt: 'Pergunte a idade da Hana.' },
      says: { en: 'Hi! Ask me a question.', pt: 'Oi! Me faça uma pergunta.' }, // [DEV]
      instruction: { en: 'Ask Hana her age.', pt: 'Pergunte a idade da Hana.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'How old are you?', pt: 'Quantos anos você tem?' },
        tiles: ['How', 'old', 'are', 'you', 'is', 'your'],
        targets: [['how', 'old', 'are', 'you']],
        hints: [{ startsNotWith: ['how', 'old'], feedback: { en: 'Start with ‘How old’.', pt: 'Comece com ‘How old’.' } }], // [DEV]
      },
      right: { en: 'I am eight years old.', pt: 'Eu tenho oito anos.' },
      variants: [
        { npc: 'hana', says: { en: 'Hi! Ask me a question.', pt: 'Oi! Me faça uma pergunta.' } },
        { npc: 'momo', says: { en: 'Hello! Ask me a question.', pt: 'Olá! Me faça uma pergunta.' } },
      ],
    },
    {
      id: 'Q2', npc: 'kai', output: true,
      goTo: { en: 'Go to the gate.', pt: 'Vá até o portão.' },
      says: { en: 'How old are you?', pt: 'Quantos anos você tem?' },
      instruction: { en: 'Check your card.', pt: 'Confira seu cartão.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'I am {age} years old.', pt: 'Eu tenho {age} anos.' },
        tiles: ['I', 'am', '{age}', 'years', 'old', 'is', 'you'],
        targets: [['i', 'am', '{age}', 'years', 'old']],
        alsoValid: [{ tokens: ['i', 'am', '{age}'], feedback: { en: 'Good! Now say the whole sentence: I am … years old.', pt: 'Boa! Agora diga a frase inteira: I am … years old.' } }], // [DEV]
        hints: [
          { missing: '{age}', feedback: { en: 'Check your card.', pt: 'Confira seu cartão.' } },
          { missing: 'years', feedback: { en: 'Add ‘years old’.', pt: 'Acrescente ‘years old’.' } }, // [DEV]
        ],
      },
      right: { en: 'The gate is open!', pt: 'O portão abriu!' },
      variants: [
        { npc: 'kai', says: { en: 'How old are you?', pt: 'Quantos anos você tem?' } },
        { npc: 'rowan', says: { en: 'How old are you?', pt: 'Quantos anos você tem?' } },
      ],
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2'],
  independent: ['Q1', 'Q2'],
  reward: { coins: 5 },
  closing: [
    { who: 'kai', line: { en: 'The gate is open!', pt: 'O portão abriu!' } },
    { who: 'WISE', line: { en: 'Great job! Let’s explore.', pt: 'Muito bem! Vamos explorar.' } }, // [DEV]
  ],
  next: { npc: 'kai', instruction: { en: 'Talk to Kai. Meet his friends.', pt: 'Fale com o Kai. Conheça os amigos dele.' } }, // [DEV]
};

export const M02_PORTRAIT = PORTRAITS.kai;
