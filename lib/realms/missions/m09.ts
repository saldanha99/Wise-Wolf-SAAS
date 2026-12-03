// M09 · The Crystal Bridge / A Ponte de Cristal (versão solo: WISE faz a parte do parceiro).
// A ponte só abre entendendo a instrução: "Stand on the right stone." (Q1, áudio) + pedir ajuda (Q2) + perguntar
// onde está o cristal (Q3), 3/3, sem ajuda. Acontece NA PONTE (spot), não com um morador.
import type { MissionDef } from './types';
import { IMG, opt } from './options';

const stones = () => [opt('left', 'left stone', 'pedra da esquerda', '⬅️🪨'), opt('right', 'right stone', 'pedra da direita', '🪨➡️')];

export const M09: MissionDef = {
  id: 'M09',
  giver: 'rowan',
  at: 'crystalBridge',
  startGoTo: { en: 'Go to the Crystal Bridge.', pt: 'Vá até a Ponte de Cristal.' },
  region: 'bridgeClosed',
  title: { en: 'The Crystal Bridge', pt: 'A Ponte de Cristal' },
  objective: { en: 'Follow a position, ask for help and ask where the crystal is.', pt: 'Siga uma posição, peça ajuda e pergunte onde está o cristal.' },
  steps: [
    {
      id: 'L1', npc: 'rowan', speaker: 'lumi',
      says: { en: 'Listen and move.', pt: 'Ouça e se mova.' },
      instruction: { en: 'Choose a stone.', pt: 'Escolha uma pedra.' }, // [DEV]
      activity: { kind: 'choose', listen: { who: 'rowan', line: { en: 'Stand on the left stone.', pt: 'Fique na pedra da esquerda.' } }, options: stones(), answer: 'left', readInstead: true },
      right: { en: 'Yes! The left stone.', pt: 'Isso! A pedra da esquerda.' }, // [DEV]
      wrong: { en: 'Check which stone you heard.', pt: 'Confira qual pedra você ouviu.' },
    },
    {
      id: 'L2', npc: 'rowan', speaker: 'lumi',
      instruction: { en: 'Find the key.', pt: 'Encontre a chave.' },
      activity: { kind: 'choose', options: [opt('lantern', 'lantern', 'lanterna', '🏮', IMG.lanternOn), opt('crystal', 'crystal', 'cristal', '💎', IMG.crystal), opt('key', 'key', 'chave', '🗝️', IMG.key)], answer: 'key' },
      right: { en: 'You have the key!', pt: 'Você pegou a chave!' }, // [DEV]
      wrong: { en: 'Look for the key.', pt: 'Procure a chave.' }, // [DEV]
    },
    {
      id: 'R1', npc: 'rowan', output: true, speaker: 'lumi',
      instruction: { en: 'Repeat: Can you help me?', pt: 'Repita: Você pode me ajudar?' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'Can you help me?', pt: 'Você pode me ajudar?' },
        tiles: ['Can', 'you', 'help', 'me'],
        targets: [['can', 'you', 'help', 'me']],
        hints: [{ startsNotWith: ['can', 'you'], feedback: { en: 'Start with ‘Can you’.', pt: 'Comece com ‘Can you’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'rowan', output: true, speaker: 'lumi',
      instruction: { en: 'Repeat: Where is the crystal?', pt: 'Repita: Onde está o cristal?' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'Where is the crystal?', pt: 'Onde está o cristal?' },
        tiles: ['Where', 'is', 'the', 'crystal'],
        targets: [['where', 'is', 'the', 'crystal']],
        hints: [{ startsNotWith: ['where'], feedback: { en: 'Start with ‘Where’.', pt: 'Comece com ‘Where’.' } }], // [DEV]
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'S1', npc: 'rowan', output: true, speaker: 'lumi',
      instruction: { en: 'Ask Lumi for help.', pt: 'Peça ajuda à Lumi.' },
      activity: { kind: 'gap', before: 'Can you', after: 'me?', options: ['help', 'have', 'is'], answer: 'help', wrong: { en: 'Ask for help: ‘help’.', pt: 'Peça ajuda: ‘help’.' } }, // [DEV]
      right: { en: 'Lumi is glowing!', pt: 'A Lumi está brilhando!' }, // [DEV]
    },
    {
      id: 'S2', npc: 'rowan', output: true, speaker: 'lumi',
      instruction: { en: 'Finish the question.', pt: 'Complete a pergunta.' },
      activity: { kind: 'gap', before: '', after: 'is the crystal?', options: ['Where', 'What', 'Who'], answer: 'Where', wrong: { en: 'Ask about a place: ‘Where’.', pt: 'Pergunte sobre um lugar: ‘Where’.' } }, // [DEV]
      right: { en: 'Lumi lights the stones.', pt: 'A Lumi ilumina as pedras.' },
    },
    {
      id: 'Q1', npc: 'rowan', speaker: 'WISE',
      says: { en: 'Listen and choose a stone.', pt: 'Ouça e escolha uma pedra.' },
      instruction: { en: 'Choose a stone.', pt: 'Escolha uma pedra.' }, // [DEV]
      activity: { kind: 'choose', listen: { who: 'rowan', line: { en: 'Stand on the right stone.', pt: 'Fique na pedra da direita.' } }, options: stones(), answer: 'right', readInstead: true },
      right: { en: 'The stone is glowing!', pt: 'A pedra está brilhando!' }, // [DEV]
      wrong: { en: 'Check which stone you heard.', pt: 'Confira qual pedra você ouviu.' },
    },
    {
      id: 'Q2', npc: 'rowan', output: true, speaker: 'lumi',
      says: { en: 'The bridge is dark.', pt: 'A ponte está escura.' }, // [DEV]
      instruction: { en: 'Ask for help.', pt: 'Peça ajuda.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'Can you help me?', pt: 'Você pode me ajudar?' },
        tiles: ['Can', 'you', 'help', 'me', 'is', 'where'],
        targets: [['can', 'you', 'help', 'me'], ['lumi', 'can', 'you', 'help', 'me']],
        hints: [{ missing: 'help', feedback: { en: 'Ask for help.', pt: 'Peça ajuda.' } }, { startsNotWith: ['can', 'you'], feedback: { en: 'Start with ‘Can you’.', pt: 'Comece com ‘Can you’.' } }], // [DEV]
      },
      right: { en: 'Yes! I can help you.', pt: 'Sim! Eu posso te ajudar.' }, // [DEV]
    },
    {
      id: 'Q3', npc: 'rowan', output: true, speaker: 'WISE',
      instruction: { en: 'Ask where the crystal is.', pt: 'Pergunte onde está o cristal.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'Where is the crystal?', pt: 'Onde está o cristal?' },
        tiles: ['Where', 'What', 'is', 'the', 'crystal', 'key'],
        targets: [['where', 'is', 'the', 'crystal']],
        hints: [{ missing: 'crystal', feedback: { en: 'Ask about the crystal.', pt: 'Pergunte sobre o cristal.' } }, { startsNotWith: ['where'], feedback: { en: 'Ask about a place: start with ‘Where’.', pt: 'Pergunte sobre um lugar: comece com ‘Where’.' } }], // [DEV]
      },
      right: { en: 'The bridge is open. Let’s cross!', pt: 'A ponte está aberta. Vamos atravessar!' },
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2', 'Q3'],
  independent: ['Q2', 'Q3'],
  reward: { coins: 5, keepsake: { id: 'key', label: { en: 'Crystal Bridge key', pt: 'Chave da Ponte de Cristal' }, image: IMG.key } },
  closing: [
    { who: 'WISE', line: { en: 'The bridge is open. Let’s cross!', pt: 'A ponte está aberta. Vamos atravessar!' } },
    { who: 'WISE', line: { en: 'The crystal is on the island.', pt: 'O cristal está na ilha.' } }, // [DEV]
  ],
  next: { npc: 'gate', instruction: { en: 'Cross the bridge and find the crystal.', pt: 'Atravesse a ponte e encontre o cristal.' } },
};
