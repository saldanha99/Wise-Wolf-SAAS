import { describe, expect, it } from 'vitest';
import {
  FURNITURE, ROOMS, SPOTS, allHouseLines, buildHouseRounds, judgeHouseTap, objectsForLevel, roomAt, spotById, thingsInScene,
} from './house';
import { MISSIONS, NPCS, PLACES, allCityLines, judgeCityAnswer, missionFor, shuffledOptions } from './city';
import { GAME_CARDS, levelFromQuery } from './catalog';
import { fpsDecision, initialQuality, wants2D } from './perf';
import { fnv1a, voiceKey } from './voice';
import type { KidsLevel } from '../kids/content';

describe('Casa do Wolfie', () => {
  it('cada objeto fica dentro do cômodo declarado', () => {
    for (const o of FURNITURE) {
      const [x, z] = o.pos;
      // objetos de parede ficam na borda: dá folga de 0,1
      const room = roomAt(Math.max(-7.99, Math.min(7.99, x)), Math.max(-5.99, Math.min(5.99, z)));
      expect(room, o.id).toBe(o.room);
    }
  });

  it('nível 1 só pede palavras básicas e nunca cômodo', () => {
    const rounds = buildHouseRounds(1, 'seed-a', 10);
    expect(rounds.every(r => r.kind === 'find')).toBe(true);
    const basic = new Set(objectsForLevel(1).map(o => o.id));
    for (const r of rounds) if (r.kind === 'find') expect(basic.has(r.objectId)).toBe(true);
  });

  it('A1 2–3 mistura cômodos; A2 traz preposições', () => {
    expect(buildHouseRounds(2, 's', 9).some(r => r.kind === 'room')).toBe(true);
    const a2 = buildHouseRounds(4, 's', 9);
    expect(a2.filter(r => r.kind === 'where').length).toBeGreaterThanOrEqual(5);
    expect(a2.some(r => r.kind === 'find')).toBe(true);
  });

  it('é determinístico e não repete o mesmo pedido em seguida', () => {
    for (const level of [1, 2, 3, 4, 5] as KidsLevel[]) {
      const a = buildHouseRounds(level, 'x', 12).map(r => r.id);
      expect(buildHouseRounds(level, 'x', 12).map(r => r.id)).toEqual(a);
      for (let i = 1; i < a.length; i++) expect(a[i], `nível ${level}`).not.toBe(a[i - 1]);
    }
  });

  it('A2: a coisa não volta seguida', () => {
    const r = buildHouseRounds(5, 'y', 12).filter(x => x.kind === 'where');
    for (let i = 1; i < r.length; i++) {
      if (r[i].kind === 'where' && r[i - 1].kind === 'where') expect((r[i] as any).thing).not.toBe((r[i - 1] as any).thing);
    }
  });

  it('acerto e erro de objeto', () => {
    const round = buildHouseRounds(1, 'z', 1)[0];
    if (round.kind !== 'find') throw new Error('esperava find');
    expect(judgeHouseTap(round, { type: 'object', objectId: round.objectId })?.correct).toBe(true);
    const other = objectsForLevel(1).find(o => o.id !== round.objectId)!;
    const wrong = judgeHouseTap(round, { type: 'object', objectId: other.id })!;
    expect(wrong.correct).toBe(false);
    expect(wrong.line.text).toBe(`That's the ${other.en}.`);
    expect(wrong.pt).toContain(other.en);
  });

  it('A2: a pista falsa é errada e explica a preposição', () => {
    const round = buildHouseRounds(4, 'w', 3).find(r => r.kind === 'where')!;
    if (round.kind !== 'where') throw new Error();
    expect(round.targetSpot).not.toBe(round.decoySpot);
    expect(thingsInScene(round)).toHaveLength(2);
    expect(judgeHouseTap(round, { type: 'thing', spotId: round.targetSpot })?.correct).toBe(true);
    const decoy = judgeHouseTap(round, { type: 'thing', spotId: round.decoySpot })!;
    expect(decoy.correct).toBe(false);
    expect(decoy.pt).toContain(spotById(round.targetSpot).prep);
  });

  it('pt-BR: concordância nas explicações', () => {
    const all: string[] = [];
    for (const level of [1, 2, 3, 4, 5] as KidsLevel[]) {
      for (const r of buildHouseRounds(level, 'pt', 12)) {
        all.push(r.promptPt);
        if (r.kind === 'find') for (const o of FURNITURE) all.push(judgeHouseTap(r, { type: 'object', objectId: o.id })!.pt);
        if (r.kind === 'where') {
          all.push(judgeHouseTap(r, { type: 'thing', spotId: r.decoySpot })!.pt);
          all.push(judgeHouseTap(r, { type: 'object', objectId: 'sofa' })!.pt);
        }
      }
    }
    const text = all.join('\n');
    expect(text).not.toMatch(/Esse é a |o objeto|Esse está|meu bola|meu xícara|minha gato|Esse bola|Essa gato/);
    expect(text).toMatch(/Essa bola está|Esse gato está|Esses sapatos estão|Ache minha bola|Ache meus sapatos/);
  });

  it('cômodo: entrar em outro no caminho não é erro', () => {
    const round = buildHouseRounds(2, 's', 9).find(r => r.kind === 'room')!;
    if (round.kind !== 'room') throw new Error();
    const other = ROOMS.find(r => r.id !== round.roomId)!;
    expect(judgeHouseTap(round, { type: 'room', roomId: other.id })).toBeNull();
    expect(judgeHouseTap(round, { type: 'room', roomId: round.roomId })?.correct).toBe(true);
  });

  it('todo lugar das coisas aponta para um móvel que existe', () => {
    for (const s of SPOTS) expect(FURNITURE.some(f => f.id === s.ref), s.id).toBe(true);
  });

  it('toda fala de rodada e de correção tem áudio na lista', () => {
    const texts = new Set(allHouseLines().map(l => l.text));
    for (const level of [1, 2, 3, 4, 5] as KidsLevel[]) {
      for (const r of buildHouseRounds(level, 'audio', 12)) {
        expect(texts.has(r.prompt.text), r.prompt.text).toBe(true);
        if (r.kind === 'where') {
          const fb = judgeHouseTap(r, { type: 'thing', spotId: r.decoySpot })!;
          expect(texts.has(fb.line.text), fb.line.text).toBe(true);
        }
      }
    }
  });
});

