// Hello, Lanterns!: dados do mundo (Sakura Valley).
// Tudo que a criança lê no jogo é em inglês. Comentários em português.

export const TILE = 32;

// Legenda do mapa:
// . grama · , flores (colher) · # caminho · ~ água · = ponte · X ponte de cristal
// T árvore · S cerejeira · A macieira · b arbusto de frutas · H parede · R telhado
// D porta · F cerca · W poço · B banco · r pedra antiga · c galinheiro · k bancada
// 1 2 3 4 lanternas (vermelha, azul, amarela, verde) · s santuário do cristal
const RAW = [
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTT~~TTTTTTTTT',
  'T..S......,....S.........,..T~~F..S....T',
  'T.RRRRR....RRRRRR....A..A....~~F.......T',
  'T.HHHHH....HHHHHH............~~F..s....T',
  'T.HHDHH....HHHDHH.......S....XX........T',
  'T...#.....1...#..............~~F..,....T',
  'T...#.........#.........,....~~FFFFFFFFT',
  'T###################.....####~~........T',
  'T..,......#.......#..........~~..S.....T',
  'T....S....#.......#....S.....~~........T',
  'T.........#...2...#..........~~........T',
  'T....b....#.......#.....b....~~..,.....T',
  'T.........#...W...#..........~~........T',
  'T############################==########T',
  'T....S....#.......#......,...~~........T',
  'T.........#...3...#..........~~...r....T',
  'T..RRRRR..#.......#....S.....~~........T',
  'T..HHHHH..#...4...#..........~~........T',
  'T..HHDHH..#.......#...B......~~..b.....T',
  'T....#....#########..........~~........T',
  'T....#.........k.............~~........T',
  'T.cc.#.....,.........S.......~~...S....T',
  'T.cc.#.......b..........A....~~........T',
  'T....######################..~~........T',
  'T..S..........,.........,....~~...,....T',
  'T.......A.........S..........~~........T',
  'T............................~~........T',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTT~~TTTTTTTTT',
];

export const MAP_W = 40;
export const MAP_H = RAW.length;
export const MAP: string[] = RAW.map(r => r.padEnd(MAP_W, 'T').slice(0, MAP_W));

export const BLOCKING = new Set(['T', 'S', 'A', 'b', 'H', 'R', 'D', 'F', 'W', 'B', 'r', 'c', 'k', '1', '2', '3', '4', 's', '~']);

export type Point = { x: number; y: number };

export const START: Point = { x: 6, y: 8 };

// --- itens ---------------------------------------------------------------------
export type ItemId =
  | 'apple' | 'egg' | 'berry' | 'red flower' | 'yellow flower' | 'blue flower'
  | 'bread' | 'berry pie' | 'flower crown' | 'glasses' | 'bell' | 'bridge key' | 'map' | 'explorer pass';

export const ITEMS: Record<ItemId, { emoji: string; text: string }> = {
  apple: { emoji: '🍎', text: 'A red apple.' },
  egg: { emoji: '🥚', text: 'A fresh egg.' },
  berry: { emoji: '🫐', text: 'A sweet berry.' },
  'red flower': { emoji: '🌺', text: 'A red flower.' },
  'yellow flower': { emoji: '🌼', text: 'A yellow flower.' },
  'blue flower': { emoji: '💠', text: 'A blue flower.' },
  bread: { emoji: '🍞', text: 'Warm bread from Momo’s bakery.' },
  'berry pie': { emoji: '🥧', text: 'A berry pie. Wisplings love it!' },
  'flower crown': { emoji: '👑', text: 'A crown of flowers.' },
  glasses: { emoji: '👓', text: 'Elder Rowan’s glasses.' },
  bell: { emoji: '🔔', text: 'The festival bell.' },
  'bridge key': { emoji: '🗝️', text: 'The key to the Crystal Bridge.' },
  map: { emoji: '🗺️', text: 'A map of Sakura Valley.' },
  'explorer pass': { emoji: '🎫', text: 'Your explorer pass. It has a stamp.' },
};

