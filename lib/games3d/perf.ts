// Qualidade do 3D por aparelho: começa leve, mede o FPS e cai de qualidade
// sozinho; se nem o modo leve aguenta, sugere o modo 2D. Sem WebGL = 2D direto.

export type Quality = 'high' | 'low';

export interface DeviceHints {
  webgl: boolean;
  /** GB (Chrome); indefinido no Safari. */
  memory?: number;
  cores?: number;
  reducedMotion: boolean;
}

export function readDeviceHints(): DeviceHints {
  if (typeof window === 'undefined') return { webgl: false, reducedMotion: false };
  let webgl = false;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { webgl = false; }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    webgl,
    memory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
    reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  };
}

export function initialQuality(h: DeviceHints): Quality {
  if ((h.memory !== undefined && h.memory <= 3) || (h.cores !== undefined && h.cores <= 4)) return 'low';
  return 'high';
}

/** Densidade de pixels máxima por qualidade (meta: celular médio estável). */
export const DPR: Record<Quality, [number, number]> = { high: [1, 1.5], low: [0.75, 1] };

export function wants2D(search: string, h: DeviceHints): boolean {
  if (!h.webgl) return true;
  return new URLSearchParams(search).get('modo') === '2d';
}

/**
 * Decide a partir das médias de FPS de janelas de ~2 s. Devolve a ação:
 * baixar a qualidade, sugerir 2D ou nada. Ignora a 1ª janela (carregamento).
 */
export function fpsDecision(samples: number[], quality: Quality): 'downgrade' | 'suggest2d' | 'ok' {
  const usable = samples.slice(1);
  if (usable.length < 2) return 'ok';
  const lastTwo = usable.slice(-2);
  const avg = lastTwo.reduce((a, b) => a + b, 0) / lastTwo.length;
  if (quality === 'high' && avg < 28) return 'downgrade';
  if (quality === 'low' && avg < 18) return 'suggest2d';
  return 'ok';
}