describe('Missão na Cidade', () => {
  it('cada passo tem morador e lugar que existem e 3 opções diferentes', () => {
    for (const m of MISSIONS) {
      for (const s of m.steps) {
        expect(NPCS[s.npc], s.id).toBeTruthy();
        expect(PLACES.some(p => p.id === s.place), s.id).toBe(true);
        expect(new Set(s.options.map(o => o.text)).size).toBe(3);
        for (const o of s.options.slice(1)) expect(o.whyPt, `${s.id}: ${o.text}`).toBeTruthy();
      }
    }
  });

  it('A1 e A2 têm missão própria', () => {
    expect(missionFor('A1').stage).toBe('A1');
    expect(missionFor('A2').stage).toBe('A2');
  });

  it('a certa não fica sempre na mesma posição', () => {
    const positions = new Set<number>();
    for (const m of MISSIONS) for (const s of m.steps) positions.add(shuffledOptions(s, 'seed').findIndex(o => o.correct));
    expect(positions.size).toBeGreaterThan(1);
  });

  it('acerto devolve a fala do morador; erro explica em português', () => {
    const step = MISSIONS[0].steps[0];
    expect(judgeCityAnswer(step, step.options[0].text)).toMatchObject({ correct: true });
    const wrong = judgeCityAnswer(step, step.options[1].text);
    expect(wrong.correct).toBe(false);
    expect(wrong.pt).toBe(step.options[1].whyPt);
    expect(wrong.line.voice).toBe(NPCS[step.npc].voice);
  });

  it('o morador fica fora do prédio (dá para chegar perto)', () => {
    for (const p of PLACES) {
      if (!p.size[0]) continue;
      const [cx, cz] = p.pos; const [w, d] = p.size; const [nx, nz] = p.npcPos;
      const inside = Math.abs(nx - cx) < w / 2 && Math.abs(nz - cz) < d / 2;
      expect(inside, p.id).toBe(false);
    }
  });

  it('as falas da cidade não se repetem na lista de áudio', () => {
    const lines = allCityLines();
    expect(new Set(lines.map(voiceKey)).size).toBe(lines.length);
  });
});

describe('catálogo, desempenho e voz', () => {
  it('nível pelo link do professor', () => {
    expect(levelFromQuery('?nivel=A1')).toBe(1);
    expect(levelFromQuery('?nivel=a2')).toBe(4);
    expect(levelFromQuery('?nivel=3')).toBe(3);
    expect(levelFromQuery('?nivel=9')).toBeNull();
    expect(levelFromQuery('')).toBeNull();
  });

  it('cards jogáveis têm rota; "em breve" não', () => {
    for (const c of GAME_CARDS) {
      if (c.status === 'soon') expect(c.href).toBe('');
      else expect(c.href.startsWith('/')).toBe(true);
    }
    expect(GAME_CARDS.filter(c => c.is3d && c.status === 'new').map(c => c.track).sort()).toEqual(['kids', 'teens']);
  });

  it('qualidade e 2D', () => {
    expect(initialQuality({ webgl: true, memory: 2, reducedMotion: false })).toBe('low');
    expect(initialQuality({ webgl: true, memory: 8, cores: 8, reducedMotion: false })).toBe('high');
    expect(wants2D('', { webgl: false, reducedMotion: false })).toBe(true);
    expect(wants2D('?modo=2d', { webgl: true, reducedMotion: false })).toBe(true);
    expect(fpsDecision([10, 50, 22, 20], 'high')).toBe('downgrade');
    expect(fpsDecision([10, 15, 14], 'low')).toBe('suggest2d');
    expect(fpsDecision([5, 58, 60], 'high')).toBe('ok');
    expect(fpsDecision([5], 'low')).toBe('ok');
  });

  it('chave do áudio é estável', () => {
    expect(fnv1a('')).toBe('811c9dc5');
    expect(voiceKey({ text: 'Find the  bed. ', voice: 'cedar' })).toBe(voiceKey({ text: 'Find the bed.', voice: 'cedar' }));
  });
});