/** Plural de cada item (auditoria 02/12: "berry" → "berries", pão é incontável). */
export const ITEM_PLURALS: Record<ItemId, string> = {
  apple: 'apples', egg: 'eggs', berry: 'berries', 'red flower': 'red flowers', 'yellow flower': 'yellow flowers',
  'blue flower': 'blue flowers', bread: 'loaves of bread', 'berry pie': 'berry pies', 'flower crown': 'flower crowns',
  glasses: 'glasses', bell: 'bells', 'bridge key': 'bridge keys', map: 'maps', 'explorer pass': 'explorer passes',
};
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "a blue flower", "three berries", "an egg", "a loaf of bread" — número por extenso até dez. */
export function itemPhrase(item: ItemId, n: number): string {
  if (n === 1) {
    if (item === 'bread') return 'a loaf of bread';
    if (item === 'glasses') return 'the glasses';
    return `${/^[aeiou]/.test(item) ? 'an' : 'a'} ${item}`;
  }
  return `${NUMBER_WORDS[n] ?? String(n)} ${ITEM_PLURALS[item]}`;
}
/** Só o plural, para "Likes apples." */
export const pluralOf = (item: ItemId) => ITEM_PLURALS[item];

export const RECIPES: { make: ItemId; needs: Partial<Record<ItemId, number>> }[] = [
  { make: 'flower crown', needs: { 'red flower': 1, 'yellow flower': 1, 'blue flower': 1 } },
  { make: 'berry pie', needs: { berry: 3, egg: 1 } },
];

// --- Wisplings ---------------------------------------------------------------------
export type WisplingId = 'lumi' | 'pebble' | 'sprout';

export const WISPLINGS: Record<WisplingId, { name: string; kind: string; personality: string; habitat: string; ability: string; abilityVerb: string; loves: ItemId; color: string }> = {
  lumi: { name: 'Lumi', kind: 'a little fox that glows', personality: 'curious and brave', habitat: 'the sky shrine', ability: 'Lumi can glow and wake up crystals.', abilityVerb: 'glow', loves: 'berry', color: '#fde68a' },
  pebble: { name: 'Pebble', kind: 'a tiny stone turtle', personality: 'calm and strong', habitat: 'the river rocks', ability: 'Pebble can push heavy rocks.', abilityVerb: 'push', loves: 'apple', color: '#a8a29e' },
  sprout: { name: 'Sprout', kind: 'a rabbit with leaf ears', personality: 'happy and kind', habitat: 'the flower fields', ability: 'Sprout can make flowers grow.', abilityVerb: 'grow', loves: 'blue flower', color: '#86efac' },
};

// --- personagens -----------------------------------------------------------------------
export type NpcId = 'rowan' | 'momo' | 'hana' | 'kai' | 'aya' | 'mei' | 'yuki' | 'ume' | 'mina' | 'kenji' | 'taro' | 'fern';

export interface NpcDef {
  id: NpcId;
  name: string;
  pos: Point;
  look: { kind: 'wolf' | 'bear' | 'hedgehog' | 'kid'; body: string; hair?: string; hat?: string; bag?: string; skin?: string };
  /** O que está fazendo agora (Present Continuous das missões A2). */
  doing?: string;
}

export const NPCS: NpcDef[] = [
  { id: 'rowan', name: 'Elder Rowan', pos: { x: 4, y: 6 }, look: { kind: 'wolf', body: '#64748b' } },
  { id: 'momo', name: 'Momo', pos: { x: 13, y: 6 }, look: { kind: 'bear', body: '#b45309' } },
  { id: 'hana', name: 'Hana', pos: { x: 22, y: 9 }, look: { kind: 'kid', body: '#f472b6', hair: '#1f2937', skin: '#fcd9b6' } },
  // No portão (doc 03, 02/12/2026: Kai mostra os cartões de idade da M02). Antes ficava em (7, 11).
  { id: 'kai', name: 'Kai', pos: { x: 20, y: 8 }, look: { kind: 'kid', body: '#22c55e', hair: '#78350f', skin: '#e8b48a' } },
  { id: 'aya', name: 'Aya', pos: { x: 33, y: 20 }, look: { kind: 'kid', body: '#fbbf24', hair: '#78350f', skin: '#e8b48a', hat: '#3b82f6', bag: '#facc15' } },
  { id: 'mei', name: 'Mei', pos: { x: 24, y: 21 }, look: { kind: 'kid', body: '#a78bfa', hair: '#111827', skin: '#fcd9b6', hat: '#ef4444', bag: '#facc15' } },
  { id: 'yuki', name: 'Yuki', pos: { x: 3, y: 15 }, look: { kind: 'kid', body: '#38bdf8', hair: '#f5f5f4', skin: '#fde3c8', hat: '#3b82f6', bag: '#22c55e' } },
  { id: 'ume', name: 'Grandma Ume', pos: { x: 6, y: 14 }, look: { kind: 'kid', body: '#7c3aed', hair: '#e5e7eb', skin: '#f1c9a5' }, doing: 'reading a book' },
  { id: 'mina', name: 'Mina', pos: { x: 26, y: 18 }, look: { kind: 'kid', body: '#fb923c', hair: '#b91c1c', skin: '#fcd9b6' }, doing: 'painting a picture' },
  { id: 'kenji', name: 'Kenji', pos: { x: 28, y: 11 }, look: { kind: 'kid', body: '#0ea5e9', hair: '#111827', skin: '#e8b48a' }, doing: 'fishing' },
  { id: 'taro', name: 'Taro', pos: { x: 23, y: 19 }, look: { kind: 'kid', body: '#84cc16', hair: '#451a03', skin: '#c68b5e' }, doing: 'sleeping' },
  { id: 'fern', name: 'Mrs. Fern', pos: { x: 6, y: 19 }, look: { kind: 'hedgehog', body: '#92400e' } },
];

