// White label do Estúdio: gera os tokens --hs-* a partir da cor do cliente (professor ou escola),
// com contraste AA garantido por cálculo (não por "tom parecido"). Sem marca do cliente, vale a
// Wise Wolf (#CC213B vermelho do W, #000066 marinho de "LANGUAGES"). Inspirado no applyBrandTheme
// do MotoFix (lido, não copiado), mas em OKLCH e com verificação de contraste.

export type Oklch = [number, number, number];

const toLin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const fromLin = (c: number) => { const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, v)) * 255); };

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToOklch([r8, g8, b8]: [number, number, number]): Oklch {
  const [r, g, b] = [r8, g8, b8].map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

export function oklchToRgb([L, C, H]: Oklch): [number, number, number] {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const luminance = (rgb: [number, number, number]) => { const [r, g, b] = rgb.map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const css = ([L, C, H]: Oklch, alpha?: number) => `oklch(${L.toFixed(3)} ${C.toFixed(3)} ${H.toFixed(1)}${alpha != null ? ` / ${alpha}` : ''})`;
const clampL = (v: number) => Math.min(0.98, Math.max(0.05, v));

export const WISE_WOLF_BRAND = { primary: '#CC213B', base: '#000066' };
const WHITE: [number, number, number] = [255, 255, 255];

export interface HubBrandTokens {
  vars: Record<string, string>;
  /** Pares checados (para testes e para a prévia ao vivo do assistente). */
  checks: Record<string, number>;
  onAccentIsDark: boolean;
}

/**
 * Tokens do Estúdio para uma marca. `primary` = cor do CTA; `base` = cor que tinge os fundos
 * (opcional; sem ela usa a matiz do marinho Wise Wolf). Garante AA (≥ 4,5:1) em:
 * texto do botão × botão, texto de destaque × fundo, texto × fundo, texto secundário × superfície.
 */
export function hubStudioBrandTokens(brand: { primary: string; base?: string | null } = WISE_WOLF_BRAND, mode: 'dark' | 'light' = 'dark'): HubBrandTokens | null {
  const prgb = parseHex(brand.primary);
  if (!prgb) return null;
  const [pL, pC, pH] = rgbToOklch(prgb);
  const baseRgb = brand.base ? parseHex(brand.base) : parseHex(WISE_WOLF_BRAND.base);
  const baseHue = baseRgb ? rgbToOklch(baseRgb)[2] : 264.1;
  const baseChroma = baseRgb ? Math.min(0.07, rgbToOklch(baseRgb)[1] * 0.45) : 0.06;

  // Botão: branco por cima se der AA (escurecendo a cor se preciso); senão texto escuro.
  let primary: Oklch = [pL, pC, pH];
  let onAccentIsDark = false;
  const darkInk: Oklch = [0.2, Math.min(0.08, baseChroma + 0.02), baseHue];
  if (contrast(oklchToRgb(primary), WHITE) < 4.5) {
    const canDarkInk = contrast(oklchToRgb(primary), oklchToRgb(darkInk)) >= 4.5;
    if (canDarkInk && pL >= 0.7) onAccentIsDark = true;
    else { let L = pL; while (L > 0.2 && contrast(oklchToRgb([L, pC, pH]), WHITE) < 4.5) L -= 0.01; primary = [L, pC, pH]; }
  }
  const onAccent = onAccentIsDark ? darkInk : ([1, 0, 0] as Oklch);
  const hover: Oklch = [clampL(primary[0] + (onAccentIsDark ? 0.05 : -0.06)), primary[1], pH];
  const deep: Oklch = [clampL(primary[0] - 0.15), Math.min(primary[1], 0.16), pH];

  const dark = mode === 'dark';
  const bg: Oklch = dark ? [0.155, baseChroma, baseHue] : [0.985, 0.004, baseHue];
  const surface: Oklch = dark ? [0.205, baseChroma + 0.01, baseHue] : [1, 0, 0];
  const surface2: Oklch = dark ? [0.25, baseChroma + 0.015, baseHue] : [0.955, 0.012, baseHue];
  const text: Oklch = dark ? [0.97, 0.008, baseHue] : [0.22, Math.min(0.08, baseChroma + 0.02), baseHue];
  let muted: Oklch = dark ? [0.8, 0.03, baseHue] : [0.45, 0.05, baseHue];
  while (contrast(oklchToRgb(muted), oklchToRgb(surface2)) < 4.5) muted = [clampL(muted[0] + (dark ? 0.02 : -0.02)), muted[1], muted[2]];

  // Texto de destaque na cor da marca, ajustado até 4,5:1 sobre o fundo.
  let accentText: Oklch = dark ? [Math.max(0.72, pL), Math.min(pC, 0.17), pH] : [Math.min(0.5, pL), pC, pH];
  while (contrast(oklchToRgb(accentText), oklchToRgb(bg)) < 4.5 && accentText[0] > 0.05 && accentText[0] < 0.98) {
    accentText = [clampL(accentText[0] + (dark ? 0.02 : -0.02)), accentText[1], accentText[2]];
  }

  // Erro nunca na matiz da marca: 40 por padrão (WW = 20,3°, a 19,7° dele); marca a menos de 18° do 40 → 355.
  const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const errorHue = hueGap(pH, 40) < 18 ? 355 : 40;
  const error: Oklch = dark ? [0.74, 0.16, errorHue] : [0.52, 0.18, errorHue];

  const vars: Record<string, string> = {
    '--hs-brand-red': css(primary),
    '--hs-brand-red-hover': css(hover),
    '--hs-brand-red-deep': css(deep),
    '--hs-brand-navy': baseRgb ? css(rgbToOklch(baseRgb)) : css([0.231, 0.16, 264.1]),
    '--hs-hue': baseHue.toFixed(1),
    '--hs-bg': css(bg),
    '--hs-surface': css(surface),
    '--hs-surface-2': css(surface2),
    '--hs-glass': css(surface, 0.8),
    '--hs-text': css(text),
    '--hs-muted': css(muted),
    '--hs-accent': css(primary),
    '--hs-accent-text': css(accentText),
    '--hs-on-accent': css(onAccent),
    '--hs-grad': `linear-gradient(135deg, ${css(primary)}, ${css(deep)})`,
    '--hs-glow': `0 12px 36px ${css(primary, 0.35)}`,
    '--hs-error': css(error),
    '--tenant-primary-rgb': oklchToRgb(primary).join(' '),
  };
  const checks = {
    onAccent_vs_accent: contrast(oklchToRgb(onAccent), oklchToRgb(primary)),
    accentText_vs_bg: contrast(oklchToRgb(accentText), oklchToRgb(bg)),
    text_vs_bg: contrast(oklchToRgb(text), oklchToRgb(bg)),
    muted_vs_surface2: contrast(oklchToRgb(muted), oklchToRgb(surface2)),
    error_vs_surface: contrast(oklchToRgb(error), oklchToRgb(surface)),
  };
  return { vars, checks, onAccentIsDark };
}

/**
 * Marca ativa do Estúdio. Hoje: Wise Wolf. No staging, `?marca=%23RRGGBB&base=%23RRGGBB` mostra a prévia
 * do white label (fase multi-tenant: a cor e a logo virão da conta do professor/escola).
 */
export function hubActiveBrand(search = typeof window !== 'undefined' ? window.location.search : ''): { primary: string; base: string | null; preview: boolean } {
  const q = new URLSearchParams(search);
  const primary = q.get('marca');
  if (primary && parseHex(primary)) return { primary, base: parseHex(q.get('base') || '') ? q.get('base') : null, preview: true };
  return { primary: WISE_WOLF_BRAND.primary, base: WISE_WOLF_BRAND.base, preview: false };
}

export function hubStudioBrandStyle(mode: 'dark' | 'light', search?: string): Record<string, string> {
  const brand = hubActiveBrand(search);
  if (!brand.preview) return {};
  return hubStudioBrandTokens(brand, mode)?.vars ?? {};
}
