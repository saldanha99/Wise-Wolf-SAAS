// M03 · Friends in the Valley / Amigos no vale.
// Fonte: rpg-revisao/02-curriculo-e-roteiros.md (direção pedagógica, 02/12/2026).
// Prova de saída: descrever duas pessoas novas com "She is…" e "He is…", uma de cada, 2/2 (Q1, Q2), sem ajuda.
// Pronomes: os informados no cartão de cada personagem (Aya, Mei: she; Kai, Kenji: he). [DEV] = fora do roteiro.
import type { MissionDef } from './types';
import { IMG, nameCard, opt } from './options';

const pronounHint = { missing: 'is', feedback: { en: 'Use ‘is’ after ‘she’ or ‘he’.', pt: 'Use ‘is’ depois de ‘she’ ou ‘he’.' } }; // [DEV]
const nameCardHint = { en: 'Look at the name card. Try again.', pt: 'Olhe o cartão de nome. Tente de novo.' };

export const M03: MissionDef = {
  id: 'M03',
  giver: 'kai',
  region: 'gate',
  title: { en: 'Friends in the Valley', pt: 'Amigos no vale' },
  objective: {
    en: 'Say who people are with “She is…” and “He is…”.',
    pt: 'Diga quem as pessoas são com “She is…” e “He is…”.',
  },
  steps: [
    {
      id: 'L1', npc: 'kai',
      says: { en: 'Listen and tap the right person.', pt: 'Ouça e toque na pessoa certa.' },
      instruction: { en: 'Tap the right person.', pt: 'Toque na pessoa certa.' },
      activity: {
        kind: 'choose',
        listen: { who: 'kai', line: { en: 'She is my sister.', pt: 'Ela é minha irmã.' } },
        options: [opt('aya', 'Aya', 'Aya', '👧', IMG.aya), opt('kenji', 'Kenji', 'Kenji', '🎣', IMG.kenji), opt('momo', 'Momo', 'Momo', '🐻', IMG.momo)],
        answer: 'aya',
        readInstead: true,
      },
      right: { en: 'Yes! Aya is Kai’s sister.', pt: 'Isso! A Aya é irmã do Kai.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'kai',
      instruction: { en: 'Find the blue hat.', pt: 'Encontre o chapéu azul.' },
      activity: { kind: 'choose', options: [opt('bag', 'yellow bag', 'bolsa amarela', '👜'), opt('hat', 'blue hat', 'chapéu azul', '🧢'), opt('redhat', 'red hat', 'chapéu vermelho', '👒')], answer: 'hat' },
      right: { en: 'That’s the blue hat.', pt: 'Esse é o chapéu azul.' }, // [DEV]
      wrong: { en: 'Look for the blue hat.', pt: 'Procure o chapéu azul.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'kai', output: true, picture: nameCard(IMG.aya, 'Aya'),
      instruction: { en: 'Repeat: She is Aya.', pt: 'Repita: Ela é a Aya.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'She is Aya.', pt: 'Ela é a Aya.' },
        tiles: ['She', 'is', 'Aya'],
        targets: [['she', 'is', 'aya']],
        hints: [{ startsNotWith: ['she'], feedback: { en: 'Start with ‘She’.', pt: 'Comece com ‘She’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'kai', output: true, picture: nameCard(IMG.kai, 'Kai'),
      instruction: { en: 'Repeat: He is Kai.', pt: 'Repita: Ele é o Kai.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'He is Kai.', pt: 'Ele é o Kai.' },
        tiles: ['He', 'is', 'Kai'],
        targets: [['he', 'is', 'kai']],
        hints: [{ startsNotWith: ['he'], feedback: { en: 'Start with ‘He’.', pt: 'Comece com ‘He’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'kai', output: true, picture: nameCard(IMG.aya, 'Aya'),
      instruction: { en: 'Finish the sentence about Aya.', pt: 'Complete a frase sobre a Aya.' },
      activity: { kind: 'gap', before: 'She', after: 'Aya.', options: ['is', 'am', 'are'], answer: 'is', wrong: { en: 'Use ‘is’ after ‘She’.', pt: 'Use ‘is’ depois de ‘She’.' } },
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'kai', output: true, speaker: 'WISE', picture: nameCard(IMG.kai, 'Kai'),
      instruction: { en: 'Tell WISE who Kai is.', pt: 'Diga ao WISE quem é o Kai.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'He is Kai.', pt: 'Ele é o Kai.' },
        tiles: ['He', 'She', 'is', 'Kai'],
        targets: [['he', 'is', 'kai']],
        hints: [{ startsNotWith: ['he'], feedback: nameCardHint }, pronounHint],
      },
      right: { en: 'Now meet our friends.', pt: 'Agora conheça nossos amigos.' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'aya', output: true, speaker: 'WISE', picture: nameCard(IMG.mei, 'Mei · she'),
      goTo: { en: 'Talk to Aya.', pt: 'Fale com a Aya.' },
      says: { en: 'Who is she?', pt: 'Quem é ela?' },
      instruction: { en: 'Look at the name card.', pt: 'Olhe o cartão de nome.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'She is Mei.', pt: 'Ela é a Mei.' },
        tiles: ['She', 'He', 'is', 'Mei', 'are'],
        targets: [['she', 'is', 'mei']],
        hints: [{ startsNotWith: ['she'], feedback: nameCardHint }, pronounHint],
      },
      right: { en: 'Yes! She is Mei.', pt: 'Isso! Ela é a Mei.' }, // [DEV]
    },
    {
      id: 'Q2', npc: 'aya', output: true, speaker: 'WISE', picture: nameCard(IMG.kenji, 'Kenji · he'),
      says: { en: 'Who is he?', pt: 'Quem é ele?' },
      instruction: { en: 'Look at the name card.', pt: 'Olhe o cartão de nome.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'He is Kenji.', pt: 'Ele é o Kenji.' },
        tiles: ['He', 'She', 'is', 'Kenji', 'am'],
        targets: [['he', 'is', 'kenji']],
        hints: [{ startsNotWith: ['he'], feedback: nameCardHint }, pronounHint],
      },
      right: { en: 'These are our friends!', pt: 'Estes são nossos amigos!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2'],
  independent: ['Q1', 'Q2'],
  reward: { coins: 5 },
  closing: [
    { who: 'aya', line: { en: 'These are our friends!', pt: 'Estes são nossos amigos!' } },
    { who: 'WISE', line: { en: 'The river path is open.', pt: 'A trilha do rio abriu.' } }, // [DEV]
  ],
  next: { npc: 'kenji', instruction: { en: 'Go to the river. Talk to Kenji.', pt: 'Vá até o rio. Fale com o Kenji.' } }, // [DEV]
};