// --- lugares com interação --------------------------------------------------------------
export type SpotId =
  | 'bigTree' | 'underBridge' | 'nextToWell' | 'lantern1' | 'lantern2' | 'lantern3' | 'lantern4'
  | 'bench' | 'oldRock' | 'shrine' | 'workbench' | 'coop' | 'crystalBridge' | 'gate';

export const SPOTS: Record<SpotId, Point> = {
  bigTree: { x: 24, y: 4 },
  underBridge: { x: 29, y: 14 },
  nextToWell: { x: 15, y: 12 },
  lantern1: { x: 10, y: 5 },
  lantern2: { x: 14, y: 10 },
  lantern3: { x: 14, y: 15 },
  lantern4: { x: 14, y: 17 },
  bench: { x: 22, y: 18 },
  oldRock: { x: 34, y: 15 },
  shrine: { x: 34, y: 3 },
  workbench: { x: 15, y: 20 },
  coop: { x: 2, y: 21 },
  crystalBridge: { x: 28, y: 4 },
  /** Portão no fim da M01 (a M02 ainda não existe: mostra a mensagem de continuidade). */
  gate: { x: 20, y: 7 },
};

export const LANTERN_COLORS: Record<'lantern1' | 'lantern2' | 'lantern3' | 'lantern4', { color: string; name: string; where: string }> = {
  lantern1: { color: '#ef4444', name: 'red', where: 'next to the bakery' },
  lantern2: { color: '#3b82f6', name: 'blue', where: 'near the well' },
  lantern3: { color: '#facc15', name: 'yellow', where: 'below the well on the map' },
  lantern4: { color: '#22c55e', name: 'green', where: 'near the workbench' },
};

// --- missões ------------------------------------------------------------------------------
export type MissionId = 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6' | 'm7' | 'coop';

export interface MissionDef {
  id: MissionId;
  title: string;
  level: 'A1' | 'A2';
  giver: NpcId;
  grammar: string[];
  vocabulary: string[];
  prompts: string[];
  minutes: number;
  cooperative?: boolean;
}

export const MISSIONS: MissionDef[] = [
  { id: 'm1', title: 'Hello, Sakura Valley!', level: 'A1', giver: 'rowan', grammar: ['Introductions: My name is … / I am …'], vocabulary: ['hello', 'my name is', 'nice to meet you', 'explorer'], prompts: ['What’s your name?', 'Are you an explorer?'], minutes: 4 },
  { id: 'm2', title: 'Hide-and-Seek Lights', level: 'A1', giver: 'rowan', grammar: ['There is / there are', 'Prepositions: behind, under, next to'], vocabulary: ['tree', 'bridge', 'well', 'light'], prompts: ['Where is the light?', 'It’s under the bridge!'], minutes: 5 },
  { id: 'm3', title: 'Momo’s Bakery', level: 'A1', giver: 'momo', grammar: ['Numbers and plurals', 'Can you … please?'], vocabulary: ['apple', 'egg', 'bread', 'two', 'three'], prompts: ['How many apples?', 'Can you help me, please?'], minutes: 5 },
  { id: 'm4', title: 'The Festival Lanterns', level: 'A1', giver: 'hana', grammar: ['Colors', 'Imperatives (light the …)', 'Prepositions: next to, near'], vocabulary: ['red', 'blue', 'yellow', 'green', 'lantern'], prompts: ['Which lantern is next?', 'Light the blue lantern!'], minutes: 4 },
  { id: 'm5', title: 'Where Is My Sister?', level: 'A1', giver: 'kai', grammar: ['Family', 'Possessives (her, his)', 'Have / has'], vocabulary: ['sister', 'hat', 'bag', 'blue', 'yellow'], prompts: ['Are you Aya?', 'She has a blue hat.'], minutes: 4 },
  { id: 'm6', title: 'Rowan’s Lost Glasses', level: 'A2', giver: 'rowan', grammar: ['Present Continuous', 'What are you doing?'], vocabulary: ['reading', 'painting', 'fishing', 'sleeping'], prompts: ['What is Mina doing?', 'She is painting.'], minutes: 6 },
  { id: 'm7', title: 'The Missing Festival Bell', level: 'A2', giver: 'rowan', grammar: ['Past Simple', 'Telling a story in order'], vocabulary: ['yesterday', 'saw', 'took', 'ran', 'hid', 'found'], prompts: ['What happened yesterday?', 'A fox took the bell.'], minutes: 7 },
  { id: 'coop', title: 'The Crystal Bridge', level: 'A1', giver: 'rowan', grammar: ['Asking for help', 'Where is …?', 'Follow me!'], vocabulary: ['crystal', 'key', 'bridge', 'island'], prompts: ['Where is the crystal?', 'Can you help me?'], minutes: 6, cooperative: true },
];

