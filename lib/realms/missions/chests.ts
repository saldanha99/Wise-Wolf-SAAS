// Baús laterais (doc 03: "cada baú lateral rende 2 moedas"). Abrem só entendendo a pista em inglês ouvida.
// Ficam fora da campanha: aparecem no mapa da aventura depois da missão indicada e não bloqueiam nada.
import type { MissionDef, MissionKey } from './types';
import { IMG, opt } from './options';

/** Missão que libera cada baú. */
export const CHEST_AFTER: Partial<Record<MissionKey, MissionKey>> = { C01: 'M02', C02: 'M05' };

export const C01: MissionDef = {
  id: 'C01', chest: true,
  giver: 'rowan',
  region: 'bakerySquare',
  title: { en: 'The Little Light Chest', pt: 'O baú da luzinha' }, // [DEV]
  objective: { en: 'Listen to the clue and find the chest.', pt: 'Ouça a pista e encontre o baú.' }, // [DEV]
  steps: [{
    id: 'L1', npc: 'rowan', speaker: 'WISE',
    says: { en: 'Listen and choose the right place.', pt: 'Ouça e escolha o lugar certo.' },
    instruction: { en: 'Where is the chest?', pt: 'Onde está o baú?' }, // [DEV]
    activity: {
      kind: 'choose',
      listen: { who: 'rowan', line: { en: 'The chest is under the bridge.', pt: 'O baú está debaixo da ponte.' } },
      options: [opt('tree', 'behind the big tree', 'atrás da árvore grande', '🌳'), opt('bridge', 'under the bridge', 'debaixo da ponte', '🌉'), opt('well', 'next to the well', 'do lado do poço', '🪣')],
      answer: 'bridge',
      readInstead: true,
    },
    right: { en: 'The chest is open!', pt: 'O baú abriu!' },
    wrong: { en: 'Look under the bridge.', pt: 'Olhe debaixo da ponte.' },
  }],
  required: ['L1'],
  independent: [],
  reward: { coins: 2, keepsake: { id: 'blue-scarf', label: { en: 'Blue scarf', pt: 'Lenço azul' }, image: IMG.blueScarf } },
  closing: [{ who: 'WISE', line: { en: 'The chest is open! A blue scarf for you.', pt: 'O baú abriu! Um lenço azul para você.' } }], // [DEV]
  next: { npc: 'gate', instruction: { en: 'Keep exploring.', pt: 'Continue explorando.' } }, // [DEV]
};

export const C02: MissionDef = {
  id: 'C02', chest: true,
  giver: 'fern',
  region: 'orchard',
  title: { en: 'The Footprint Chest', pt: 'O baú das pegadas' },
  objective: { en: 'Listen to the clue and follow the right footprints.', pt: 'Ouça a pista e siga as pegadas certas.' }, // [DEV]
  steps: [{
    id: 'L1', npc: 'fern', speaker: 'pebble',
    says: { en: 'Listen to Pebble.', pt: 'Ouça o Pebble.' }, // [DEV]
    instruction: { en: 'Follow the right footprints.', pt: 'Siga as pegadas certas.' }, // [DEV]
    activity: {
      kind: 'choose',
      listen: { who: 'fern', line: { en: 'Follow the rabbit footprints.', pt: 'Siga as pegadas do coelho.' } },
      options: [opt('fox', 'fox', 'raposa', '🦊', IMG.fox), opt('chicken', 'chicken', 'galinha', '🐔', IMG.chicken), opt('rabbit', 'rabbit', 'coelho', '🐇', IMG.rabbit)],
      answer: 'rabbit',
      readInstead: true,
    },
    right: { en: 'The chest is open!', pt: 'O baú abriu!' },
    wrong: { en: 'Listen to the animal again.', pt: 'Ouça o animal de novo.' }, // [DEV]
  }],
  required: ['L1'],
  independent: [],
  reward: { coins: 2, keepsake: { id: 'green-scarf', label: { en: 'Green scarf', pt: 'Lenço verde' }, image: IMG.greenScarf } },
  closing: [{ who: 'WISE', line: { en: 'The chest is open! A green scarf for you.', pt: 'O baú abriu! Um lenço verde para você.' } }], // [DEV]
  next: { npc: 'gate', instruction: { en: 'Keep exploring.', pt: 'Continue explorando.' } }, // [DEV]
};

export const CHESTS: MissionDef[] = [C01, C02];
