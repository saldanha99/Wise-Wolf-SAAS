// Little Chef: a criança monta a pizza que o cliente pede em inglês.
//
// Não é quiz: o pedido é o enunciado e a pizza é a resposta. Se algo sai
// errado, o cliente reclama em inglês ("I asked for TWO tomatoes!") e a
// criança conserta — não existe tela de "errou".

import { seededShuffle, type KidsLevel } from './content';

export type Topping =
  | 'cheese' | 'tomato' | 'mushroom' | 'olive' | 'pepper' | 'egg'
  | 'bacon' | 'corn' | 'pineapple' | 'onion' | 'basil';
export type Drink = 'water' | 'orange juice' | 'lemonade' | 'milk';
export type Size = 'small' | 'big';

export interface ToppingInfo { emoji: string; counted: boolean; one: string; many: string; pt: string }

export const TOPPINGS: Record<Topping, ToppingInfo> = {
  cheese: { emoji: '🧀', counted: false, one: 'cheese', many: 'cheese', pt: 'queijo' },
  tomato: { emoji: '🍅', counted: true, one: 'tomato', many: 'tomatoes', pt: 'tomate' },
  mushroom: { emoji: '🍄', counted: true, one: 'mushroom', many: 'mushrooms', pt: 'cogumelo' },
  olive: { emoji: '🫒', counted: true, one: 'olive', many: 'olives', pt: 'azeitona' },
  pepper: { emoji: '🫑', counted: true, one: 'pepper', many: 'peppers', pt: 'pimentão' },
  egg: { emoji: '🥚', counted: true, one: 'egg', many: 'eggs', pt: 'ovo' },
  bacon: { emoji: '🥓', counted: false, one: 'bacon', many: 'bacon', pt: 'bacon' },
  corn: { emoji: '🌽', counted: false, one: 'corn', many: 'corn', pt: 'milho' },
  pineapple: { emoji: '🍍', counted: false, one: 'pineapple', many: 'pineapple', pt: 'abacaxi' },
  onion: { emoji: '🧅', counted: false, one: 'onions', many: 'onions', pt: 'cebola' },
  basil: { emoji: '🌿', counted: false, one: 'basil', many: 'basil', pt: 'manjericão' },
};

export const DRINKS: Record<Drink, string> = { water: '💧', 'orange juice': '🧃', lemonade: '🍋', milk: '🥛' };

export const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];

export interface Order {
  id: string;
  level: KidsLevel;
  /** Quantidade pedida: itens contados de 1 a 5; os outros valem 1 (presença). */
  toppings: Partial<Record<Topping, number>>;
  without: Topping[];
  size: Size | null;
  drink: Drink | null;
  text: string;
  /** Na escuta (nível 4+), o texto fica escondido até a criança pedir. */
  listeningOnly: boolean;
}

export interface PizzaState {
  toppings: Partial<Record<Topping, number>>;
  size: Size | null;
  drink: Drink | null;
}

export const emptyPizza = (): PizzaState => ({ toppings: {}, size: null, drink: null });

const COUNTED = (Object.keys(TOPPINGS) as Topping[]).filter(t => TOPPINGS[t].counted);
const PLAIN = (Object.keys(TOPPINGS) as Topping[]).filter(t => !TOPPINGS[t].counted && t !== 'cheese');

function phrase(t: Topping, n: number): string {
  const info = TOPPINGS[t];
  if (!info.counted) return info.many;
  return n === 1 ? `one ${info.one}` : `${NUMBER_WORDS[n]} ${info.many}`;
}

