// M06 · Momo’s Bakery / A padaria do Momo.
// Prova de saída: ouvir um pedido e separar os itens nas quantidades certas (Q1) e pedir pão (Q2), 2/2, sem ajuda.
// "a berry" = uma unidade; "berries" = plural (mesma fruta nas duas artes).
import type { MissionDef } from './types';
import { IMG, opt } from './options';

const shelf = () => [opt('apple', 'apple', 'maçã', '🍎', IMG.apple), opt('egg', 'egg', 'ovo', '🥚', IMG.egg), opt('berry', 'berry', 'fruta silvestre', '🫐', IMG.berry)];
const countAgain = { en: 'Count the apples and eggs again.', pt: 'Conte as maçãs e os ovos de novo.' };
const breadTargets = [
  ['can', 'i', 'have', 'some', 'bread', 'please'],
  ['can', 'i', 'have', 'a', 'piece', 'of', 'bread', 'please'],
];

export const M06: MissionDef = {
  id: 'M06',
  giver: 'momo',
  region: 'bakeryInside',
  title: { en: 'Momo’s Bakery', pt: 'A padaria do Momo' },
  objective: {
    en: 'Bring the right number of things and ask for bread.',
    pt: 'Leve a quantidade certa de coisas e peça pão.',
  },
  steps: [
    {
      id: 'L1', npc: 'momo',
      says: { en: 'Listen to Momo.', pt: 'Ouça o Momo.' },
      instruction: { en: 'Tap the right basket.', pt: 'Toque na cesta certa.' },
      activity: {
        kind: 'choose',
        listen: { who: 'momo', line: { en: 'I need two apples.', pt: 'Preciso de duas maçãs.' } },
        options: [opt('one-apple', 'one apple', 'uma maçã', '🧺 🍎'), opt('two-apples', 'two apples', 'duas maçãs', '🧺 🍎🍎'), opt('two-eggs', 'two eggs', 'dois ovos', '🧺 🥚🥚')],
        answer: 'two-apples',
        readInstead: true,
      },
      right: { en: 'Yes! Two apples.', pt: 'Isso! Duas maçãs.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'momo',
      instruction: { en: 'Find the bread.', pt: 'Encontre o pão.' },
      activity: { kind: 'choose', options: [opt('berries', 'berries', 'frutas silvestres', '🫐🫐🫐', IMG.berries), opt('bread', 'bread', 'pão', '🍞', IMG.bread), opt('egg', 'an egg', 'um ovo', '🥚', IMG.egg)], answer: 'bread' },
      right: { en: 'That’s the bread.', pt: 'Esse é o pão.' }, // [DEV]
      wrong: { en: 'Look for the bread.', pt: 'Procure o pão.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'momo', output: true,
      instruction: { en: 'Repeat: Two apples and three eggs.', pt: 'Repita: Duas maçãs e três ovos.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'Two apples and three eggs.', pt: 'Duas maçãs e três ovos.' },
        tiles: ['Two', 'apples', 'and', 'three', 'eggs'],
        targets: [['two', 'apples', 'and', 'three', 'eggs']],
        hints: [{ before: ['two', 'apples'], feedback: { en: 'Say the number first.', pt: 'Diga o número primeiro.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'momo', output: true,
      instruction: { en: 'Repeat: Can I have some bread, please?', pt: 'Repita: Posso pegar um pouco de pão, por favor?' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'Can I have some bread, please?', pt: 'Posso pegar um pouco de pão, por favor?' },
        tiles: ['Can', 'I', 'have', 'some', 'bread', 'please'],
        targets: [breadTargets[0]],
        hints: [{ startsNotWith: ['can', 'i'], feedback: { en: 'Start with ‘Can I’.', pt: 'Comece com ‘Can I’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'momo', output: true,
      instruction: { en: 'Finish the sentence for Momo.', pt: 'Complete a frase para o Momo.' },
      activity: { kind: 'gap', before: 'Can I', after: 'some bread, please?', options: ['have', 'has', 'am'], answer: 'have', wrong: { en: 'Use ‘have’ after ‘Can I’.', pt: 'Use ‘have’ depois de ‘Can I’.' } }, // [DEV]
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'momo',
      says: { en: 'Practice: an egg and two berries.', pt: 'Treino: um ovo e duas frutas silvestres.' },
      instruction: { en: 'Put them in the basket.', pt: 'Coloque na cesta.' }, // [DEV]
      activity: {
        kind: 'basket',
        listen: { who: 'momo', line: { en: 'An egg and two berries, please.', pt: 'Um ovo e duas frutas silvestres, por favor.' } },
        items: shelf(), answer: { egg: 1, berry: 2 }, max: 5, readInstead: true,
        wrong: { en: 'Count again: an egg and two berries.', pt: 'Conte de novo: um ovo e duas frutas silvestres.' }, // [DEV]
      },
      right: { en: 'Good practice!', pt: 'Bom treino!' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'momo', output: true,
      says: { en: 'Listen to Momo’s order.', pt: 'Ouça o pedido do Momo.' }, // [DEV]
      instruction: { en: 'Put the right things in the basket.', pt: 'Coloque as coisas certas na cesta.' }, // [DEV]
      activity: {
        kind: 'basket',
        listen: { who: 'momo', line: { en: 'Can you bring me three apples and two eggs, please?', pt: 'Pode me trazer três maçãs e dois ovos, por favor?' } },
        items: shelf(), answer: { apple: 3, egg: 2 }, max: 5, readInstead: true,
        wrong: countAgain,
      },
      right: { en: 'Thank you! That’s right.', pt: 'Obrigado! Está certo.' }, // [DEV]
    },
    {
      id: 'Q2', npc: 'momo', output: true,
      says: { en: 'What would you like?', pt: 'O que você quer?' },
      instruction: { en: 'Ask Momo for bread.', pt: 'Peça pão ao Momo.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'Can I have some bread, please?', pt: 'Posso pegar um pouco de pão, por favor?' },
        tiles: ['Can', 'I', 'have', 'has', 'some', 'bread', 'please', 'apple'],
        targets: breadTargets,
        alsoValid: [{ tokens: ['bread', 'please'], feedback: { en: 'Good! Now ask: Can I have…?', pt: 'Boa! Agora peça: Can I have…?' } }], // [DEV]
        hints: [
          { missing: 'bread', feedback: { en: 'Ask for bread.', pt: 'Peça pão.' } }, // [DEV]
          { startsNotWith: ['can', 'i', 'have'], feedback: { en: 'Start with ‘Can I have’.', pt: 'Comece com ‘Can I have’.' } }, // [DEV]
        ],
      },
      right: { en: 'Here’s your bread!', pt: 'Aqui está seu pão!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2'],
  independent: ['Q1', 'Q2'],
  reward: { coins: 5, keepsake: { id: 'basket', label: { en: 'Delivery basket', pt: 'Cesta de entregas' }, image: IMG.basket } },
  closing: [
    { who: 'momo', line: { en: 'Here’s your bread!', pt: 'Aqui está seu pão!' } },
    { who: 'WISE', line: { en: 'Hana needs a lantern.', pt: 'A Hana precisa de uma lanterna.' } }, // [DEV]
  ],
  next: { npc: 'hana', instruction: { en: 'Go to the lantern garden. Talk to Hana.', pt: 'Vá até o jardim das lanternas. Fale com a Hana.' } }, // [DEV]
};
