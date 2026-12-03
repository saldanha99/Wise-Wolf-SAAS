// M04 · Down by the River / Lá na beira do rio.
// Prova de saída: dizer o que o avatar faz ("I am fishing.") e o que outro personagem faz ("He is sleeping."), 2/2, sem ajuda.
import type { MissionDef } from './types';
import { IMG, opt, scene } from './options';

const whoWhat = { en: 'Say who and what they are doing.', pt: 'Diga quem é e o que está fazendo.' };

export const M04: MissionDef = {
  id: 'M04',
  giver: 'kenji',
  region: 'river',
  title: { en: 'Down by the River', pt: 'Lá na beira do rio' },
  objective: {
    en: 'Say what you are doing and what a friend is doing.',
    pt: 'Diga o que você está fazendo e o que um amigo está fazendo.',
  },
  steps: [
    {
      id: 'L1', npc: 'kenji',
      says: { en: 'Look and listen.', pt: 'Olhe e ouça.' },
      instruction: { en: 'Tap the person who is fishing.', pt: 'Toque em quem está pescando.' },
      activity: {
        kind: 'choose',
        listen: { who: 'kenji', line: { en: 'Look! He is fishing.', pt: 'Olhe! Ele está pescando.' } },
        options: [opt('ume', 'reading', 'lendo', '📖', IMG.ume), opt('kenji', 'fishing', 'pescando', '🎣', IMG.kenji), opt('mina', 'painting', 'pintando', '🎨', IMG.mina)],
        answer: 'kenji',
        readInstead: true,
      },
      right: { en: 'Yes! Kenji is fishing.', pt: 'Isso! O Kenji está pescando.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'kenji',
      instruction: { en: 'Find the person who is reading.', pt: 'Encontre quem está lendo.' },
      activity: { kind: 'choose', options: [opt('mina', 'Mina', 'Mina', '🎨', IMG.mina), opt('taro', 'Taro', 'Taro', '😴', IMG.taro), opt('ume', 'Ume', 'Ume', '📖', IMG.ume)], answer: 'ume' },
      right: { en: 'Yes! Ume is reading.', pt: 'Isso! A Ume está lendo.' }, // [DEV]
      wrong: { en: 'Look for the book.', pt: 'Procure o livro.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'kenji', output: true, picture: scene(IMG.kenji),
      says: { en: 'I am fishing.', pt: 'Eu estou pescando.' },
      instruction: { en: 'Repeat Kenji’s words.', pt: 'Repita as palavras do Kenji.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'I am fishing.', pt: 'Eu estou pescando.' },
        tiles: ['I', 'am', 'fishing'],
        targets: [['i', 'am', 'fishing']],
        hints: [{ startsNotWith: ['i', 'am'], feedback: { en: 'Start with ‘I am’.', pt: 'Comece com ‘I am’.' } }],
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'kenji', output: true, speaker: 'WISE', picture: scene(IMG.kenji),
      instruction: { en: 'Repeat: He is fishing.', pt: 'Repita: Ele está pescando.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'He is fishing.', pt: 'Ele está pescando.' },
        tiles: ['He', 'is', 'fishing'],
        targets: [['he', 'is', 'fishing']],
        hints: [{ startsNotWith: ['he', 'is'], feedback: { en: 'Start with ‘He is’.', pt: 'Comece com ‘He is’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'kenji', output: true,
      instruction: { en: 'Finish Kenji’s sentence.', pt: 'Complete a frase do Kenji.' },
      activity: { kind: 'gap', before: 'I', after: 'fishing.', options: ['am', 'is', 'are'], answer: 'am', wrong: { en: 'Use ‘am’ after ‘I’.', pt: 'Use ‘am’ depois de ‘I’.' } },
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'kenji', output: true, picture: scene(IMG.kenji),
      instruction: { en: 'Now talk about Kenji.', pt: 'Agora fale sobre o Kenji.' },
      activity: { kind: 'gap', before: 'He', after: 'fishing.', options: ['am', 'is', 'are'], answer: 'is', wrong: { en: 'Use ‘is’ after ‘He’.', pt: 'Use ‘is’ depois de ‘He’.' } },
      right: { en: 'Here is a fishing rod. Your turn!', pt: 'Aqui está uma vara de pescar. Sua vez!' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'kenji', output: true, speaker: 'WISE', picture: scene(IMG.rod, { en: 'You', pt: 'Você' }),
      says: { en: 'What are you doing?', pt: 'O que você está fazendo?' },
      instruction: { en: 'Answer WISE.', pt: 'Responda ao WISE.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'I am fishing.', pt: 'Eu estou pescando.' },
        tiles: ['I', 'am', 'is', 'fishing', 'reading'],
        targets: [['i', 'am', 'fishing']],
        hints: [
          { missing: 'fishing', feedback: whoWhat },
          { startsNotWith: ['i', 'am'], feedback: { en: 'Start with ‘I am’.', pt: 'Comece com ‘I am’.' } },
        ],
      },
      right: { en: 'You are fishing! Look at Taro.', pt: 'Você está pescando! Olhe o Taro.' }, // [DEV]
    },
    {
      id: 'Q2', npc: 'kenji', output: true, speaker: 'WISE', picture: scene(IMG.taro, { en: 'Taro · he', pt: 'Taro · he' }),
      says: { en: 'What is Taro doing?', pt: 'O que o Taro está fazendo?' },
      instruction: { en: 'Look at Taro on the bench.', pt: 'Olhe o Taro no banco.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'He is sleeping.', pt: 'Ele está dormindo.' },
        tiles: ['He', 'She', 'is', 'am', 'sleeping', 'fishing'],
        targets: [['he', 'is', 'sleeping']],
        alsoValid: [{ tokens: ['taro', 'is', 'sleeping'], feedback: { en: 'Good! Now say it with ‘He’.', pt: 'Boa! Agora diga com ‘He’.' } }], // [DEV]
        hints: [
          { missing: 'sleeping', feedback: whoWhat },
          { startsNotWith: ['he', 'is'], feedback: whoWhat },
        ],
      },
      right: { en: 'You found the right spot.', pt: 'Você achou o lugar certo!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2'],
  independent: ['Q1', 'Q2'],
  reward: { coins: 5, keepsake: { id: 'rod', label: { en: 'Practice fishing rod', pt: 'Vara de treino' }, image: IMG.rod } },
  closing: [
    { who: 'kenji', line: { en: 'You found the right spot.', pt: 'Você achou o lugar certo!' } },
    { who: 'WISE', line: { en: 'Look! Footprints to the orchard.', pt: 'Olhe! Pegadas para o pomar.' } }, // [DEV]
  ],
  next: { npc: 'fern', instruction: { en: 'Go to the orchard. Talk to Mrs. Fern.', pt: 'Vá até o pomar. Fale com a Sra. Fern.' } }, // [DEV]
};