function listJoin(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Pedido do cliente. Mesma semente, mesmo pedido. */
export function generateOrder(level: KidsLevel, seed: string): Order {
  const rnd = (() => { let s = 0; for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0; return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 2 ** 32; }; })();
  const pick = <T,>(items: T[]) => items[Math.floor(rnd() * items.length)];
  const toppings: Partial<Record<Topping, number>> = {};
  const without: Topping[] = [];
  let size: Size | null = null;
  let drink: Drink | null = null;

  if (level === 1) {
    toppings[pick(['cheese', ...PLAIN] as Topping[])] = 1;
  } else {
    if (rnd() < 0.75) toppings.cheese = 1;
    const maxCount = level === 2 ? 3 : 5;
    const countedKinds = level >= 4 ? 2 : 1;
    seededShuffle(COUNTED, `${seed}-c`).slice(0, countedKinds).forEach(t => { toppings[t] = 1 + Math.floor(rnd() * maxCount); });
    if (level >= 3) toppings[pick(PLAIN)] = 1;
    if (level >= 3) size = rnd() < 0.5 ? 'small' : 'big';
    if (level >= 3 && rnd() < 0.6) {
      const notChosen = PLAIN.filter(t => !toppings[t]);
      without.push(pick(notChosen));
    }
    if (level >= 5) drink = pick(Object.keys(DRINKS) as Drink[]);
  }

  const parts = (Object.keys(toppings) as Topping[]).map(t => phrase(t, toppings[t]!));
  const sizeWord = size ? `${size} ` : '';
  const openers = level >= 4 ? ['Can I have', 'I’d like', 'I want'] : ['I want'];
  let text: string;
  if (level === 1) text = `${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}, please!`;
  else {
    const opener = pick(openers);
    const ask = `${opener} a ${sizeWord}pizza with ${listJoin(parts)}`;
    text = `${ask}, please${opener === 'Can I have' ? '?' : '!'}`;
    if (without.length) text += ` No ${TOPPINGS[without[0]].many}!`;
    if (drink) text += ` And ${drink === 'orange juice' ? 'an orange juice' : `a glass of ${drink}`}, please.`;
  }
  return { id: seed, level, toppings, without, size, drink, text, listeningOnly: level >= 4 };
}

export type Problem =
  | { kind: 'missing'; topping: Topping }
  | { kind: 'count'; topping: Topping; want: number; got: number }
  | { kind: 'unwanted'; topping: Topping }
  | { kind: 'extra'; topping: Topping }
  | { kind: 'size'; want: Size }
  | { kind: 'drink'; want: Drink };

export function checkPizza(order: Order, pizza: PizzaState): Problem[] {
  const problems: Problem[] = [];
  (Object.keys(order.toppings) as Topping[]).forEach(t => {
    const want = order.toppings[t]!;
    const got = pizza.toppings[t] ?? 0;
    if (got === 0) problems.push({ kind: 'missing', topping: t });
    else if (TOPPINGS[t].counted && got !== want) problems.push({ kind: 'count', topping: t, want, got });
  });
  (Object.keys(pizza.toppings) as Topping[]).forEach(t => {
    if (!pizza.toppings[t] || order.toppings[t]) return;
    problems.push(order.without.includes(t) ? { kind: 'unwanted', topping: t } : { kind: 'extra', topping: t });
  });
  if (order.size && pizza.size !== order.size) problems.push({ kind: 'size', want: order.size });
  if (order.drink && pizza.drink !== order.drink) problems.push({ kind: 'drink', want: order.drink });
  return problems;
}

/** O que o cliente diz sobre o primeiro problema — em inglês, sem humilhar. */
export function complaint(p: Problem): { en: string; pt: string } {
  const info = 'topping' in p ? TOPPINGS[p.topping] : null;
  switch (p.kind) {
    case 'missing': return { en: `Where is the ${info!.counted ? info!.one : info!.many}? I want ${info!.many}!`, pt: `Faltou ${info!.pt}.` };
    case 'count': return p.got < p.want
      ? { en: `I asked for ${NUMBER_WORDS[p.want]} ${p.want === 1 ? info!.one : info!.many}! I need more.`, pt: `Pediu ${p.want}; tem ${p.got}. Ponha mais.` }
      : { en: `Too many ${info!.many}! I asked for ${NUMBER_WORDS[p.want]}.`, pt: `Pediu ${p.want}; tem ${p.got}. Tire alguns.` };
    case 'unwanted': return { en: `Oh no! No ${info!.many}, please!`, pt: `O cliente NÃO quer ${info!.pt}.` };
    case 'extra': return { en: `Hmm, I didn’t ask for ${info!.many}.`, pt: `O cliente não pediu ${info!.pt}.` };
    case 'size': return { en: `I wanted a ${p.want} pizza!`, pt: p.want === 'big' ? 'Ele pediu pizza grande.' : 'Ele pediu pizza pequena.' };
    case 'drink': return { en: `And my ${p.want}, please!`, pt: 'Faltou a bebida certa.' };
  }
}

/** Moedas: pedido certo de primeira e sem demora vale mais. */
export function coinsFor(firstTry: boolean, patience: number): number {
  return 10 + (firstTry ? 5 : 0) + Math.round(Math.max(0, Math.min(1, patience)) * 5);
}
