import { describe, expect, it } from 'vitest';
import { checkPizza, coinsFor, complaint, emptyPizza, generateOrder, TOPPINGS, type PizzaState, type Topping } from './chef';
import type { KidsLevel } from './content';

const LEVELS: KidsLevel[] = [1, 2, 3, 4, 5];
const perfect = (o: ReturnType<typeof generateOrder>): PizzaState => ({ toppings: { ...o.toppings }, size: o.size, drink: o.drink });

describe('Little Chef — pedidos', () => {
  it('a pizza feita exatamente como pedido não tem problema, em todos os níveis', () => {
    LEVELS.forEach(level => {
      for (let i = 0; i < 60; i++) {
        const o = generateOrder(level, `s${level}-${i}`);
        expect(checkPizza(o, perfect(o)), o.text).toEqual([]);
        expect(Object.keys(o.toppings).length).toBeGreaterThan(0);
        o.without.forEach(t => expect(o.toppings[t], o.text).toBeUndefined());
      }
    });
  });

  it('o texto do pedido cita cada ingrediente, o tamanho, o "no" e a bebida', () => {
    LEVELS.forEach(level => {
      for (let i = 0; i < 40; i++) {
        const o = generateOrder(level, `t${level}-${i}`);
        const text = o.text.toLowerCase();
        (Object.keys(o.toppings) as Topping[]).forEach(t => expect(text, o.text).toContain(TOPPINGS[t].counted && o.toppings[t] === 1 ? TOPPINGS[t].one : TOPPINGS[t].many));
        if (o.size) expect(text).toContain(o.size);
        if (o.without.length) expect(text).toContain(`no ${TOPPINGS[o.without[0]].many}`);
        if (o.drink) expect(text).toContain(o.drink);
      }
    });
  });

  it('níveis crescem: 1 só um ingrediente; 3+ tem tamanho; 4+ é só escuta; 5 tem bebida', () => {
    expect(Object.keys(generateOrder(1, 'a').toppings)).toHaveLength(1);
    expect(generateOrder(3, 'a').size).not.toBeNull();
    expect(generateOrder(2, 'a').listeningOnly).toBe(false);
    expect(generateOrder(4, 'a').listeningOnly).toBe(true);
    expect(generateOrder(5, 'a').drink).not.toBeNull();
  });

  it('mesma semente, mesmo pedido', () => {
    expect(generateOrder(3, 'x').text).toBe(generateOrder(3, 'x').text);
  });
});

describe('Little Chef — o cliente reclama em inglês', () => {
  const order = { id: 'o', level: 3 as KidsLevel, toppings: { cheese: 1, tomato: 2 }, without: ['onion' as Topping], size: 'big' as const, drink: null, text: '', listeningOnly: false };

  it('falta, quantidade, o que não queria, sobra e tamanho', () => {
    const p = checkPizza(order, { toppings: { tomato: 3, onion: 1, corn: 1 }, size: 'small', drink: null });
    expect(p.map(x => x.kind).sort()).toEqual(['count', 'extra', 'missing', 'size', 'unwanted']);
    expect(complaint({ kind: 'count', topping: 'tomato', want: 2, got: 3 }).en).toBe('Too many tomatoes! I asked for two.');
    expect(complaint({ kind: 'count', topping: 'tomato', want: 2, got: 1 }).en).toBe('I asked for two tomatoes! I need more.');
    expect(complaint({ kind: 'unwanted', topping: 'onion' }).en).toBe('Oh no! No onions, please!');
    expect(complaint({ kind: 'missing', topping: 'cheese' }).en).toBe('Where is the cheese? I want cheese!');
  });

  it('pizza vazia: tudo falta', () => {
    expect(checkPizza(order, emptyPizza()).filter(x => x.kind === 'missing')).toHaveLength(2);
  });

  it('acertar de primeira e rápido rende mais moedas', () => {
    expect(coinsFor(true, 1)).toBe(20);
    expect(coinsFor(false, 0)).toBe(10);
  });
});
