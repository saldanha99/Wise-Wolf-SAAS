import { describe, expect, it } from 'vitest';
import { hubStudioBrandTokens, parseHex, rgbToOklch, WISE_WOLF_BRAND } from './brandTokens';

const SAMPLES = ['#CC213B', '#FFD400', '#7FDBFF', '#00A86B', '#6D28D9', '#000066', '#FF7F00', '#F5F5F5', '#111111', '#E91E63'];

describe('tokens do white label', () => {
  it('Wise Wolf sem marca: vermelho do W mantido e AA nos pares de uso', () => {
    const t = hubStudioBrandTokens(WISE_WOLF_BRAND)!;
    const [L, C, H] = rgbToOklch(parseHex('#CC213B')!);
    expect(t.vars['--hs-brand-red']).toBe(`oklch(${L.toFixed(3)} ${C.toFixed(3)} ${H.toFixed(1)})`);
    expect(t.onAccentIsDark).toBe(false);
    for (const v of Object.values(t.checks)) expect(v).toBeGreaterThanOrEqual(4.5);
  });

  for (const mode of ['dark', 'light'] as const) {
    it(`qualquer cor de cliente fica AA no tema ${mode}`, () => {
      for (const primary of SAMPLES) {
        const t = hubStudioBrandTokens({ primary, base: '#0B2545' }, mode)!;
        for (const [pair, ratio] of Object.entries(t.checks)) {
          expect(ratio, `${primary} ${mode} ${pair}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('cor clara (amarelo) usa texto escuro no botão em vez de escurecer a marca', () => {
    expect(hubStudioBrandTokens({ primary: '#FFD400' })!.onAccentIsDark).toBe(true);
  });

  it('erro nunca na matiz da marca', () => {
    const orange = hubStudioBrandTokens({ primary: '#FF7F00' })!;
    expect(orange.vars['--hs-error']).toMatch(/ 355\.0\)$/);
    expect(hubStudioBrandTokens(WISE_WOLF_BRAND)!.vars['--hs-error']).toMatch(/ 40\.0\)$/);
  });

  it('cor inválida não gera tema', () => {
    expect(hubStudioBrandTokens({ primary: 'vermelho' })).toBeNull();
  });
});
