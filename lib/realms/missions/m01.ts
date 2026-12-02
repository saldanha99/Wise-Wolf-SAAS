// Piloto M01 · The Explorer Pass / O passe de explorador.
// Fonte: /data/OpenBot/Shared/wisewolf/rpg-revisao/04-piloto-apresentacao.md (direção pedagógica, 02/12/2026).
// Textos copiados do roteiro; mudar aqui = mudar o roteiro aprovado.
import type { MissionDef } from './types';
import { PORTRAITS } from '../portraits';

export const PILOT_NAMES = ['Sky', 'Pip', 'River', 'Nova'];

export const M01: MissionDef = {
  id: 'M01',
  giver: 'rowan',
  region: 'bakerySquare',
  title: { en: 'The Explorer Pass', pt: 'O passe de explorador' },
  objective: {
    en: 'Say “My name is …” and “I am a new explorer.”',
    pt: 'Diga “My name is …” e “I am a new explorer.”',
  },
  steps: [
    {
      id: 'P0', npc: 'rowan',
      instruction: { en: 'Choose a game name.', pt: 'Escolha um apelido para o jogo.' },
      activity: { kind: 'name', names: PILOT_NAMES },
      right: { en: 'Start.', pt: 'Começar.' },
    },
    {
      id: 'L1', npc: 'rowan',
      says: { en: 'Look and listen.', pt: 'Olhe e ouça.' },
      instruction: { en: 'Tap the speaker.', pt: 'Toque em quem falou.' },
      activity: {
        kind: 'choose',
        listen: { who: 'rowan', line: { en: 'Hello! My name is Rowan.', pt: 'Olá! Meu nome é Rowan.' } },
        options: [
          { id: 'rowan', label: { en: 'Rowan', pt: 'Rowan' }, icon: '🐺', image: PORTRAITS.rowan },
          { id: 'momo', label: { en: 'Momo', pt: 'Momo' }, icon: '🐻', image: PORTRAITS.momo },
          { id: 'hana', label: { en: 'Hana', pt: 'Hana' }, icon: '👧', image: PORTRAITS.hana },
        ],
        answer: 'rowan',
        readInstead: true,
      },
      right: { en: 'Yes, that’s Rowan.', pt: 'Isso, é o Rowan.' },
      wrong: { en: 'Listen for the name.', pt: 'Ouça o nome.' },
    },
    {
      id: 'L2', npc: 'rowan',
      instruction: { en: 'Find the explorer.', pt: 'Encontre quem está explorando.' },
      activity: {
        kind: 'choose',
        options: [
          { id: 'explorer', label: { en: 'with a map', pt: 'com um mapa' }, icon: '🧭🗺️', image: PORTRAITS.explorer },
          { id: 'baker', label: { en: 'with a basket', pt: 'com uma cesta' }, icon: '🧺🥖', image: PORTRAITS.momo },
          { id: 'fisher', label: { en: 'with a fishing rod', pt: 'com uma vara de pesca' }, icon: '🎣', image: PORTRAITS.kenji },
        ],
        answer: 'explorer',
      },
      right: { en: 'An explorer uses a map.', pt: 'Quem explora usa um mapa.' },
      wrong: { en: 'Look for the map.', pt: 'Procure o mapa.' },
    },
    {
      id: 'R1', npc: 'rowan', output: true,
      instruction: { en: 'Listen. Then say it.', pt: 'Ouça. Depois, diga.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'My name is {name}.', pt: 'Meu nome é {name}.' },
        tiles: ['My', 'name', 'is', '{name}'],
        targets: [['my', 'name', 'is', '{name}']],
        hints: [{ startsNotWith: ['my', 'name', 'is'], feedback: { en: 'Start with ‘My name is’.', pt: 'Comece com ‘My name is’.' } }],
      },
      right: { en: 'Great!', pt: 'Muito bem!' },
    },
    {
      id: 'R2', npc: 'rowan', output: true,
      instruction: { en: 'Listen. Then say it.', pt: 'Ouça. Depois, diga.' },
      activity: {
        kind: 'build', repeat: true, typing: false,
        model: { en: 'I am a new explorer.', pt: 'Estou começando a explorar.' },
        tiles: ['I', 'am', 'a', 'new', 'explorer'],
        targets: [['i', 'am', 'a', 'new', 'explorer']],
        hints: [{ before: ['am', 'new'], feedback: { en: 'Say ‘I am’ before ‘a new explorer’.', pt: 'Diga ‘I am’ antes de ‘a new explorer’.' } }],
      },
      right: { en: 'Talk to Hana.', pt: 'Fale com a Hana.' },
    },
    {
      id: 'S1', npc: 'hana', output: true,
      says: { en: 'Hello! What is your name?', pt: 'Olá! Como você se chama?' },
      instruction: { en: 'Finish the sentence.', pt: 'Complete a frase.' },
      activity: { kind: 'gap', before: 'My name', after: '{name}.', options: ['is', 'am', 'are'], answer: 'is', wrong: { en: 'Use ‘is’ after ‘My name’.', pt: 'Use ‘is’ depois de ‘My name’.' } },
      right: { en: 'Nice to meet you.', pt: 'Prazer em conhecer você.' },
    },
    {
      id: 'S2', npc: 'rowan', output: true,
      says: { en: 'Tell me about yourself.', pt: 'Fale um pouco sobre você.' },
      goTo: { en: 'Go back to Rowan.', pt: 'Volte ao Rowan.' },
      instruction: { en: 'Finish the sentence.', pt: 'Complete a frase.' },
      activity: { kind: 'gap', before: 'I', after: 'a new explorer.', options: ['am', 'is', 'are'], answer: 'am', wrong: { en: 'Use ‘am’ after ‘I’.', pt: 'Use ‘am’ depois de ‘I’.' } },
      right: { en: 'Your pass is ready for a stamp.', pt: 'Seu passe já pode receber um carimbo.' },
    },
    {
      id: 'Q1', npc: 'momo', output: true,
      says: { en: 'What is your name?', pt: 'Como você se chama?' },
      instruction: { en: 'Say it or build it.', pt: 'Diga ou monte a frase.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'My name is {name}.', pt: 'Meu nome é {name}.' },
        tiles: ['My', 'name', 'is', '{name}', 'am', 'your'],
        targets: [['my', 'name', 'is', '{name}']],
        alsoValid: [{ tokens: ['i', 'am', '{name}'], feedback: { en: 'That works, too. Try the other way.', pt: 'Isso também funciona. Tente do outro jeito.' } }],
        hints: [{ startsNotWith: ['my', 'name', 'is'], feedback: { en: 'Start with ‘My name is’.', pt: 'Comece com ‘My name is’.' } }],
      },
      right: { en: 'Nice to meet you.', pt: 'Prazer em conhecer você.' },
      variants: [
        { npc: 'momo', says: { en: 'What is your name?', pt: 'Como você se chama?' } },
        { npc: 'hana', says: { en: 'Hello! What is your name?', pt: 'Olá! Como você se chama?' } },
        { npc: 'rowan', says: { en: 'Hello! What is your name?', pt: 'Olá! Como você se chama?' } },
      ],
    },
    {
      id: 'Q2', npc: 'kai', output: true,
      says: { en: 'Tell me about your role.', pt: 'Diga qual é o seu papel.' },
      instruction: { en: 'Say it or build it.', pt: 'Diga ou monte a frase.' },
      activity: {
        kind: 'build', repeat: false, typing: true,
        model: { en: 'I am a new explorer.', pt: 'Estou começando a explorar.' },
        tiles: ['I', 'am', 'a', 'new', 'explorer', 'is', 'You', 'are'],
        targets: [['i', 'am', 'a', 'new', 'explorer']],
        hints: [
          { missing: 'new', feedback: { en: 'Add ‘new’.', pt: 'Acrescente ‘new’.' } },
          { before: ['am', 'new'], feedback: { en: 'Say ‘I am’ before ‘a new explorer’.', pt: 'Diga ‘I am’ antes de ‘a new explorer’.' } },
        ],
      },
      right: { en: 'Your pass is ready!', pt: 'Seu passe está pronto!' },
      variants: [
        { npc: 'kai', says: { en: 'Tell me about your role.', pt: 'Diga qual é o seu papel.' } },
        { npc: 'rowan', says: { en: 'Tell me about yourself.', pt: 'Fale um pouco sobre você.' } },
        { npc: 'hana', says: { en: 'Tell me about yourself.', pt: 'Fale um pouco sobre você.' } },
      ],
    },
  ],
  required: ['L1', 'L2', 'R1', 'R2', 'S1', 'S2', 'Q1', 'Q2'],
  independent: ['Q1', 'Q2'],
  reward: { coins: 5, item: 'map' },
  closing: [
    { who: 'kai', line: { en: 'Your pass is ready!', pt: 'Seu passe está pronto!' } },
    { who: 'rowan', line: { en: 'Take this map.', pt: 'Pegue este mapa.' } },
    { who: 'WISE', line: { en: 'Go to the gate.', pt: 'Vá até o portão.' } },
  ],
  next: { npc: 'gate', instruction: { en: 'More adventures are coming.', pt: 'Vêm mais aventuras por aí.' } },
};