// Frases do chat seguro (só estas existem; nada de texto livre).
export const QUICK_PHRASES: { text: string; level: 'A1' | 'A2' }[] = [
  { text: 'Hello!', level: 'A1' },
  { text: 'Follow me!', level: 'A1' },
  { text: 'Where are you?', level: 'A1' },
  { text: 'Can you help me?', level: 'A1' },
  { text: 'I found it!', level: 'A1' },
  { text: 'Wait for me!', level: 'A1' },
  { text: 'Come here!', level: 'A1' },
  { text: 'Let’s go!', level: 'A1' },
  { text: 'Thank you!', level: 'A1' },
  { text: 'Great job!', level: 'A1' },
  { text: 'Where is the crystal?', level: 'A1' },
  { text: 'I have the key!', level: 'A1' },
  { text: 'What are you doing?', level: 'A2' },
  { text: 'I’m looking for the key.', level: 'A2' },
  { text: 'Let’s go to the island together!', level: 'A2' },
];

// --- criação do personagem -------------------------------------------------------------------
// O valor é gravado no save: 'twin tails' fica como id; a tela mostra "pigtails" (auditoria 02/12).
export const HAIR_STYLES = ['short', 'long', 'twin tails', 'spiky'] as const;
export const HAIR_STYLE_LABELS: Record<string, string> = { short: 'short', long: 'long', 'twin tails': 'pigtails', spiky: 'spiky' };
export const HAIR_COLORS = ['#111827', '#78350f', '#f59e0b', '#ef4444', '#a78bfa', '#f9a8d4', '#e5e7eb'];
export const EYE_COLORS = ['#1e293b', '#0ea5e9', '#16a34a', '#a16207', '#7c3aed'];
export const SKIN_TONES = ['#fde3c8', '#f1c9a5', '#e8b48a', '#c68b5e', '#8d5a3b'];
export const OUTFITS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#f97316', '#0f766e'];
export const ACCESSORIES = ['none', 'hat', 'flower', 'glasses', 'scarf'] as const;
export const CLASSES = [
  { id: 'explorer', name: 'Explorer', text: 'Explorers love maps and secrets.' },
  { id: 'mage', name: 'Mage', text: 'Mages know magic words.' },
  { id: 'ranger', name: 'Ranger', text: 'Rangers help animals.' },
  { id: 'healer', name: 'Healer', text: 'Healers take care of everyone.' },
] as const;

/** Nome em inglês de cada cor das paletas (leitor de tela e botões de cachecol). */
export const COLOR_NAMES: Record<string, string> = {
  '#111827': 'black', '#78350f': 'brown', '#f59e0b': 'orange', '#ef4444': 'red', '#a78bfa': 'purple', '#f9a8d4': 'pink',
  '#e5e7eb': 'gray', '#1e293b': 'dark gray', '#0ea5e9': 'blue', '#16a34a': 'green', '#a16207': 'brown', '#7c3aed': 'purple',
  '#fde3c8': 'light', '#f1c9a5': 'light medium', '#e8b48a': 'medium', '#c68b5e': 'medium dark', '#8d5a3b': 'dark',
  '#2563eb': 'blue', '#dc2626': 'red', '#9333ea': 'purple', '#f97316': 'orange', '#0f766e': 'teal',
  '#f43f5e': 'red', '#22c55e': 'green',
};
export const colorName = (hex: string) => COLOR_NAMES[hex.toLowerCase()] ?? 'color';

export type HairStyle = typeof HAIR_STYLES[number];
export type Accessory = typeof ACCESSORIES[number];
export type ClassId = typeof CLASSES[number]['id'];

export interface Avatar { hair: HairStyle; hairColor: string; eyes: string; skin: string; outfit: string; accessory: Accessory; cls: ClassId }
