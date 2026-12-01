// Capa de cada aula na estante: arte do Codex (por coleção × nível) + variação por código,
// para duas aulas da mesma arte nunca ficarem idênticas lado a lado.
import { HUB_COLLECTION_LEVEL_FILES, HUB_COVER_DARK_INK, HUB_COVER_FILES, HUB_COVER_LIGHT_INK_FILES } from './coverMap';

export type HubCollectionKey = 'zero' | 'explorers' | 'speak' | 'conversation' | 'word' | 'travel' | 'tech' | 'business' | 'exam' | 'life' | 'mastery';

export const HUB_COLLECTION_LABEL: Record<HubCollectionKey, string> = {
  zero: 'English from Zero', explorers: 'Little Explorers', speak: 'Speak Now', conversation: 'Conversation', word: 'Word Power', travel: 'Travel English',
  tech: 'Tech English', business: 'Business English', exam: 'Exam Skills', life: 'Grammar for Life', mastery: 'Advanced & Mastery',
};
/** Matiz OKLCH da capa feita por código (fallback) e da lombada. */
export const HUB_COLLECTION_HUE: Record<HubCollectionKey, number> = {
  zero: 45, explorers: 95, speak: 10, conversation: 200, word: 160, travel: 235, tech: 275, business: 255, exam: 300, life: 125, mastery: 70,
};

export function hubCollectionOf(title: string, niche?: string | null): HubCollectionKey {
  const t = title.trim();
  if (/^English from Zero/i.test(t)) return 'zero';
  if (/^Little Explorers/i.test(t) || /aula experimental kids/i.test(t)) return 'explorers';
  if (/^Speak Now/i.test(t)) return 'speak';
  if (/^Conversation [A-C][12]\b/i.test(t)) return 'conversation';
  if (/^Word Power/i.test(t)) return 'word';
  if (niche === 'TRAVEL') return 'travel';
  if (niche === 'TECH') return 'tech';
  if (niche === 'BUSINESS') return 'business';
  if (niche === 'TOEFL_IELTS') return 'exam';
  if (/^(Advanced Communication|Mastery)/i.test(t)) return 'mastery';
  if (niche === 'CONVERSATION') return 'conversation';
  if (niche === 'KIDS') return 'explorers';
  return 'life';
}

/** Título curto para a capa (sem o nome da série nem o nível). */
export function hubCoverTitle(title: string): string {
  return title
    .replace(/^(English from Zero|Little Explorers|Speak Now [A-C][12]|Conversation [A-C][12]|Word Power [A-C][12]|Office English A2|Business English [A-C][12]|Exam Skills [A-C][12]|Test Skills( B1)?|Travel Stories B1|English for Travelers A1|Advanced Communication C1|Mastery C2):\s*/i, '')
    .replace(/\s+[A-C][12]$/, '')
    .replace(/ — .*/, '')
    .trim() || title;
}

export interface HubCoverVariant {
  hue: number;        // deg (hue-rotate da arte)
  zoom: number;       // %
  x: number;          // background-position-x %
  y: number;          // background-position-y %
  band: 0 | 1 | 2 | 3; // faixa/padrão sobre a arte
  spine: 0 | 1 | 2;   // detalhe da lombada
}

const VARIANTS: HubCoverVariant[] = [
  { hue: 0, zoom: 100, x: 50, y: 50, band: 0, spine: 0 },
  { hue: -16, zoom: 122, x: 30, y: 68, band: 1, spine: 1 },
  { hue: 14, zoom: 114, x: 72, y: 58, band: 2, spine: 2 },
  { hue: -6, zoom: 132, x: 55, y: 80, band: 3, spine: 1 },
  { hue: 22, zoom: 108, x: 40, y: 45, band: 1, spine: 2 },
  { hue: -24, zoom: 126, x: 64, y: 72, band: 2, spine: 0 },
  { hue: 8, zoom: 140, x: 20, y: 60, band: 3, spine: 2 },
  { hue: -10, zoom: 118, x: 82, y: 40, band: 0, spine: 1 },
  { hue: 28, zoom: 135, x: 48, y: 88, band: 1, spine: 0 },
  { hue: -30, zoom: 112, x: 26, y: 52, band: 2, spine: 2 },
];

export interface HubCover {
  file: string | null;
  url: string | null;
  collection: HubCollectionKey;
  ink: 'dark' | 'light';
  variant: HubCoverVariant;
}

export function hubCoverFor(item: { id: string; title: string; niche?: string | null; level_tag?: string | null }, repeatIndex = 0): HubCover {
  const collection = hubCollectionOf(item.title, item.niche);
  const file = HUB_COVER_FILES[item.id] ?? HUB_COLLECTION_LEVEL_FILES[collection]?.[(item.level_tag ?? '').trim().toUpperCase()] ?? null;
  return {
    file,
    url: file ? `/assets/hub/capas/${file}` : null,
    collection,
    ink: file ? (HUB_COVER_DARK_INK.has(collection) && !HUB_COVER_LIGHT_INK_FILES.has(file) ? 'dark' : 'light') : 'light',
    variant: VARIANTS[((repeatIndex % VARIANTS.length) + VARIANTS.length) % VARIANTS.length],
  };
}

/**
 * Capas de uma prateleira, em ordem: cada aula que repete a arte de outra recebe a variação
 * seguinte; assim nenhuma vizinha (nem nenhuma outra da mesma arte na prateleira) fica igual.
 */
export function hubShelfCovers<T extends { id: string; title: string; niche?: string | null; level_tag?: string | null }>(items: T[]): Array<{ item: T; cover: HubCover }> {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = hubCoverFor(item);
    const key = base.file ?? `code:${base.collection}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return { item, cover: hubCoverFor(item, n) };
  });
}

export const hubCoverSignature = (c: HubCover) => `${c.file ?? c.collection}|${c.variant.hue}|${c.variant.zoom}|${c.variant.x}|${c.variant.y}|${c.variant.band}`;
