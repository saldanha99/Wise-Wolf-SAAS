// Toda arte citada no catálogo existe em public/ (arquivo faltando = imagem quebrada no celular).
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_IMAGE, COMPANION_IMAGE, PASS_IMAGE, PORTRAITS, REGION_IMAGE } from './portraits';
import { CAMPAIGN } from './missions/pilot';

describe('arte do Codex', () => {
  it('todo caminho do catálogo existe em public/', () => {
    const all = [PORTRAITS, PASS_IMAGE, REGION_IMAGE, COMPANION_IMAGE, ANIMAL_IMAGE].flatMap(o => Object.values(o) as string[]);
    expect(all.filter(p => !existsSync(`public${p}`))).toEqual([]);
  });
  it('toda missão da campanha tem cenário', () => {
    expect(CAMPAIGN.filter(m => !m.region).map(m => m.id)).toEqual([]);
  });
});
