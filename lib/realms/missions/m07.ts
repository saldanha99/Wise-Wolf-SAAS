// M07 · The Flower Lanterns / As lanternas de flores.
// Prova de saída: escolher a pétala e a flor pedidas em áudio (Q1, Q2) e dizer a cor de uma terceira flor (Q3), 3/3, sem ajuda.
import type { MissionDef } from './types';
import { IMG, opt, scene } from './options';

const order = { who: 'hana' as const, line: { en: 'Pick a red petal and a blue flower.', pt: 'Pegue uma pétala vermelha e uma flor azul.' } };
const onePetal = { en: 'Find one petal, not the whole flower.', pt: 'Encontre uma pétala. A flor inteira fica no canteiro.' };

export const M07: MissionDef = {
  id: 'M07',
  giver: 'hana',
  region: 'lanternGarden',
  title: { en: 'The Flower Lanterns', pt: 'As lanternas de flores' },
  objective: { en: 'Find petals and flowers by color and say a flower’s color.', pt: 'Encontre pétalas e flores pela cor e diga a cor de uma flor.' },
  steps: [
    {
      id: 'L1', npc: 'hana',
      says: { en: 'This is a flower. This is a petal.', pt: 'Esta é uma flor. Esta é uma pétala.' },
      instruction: { en: 'Tap the petal.', pt: 'Toque na pétala.' },
      activity: {
        kind: 'choose',
        listen: { who: 'hana', line: { en: 'Tap the petal.', pt: 'Toque na pétala.' } },
        options: [opt('flower', 'flower', 'flor', '🌺', IMG.redFlower), opt('petal', 'petal', 'pétala', '🩷', IMG.redPetal), opt('lantern', 'lantern', 'lanterna', '🏮', IMG.lanternOff)],
        answer: 'petal',
        readInstead: true,
      },
      right: { en: 'Yes! That’s a petal.', pt: 'Isso! É uma pétala.' }, // [DEV]
      wrong: onePetal,
    },
    {
      id: 'L2', npc: 'hana',
      instruction: { en: 'Find the yellow flower.', pt: 'Encontre a flor amarela.' },
      activity: { kind: 'choose', options: [opt('blue', 'blue flower', 'flor azul', '💠', IMG.blueFlower), opt('yellow', 'yellow flower', 'flor amarela', '🌼', IMG.yellowFlower), opt('green', 'green flower', 'flor verde', '🔔', IMG.greenFlower)], answer: 'yellow' },
      right: { en: 'That’s the yellow flower.', pt: 'Essa é a flor amarela.' }, // [DEV]
      wrong: { en: 'Look for yellow.', pt: 'Procure o amarelo.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'hana', output: true, picture: scene(IMG.blueFlower),
      instruction: { en: 'Repeat: A blue flower.', pt: 'Repita: Uma flor azul.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'A blue flower.', pt: 'Uma flor azul.' },
        tiles: ['A', 'blue', 'flower'],
        targets: [['a', 'blue', 'flower']],
        hints: [{ before: ['blue', 'flower'], feedback: { en: 'Say the color before ‘flower’.', pt: 'Diga a cor antes de ‘flower’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'hana', output: true, picture: scene(IMG.redFlower),
      instruction: { en: 'Repeat: This flower is red.', pt: 'Repita: Esta flor é vermelha.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'This flower is red.', pt: 'Esta flor é vermelha.' },
        tiles: ['This', 'flower', 'is', 'red'],
        targets: [['this', 'flower', 'is', 'red']],
        hints: [{ startsNotWith: ['this', 'flower'], feedback: { en: 'Start with ‘This flower’.', pt: 'Comece com ‘This flower’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'hana', output: true, picture: scene(IMG.blueFlower),
      instruction: { en: 'Finish the sentence.', pt: 'Complete a frase.' },
      activity: { kind: 'gap', before: 'This flower', after: 'blue.', options: ['is', 'am', 'are'], answer: 'is', wrong: { en: 'Use ‘is’ after ‘This flower’.', pt: 'Use ‘is’ depois de ‘This flower’.' } }, // [DEV]
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'hana',
      instruction: { en: 'Light the green lantern.', pt: 'Acenda a lanterna verde.' },
      activity: {
        kind: 'choose',
        listen: { who: 'hana', line: { en: 'Light the green lantern.', pt: 'Acenda a lanterna verde.' } },
        options: [opt('red', 'red', 'vermelha', '🏮🔴'), opt('green', 'green', 'verde', '🏮🟢'), opt('blue', 'blue', 'azul', '🏮🔵')],
        answer: 'green',
        readInstead: true,
      },
      right: { en: 'The green lantern is on!', pt: 'A lanterna verde acendeu!' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'Q1', npc: 'hana',
      instruction: { en: 'Pick the petal Hana asks for.', pt: 'Pegue a pétala que a Hana pede.' }, // [DEV]
      activity: {
        kind: 'choose', listen: order, readInstead: true,
        options: [opt('red-flower', 'red flower', 'flor vermelha', '🌺', IMG.redFlower), opt('red-petal', 'red petal', 'pétala vermelha', '🩷', IMG.redPetal), opt('blue-flower', 'blue flower', 'flor azul', '💠', IMG.blueFlower)],
        answer: 'red-petal',
      },
      right: { en: 'One red petal. Now the flower.', pt: 'Uma pétala vermelha. Agora a flor.' }, // [DEV]
      wrong: onePetal,
    },
    {
      id: 'Q2', npc: 'hana',
      instruction: { en: 'Now pick the flower Hana asks for.', pt: 'Agora pegue a flor que a Hana pede.' }, // [DEV]
      activity: {
        kind: 'choose', listen: order, readInstead: true,
        options: [opt('yellow-flower', 'yellow flower', 'flor amarela', '🌼', IMG.yellowFlower), opt('red-flower', 'red flower', 'flor vermelha', '🌺', IMG.redFlower), opt('blue-flower', 'blue flower', 'flor azul', '💠', IMG.blueFlower)],
        answer: 'blue-flower',
      },
      right: { en: 'A blue flower. Perfect!', pt: 'Uma flor azul. Perfeito!' }, // [DEV]
      wrong: { en: 'Listen to the color again.', pt: 'Ouça a cor de novo.' }, // [DEV]
    },
    {
      id: 'Q3', npc: 'hana', output: true, picture: scene(IMG.yellowFlower),
      says: { en: 'What color is this flower?', pt: 'De que cor é esta flor?' },
      instruction: { en: 'Look at the flower in the other bed.', pt: 'Olhe a flor no outro canteiro.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'This flower is yellow.', pt: 'Esta flor é amarela.' },
        tiles: ['This', 'flower', 'is', 'are', 'yellow', 'red'],
        targets: [['this', 'flower', 'is', 'yellow'], ['it', 'is', 'yellow']],
        hints: [{ missing: 'yellow', feedback: { en: 'Look at the color again.', pt: 'Olhe a cor de novo.' } }, { missing: 'is', feedback: { en: 'Use ‘is’ before the color.', pt: 'Use ‘is’ antes da cor.' } }], // [DEV]
      },
      right: { en: 'The lantern is ready!', pt: 'A lanterna está pronta!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2', 'Q3'],
  independent: ['Q1', 'Q2', 'Q3'],
  reward: { coins: 5, keepsake: { id: 'lantern', label: { en: 'Flower lantern', pt: 'Lanterna de flores' }, image: IMG.lanternOn } },
  closing: [
    { who: 'hana', line: { en: 'The lantern is ready!', pt: 'A lanterna está pronta!' } },
    { who: 'WISE', line: { en: 'Elder Rowan needs help.', pt: 'O Rowan precisa de ajuda.' } }, // [DEV]
  ],
  next: { npc: 'rowan', instruction: { en: 'Talk to Rowan.', pt: 'Fale com o Rowan.' } },
};
