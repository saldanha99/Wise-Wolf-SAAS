// M05 · Animals in the Orchard / Animais no pomar.
// Prova de saída: identificar dois animais ouvidos e produzir "It is a…" para uma imagem nova, 3/3 (Q1–Q3), sem ajuda.
import type { MissionDef } from './types';
import { IMG, opt, scene } from './options';

const animals = () => [opt('fox', 'fox', 'raposa', '🦊', IMG.fox), opt('turtle', 'turtle', 'tartaruga', '🐢', IMG.turtle), opt('rabbit', 'rabbit', 'coelho', '🐇', IMG.rabbit), opt('chicken', 'chicken', 'galinha', '🐔', IMG.chicken)];
const lookAgain = { en: 'Look at the animal again.', pt: 'Olhe o animal de novo.' };

export const M05: MissionDef = {
  id: 'M05',
  giver: 'fern',
  region: 'orchard',
  title: { en: 'Animals in the Orchard', pt: 'Animais no pomar' },
  objective: { en: 'Name animals with “It is a…”.', pt: 'Diga o nome dos animais com “It is a…”.' },
  steps: [
    {
      id: 'L1', npc: 'fern',
      says: { en: 'Look and listen.', pt: 'Olhe e ouça.' },
      instruction: { en: 'Tap the animal you heard.', pt: 'Toque no animal que você ouviu.' },
      activity: { kind: 'choose', listen: { who: 'fern', line: { en: 'This is a turtle.', pt: 'Esta é uma tartaruga.' } }, options: animals(), answer: 'turtle', readInstead: true },
      right: { en: 'Yes! It is a turtle.', pt: 'Isso! É uma tartaruga.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'fern',
      instruction: { en: 'Find the rabbit.', pt: 'Encontre o coelho.' },
      activity: { kind: 'choose', options: [opt('chicken', 'chicken', 'galinha', '🐔', IMG.chicken), opt('fox', 'fox', 'raposa', '🦊', IMG.fox), opt('rabbit', 'rabbit', 'coelho', '🐇', IMG.rabbit)], answer: 'rabbit' },
      right: { en: 'That’s the rabbit.', pt: 'Esse é o coelho.' }, // [DEV]
      wrong: { en: 'Look for the long ears.', pt: 'Procure as orelhas compridas.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'fern', output: true, picture: scene(IMG.fox),
      instruction: { en: 'Repeat: It is a fox.', pt: 'Repita: É uma raposa.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'It is a fox.', pt: 'É uma raposa.' },
        tiles: ['It', 'is', 'a', 'fox'],
        targets: [['it', 'is', 'a', 'fox']],
        hints: [{ startsNotWith: ['it', 'is'], feedback: { en: 'Start with ‘It is’.', pt: 'Comece com ‘It is’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'fern', output: true, picture: scene(IMG.chicken),
      instruction: { en: 'Repeat: It is a chicken.', pt: 'Repita: É uma galinha.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'It is a chicken.', pt: 'É uma galinha.' },
        tiles: ['It', 'is', 'a', 'chicken'],
        targets: [['it', 'is', 'a', 'chicken']],
        hints: [{ startsNotWith: ['it', 'is'], feedback: { en: 'Start with ‘It is’.', pt: 'Comece com ‘It is’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'fern', output: true, speaker: 'pebble', picture: scene(IMG.turtle),
      instruction: { en: 'Finish the sentence.', pt: 'Complete a frase.' },
      activity: { kind: 'gap', before: 'It is', after: 'turtle.', options: ['a', 'an', 'is'], answer: 'a', wrong: { en: 'Use ‘a’ before ‘turtle’.', pt: 'Use ‘a’ antes de ‘turtle’.' } }, // [DEV]
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'fern', output: true, speaker: 'sprout', picture: scene(IMG.rabbit),
      instruction: { en: 'Say the whole sentence about the rabbit.', pt: 'Diga a frase inteira sobre o coelho.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'It is a rabbit.', pt: 'É um coelho.' },
        tiles: ['It', 'is', 'a', 'an', 'rabbit'],
        targets: [['it', 'is', 'a', 'rabbit']],
        alsoValid: [{ tokens: ['a', 'rabbit'], feedback: { en: 'Good! Now say the whole sentence: It is a rabbit.', pt: 'Boa! Agora diga a frase inteira: It is a rabbit.' } }], // [DEV]
        hints: [{ missing: 'rabbit', feedback: lookAgain }, { startsNotWith: ['it', 'is', 'a'], feedback: { en: 'Start with ‘It is a’.', pt: 'Comece com ‘It is a’.' } }],
      },
      right: { en: 'Now find the footprint chest.', pt: 'Agora procure o baú das pegadas.' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'fern', speaker: 'pebble',
      says: { en: 'What animal do you hear?', pt: 'Que nome de animal você ouve?' },
      instruction: { en: 'Tap the animal.', pt: 'Toque no animal.' }, // [DEV]
      activity: { kind: 'choose', listen: { who: 'fern', line: { en: 'Fox.', pt: 'Raposa.' } }, options: animals(), answer: 'fox', readInstead: true },
      right: { en: 'Yes, a fox!', pt: 'Isso, uma raposa!' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'Q2', npc: 'fern', speaker: 'pebble',
      says: { en: 'What animal do you hear?', pt: 'Que nome de animal você ouve?' },
      instruction: { en: 'Tap the animal.', pt: 'Toque no animal.' }, // [DEV]
      activity: { kind: 'choose', listen: { who: 'fern', line: { en: 'Chicken.', pt: 'Galinha.' } }, options: animals(), answer: 'chicken', readInstead: true },
      right: { en: 'Yes, a chicken!', pt: 'Isso, uma galinha!' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'Q3', npc: 'fern', output: true, speaker: 'sprout', picture: scene(IMG.turtle),
      says: { en: 'What animal is it?', pt: 'Que animal é?' },
      instruction: { en: 'Look at the new animal.', pt: 'Olhe o animal novo.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'It is a turtle.', pt: 'É uma tartaruga.' },
        tiles: ['It', 'is', 'a', 'an', 'turtle', 'rabbit'],
        targets: [['it', 'is', 'a', 'turtle']],
        alsoValid: [{ tokens: ['a', 'turtle'], feedback: { en: 'Good! Now say the whole sentence.', pt: 'Boa! Agora diga a frase inteira.' } }], // [DEV]
        hints: [{ missing: 'turtle', feedback: lookAgain }, { startsNotWith: ['it', 'is', 'a'], feedback: { en: 'Start with ‘It is a’.', pt: 'Comece com ‘It is a’.' } }],
      },
      right: { en: 'The orchard path is open.', pt: 'O caminho do pomar abriu.' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2', 'Q3'],
  independent: ['Q1', 'Q2', 'Q3'],
  reward: { coins: 5 },
  closing: [
    { who: 'fern', line: { en: 'The orchard path is open.', pt: 'O caminho do pomar abriu.' } },
    { who: 'WISE', line: { en: 'Momo needs help at the bakery.', pt: 'O Momo precisa de ajuda na padaria.' } }, // [DEV]
  ],
  next: { npc: 'momo', instruction: { en: 'Go to the bakery. Talk to Momo.', pt: 'Vá até a padaria. Fale com o Momo.' } }, // [DEV]
};
