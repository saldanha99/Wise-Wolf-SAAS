// M08 · Rowan’s Glasses / Os óculos do Rowan.
// Prova de saída: perguntar "What is he doing?" (Q1) e responder sobre duas cenas novas com "He is…" e "She is…" (Q2, Q3), 3/3, sem ajuda.
// O roteiro diz "Ume… She is painting", mas a arte mostra a Ume LENDO e a Mina PINTANDO: aqui segue a arte. [DEV]
import type { MissionDef } from './types';
import { IMG, opt, scene } from './options';

const isBefore = { missing: 'is', feedback: { en: 'Use ‘is’ before the action.', pt: 'Use ‘is’ antes da ação.' } };

export const M08: MissionDef = {
  id: 'M08',
  giver: 'rowan',
  region: 'river',
  title: { en: 'Rowan’s Glasses', pt: 'Os óculos do Rowan' },
  objective: { en: 'Ask “What is he doing?” and say what people are doing.', pt: 'Pergunte “What is he doing?” e diga o que as pessoas estão fazendo.' },
  steps: [
    {
      id: 'L1', npc: 'rowan',
      says: { en: 'My glasses are lost! Listen.', pt: 'Perdi meus óculos! Ouça.' }, // [DEV]
      instruction: { en: 'Tap the right picture.', pt: 'Toque na imagem certa.' },
      activity: {
        kind: 'choose',
        listen: { who: 'mina', line: { en: 'She is painting.', pt: 'Ela está pintando.' } },
        options: [opt('ume', 'Ume', 'Ume', '📖', IMG.ume), opt('mina', 'Mina', 'Mina', '🎨', IMG.mina), opt('taro', 'Taro', 'Taro', '😴', IMG.taro)],
        answer: 'mina',
        readInstead: true,
      },
      right: { en: 'Yes! Mina is painting.', pt: 'Isso! A Mina está pintando.' }, // [DEV]
      wrong: { en: 'Listen again.', pt: 'Ouça de novo.' },
    },
    {
      id: 'L2', npc: 'rowan',
      instruction: { en: 'Find the person who is sleeping.', pt: 'Encontre quem está dormindo.' },
      activity: { kind: 'choose', options: [opt('taro', 'Taro', 'Taro', '😴', IMG.taro), opt('kenji', 'Kenji', 'Kenji', '🎣', IMG.kenji), opt('ume', 'Ume', 'Ume', '📖', IMG.ume)], answer: 'taro' },
      right: { en: 'Yes! Taro is sleeping.', pt: 'Isso! O Taro está dormindo.' }, // [DEV]
      wrong: { en: 'Look for closed eyes.', pt: 'Procure os olhos fechados.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'rowan', output: true,
      instruction: { en: 'Repeat: What is he doing?', pt: 'Repita: O que ele está fazendo?' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'What is he doing?', pt: 'O que ele está fazendo?' },
        tiles: ['What', 'is', 'he', 'doing'],
        targets: [['what', 'is', 'he', 'doing']],
        hints: [{ startsNotWith: ['what'], feedback: { en: 'Start with ‘What’.', pt: 'Comece com ‘What’.' } }], // [DEV]
      },
      right: { en: 'Great question!', pt: 'Ótima pergunta!' }, // [DEV]
    },
    {
      id: 'R2', npc: 'rowan', output: true, picture: scene(IMG.mina),
      instruction: { en: 'Repeat: She is painting.', pt: 'Repita: Ela está pintando.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'She is painting.', pt: 'Ela está pintando.' },
        tiles: ['She', 'is', 'painting'],
        targets: [['she', 'is', 'painting']],
        hints: [isBefore],
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'rowan', output: true, picture: scene(IMG.kenji, { en: 'Kenji · he', pt: 'Kenji · he' }),
      instruction: { en: 'Build a question about Kenji.', pt: 'Monte uma pergunta sobre o Kenji.' },
      activity: { kind: 'gap', before: 'What', after: 'he doing?', options: ['is', 'am', 'are'], answer: 'is', wrong: { en: 'Use ‘is’ with ‘he’.', pt: 'Use ‘is’ com ‘he’.' } }, // [DEV]
      right: { en: 'That’s right.', pt: 'Isso mesmo.' }, // [DEV]
    },
    {
      id: 'S2', npc: 'rowan', output: true, speaker: 'WISE', picture: scene(IMG.kenji, { en: 'Kenji · he', pt: 'Kenji · he' }),
      says: { en: 'What is Kenji doing?', pt: 'O que o Kenji está fazendo?' },
      instruction: { en: 'Answer WISE.', pt: 'Responda ao WISE.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'He is fishing.', pt: 'Ele está pescando.' },
        tiles: ['He', 'She', 'is', 'fishing', 'reading'],
        targets: [['he', 'is', 'fishing']],
        hints: [{ missing: 'fishing', feedback: { en: 'Look at Kenji again.', pt: 'Olhe o Kenji de novo.' } }, isBefore], // [DEV]
      },
      right: { en: 'Now go to the bench by the river.', pt: 'Agora vá até o banco perto do rio.' }, // [DEV]
    },
    {
      id: 'Q1', npc: 'taro', output: true, speaker: 'WISE', picture: scene(IMG.taro, { en: 'Taro · he', pt: 'Taro · he' }),
      goTo: { en: 'Go to the bench. Find Taro.', pt: 'Vá até o banco. Encontre o Taro.' }, // [DEV]
      instruction: { en: 'Ask WISE about Taro.', pt: 'Pergunte ao WISE sobre o Taro.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'What is he doing?', pt: 'O que ele está fazendo?' },
        tiles: ['What', 'is', 'are', 'he', 'she', 'doing'],
        targets: [['what', 'is', 'he', 'doing']],
        hints: [{ startsNotWith: ['what'], feedback: { en: 'Start with ‘What’.', pt: 'Comece com ‘What’.' } }, { missing: 'he', feedback: { en: 'Taro is ‘he’.', pt: 'O Taro é ‘he’.' } }, isBefore], // [DEV]
      },
      right: { en: 'He is sleeping. Look! The glasses are next to him.', pt: 'Ele está dormindo. Olhe! Os óculos estão do lado dele.' }, // [DEV]
    },
    {
      id: 'Q2', npc: 'taro', output: true, speaker: 'WISE', picture: scene(IMG.kenji, { en: 'Kenji · he', pt: 'Kenji · he' }),
      says: { en: 'What is he doing?', pt: 'O que ele está fazendo?' },
      instruction: { en: 'Look at the new picture.', pt: 'Olhe a imagem nova.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'He is fishing.', pt: 'Ele está pescando.' },
        tiles: ['He', 'She', 'is', 'am', 'fishing', 'painting'],
        targets: [['he', 'is', 'fishing']],
        hints: [{ missing: 'fishing', feedback: { en: 'Look at the picture again.', pt: 'Olhe a imagem de novo.' } }, isBefore, { startsNotWith: ['he'], feedback: { en: 'Kenji is ‘he’.', pt: 'O Kenji é ‘he’.' } }], // [DEV]
      },
      right: { en: 'Yes! He is fishing.', pt: 'Isso! Ele está pescando.' }, // [DEV]
    },
    {
      id: 'Q3', npc: 'taro', output: true, speaker: 'WISE', picture: scene(IMG.ume, { en: 'Ume · she', pt: 'Ume · she' }),
      says: { en: 'What is she doing?', pt: 'O que ela está fazendo?' },
      instruction: { en: 'Look at the new picture.', pt: 'Olhe a imagem nova.' }, // [DEV]
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'She is reading.', pt: 'Ela está lendo.' },
        tiles: ['She', 'He', 'is', 'are', 'reading', 'sleeping'],
        targets: [['she', 'is', 'reading']],
        hints: [{ missing: 'reading', feedback: { en: 'Look at the picture again.', pt: 'Olhe a imagem de novo.' } }, isBefore, { startsNotWith: ['she'], feedback: { en: 'Ume is ‘she’.', pt: 'A Ume é ‘she’.' } }], // [DEV]
      },
      right: { en: 'We found the glasses!', pt: 'Achamos os óculos!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2', 'Q3'],
  independent: ['Q1', 'Q2', 'Q3'],
  reward: { coins: 5, keepsake: { id: 'glasses', label: { en: 'Rowan’s thank-you note', pt: 'Bilhete de agradecimento do Rowan' }, image: IMG.glasses } },
  closing: [
    { who: 'WISE', line: { en: 'We found the glasses!', pt: 'Achamos os óculos!' } },
    { who: 'rowan', line: { en: 'Thank you! Now go to the Crystal Bridge.', pt: 'Obrigado! Agora vá até a Ponte de Cristal.' } }, // [DEV]
  ],
  next: { npc: 'gate', instruction: { en: 'Go to the Crystal Bridge.', pt: 'Vá até a Ponte de Cristal.' } }, // [DEV]
};
