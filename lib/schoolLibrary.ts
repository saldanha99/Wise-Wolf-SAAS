// Biblioteca da escola em cartões: regra pura (sem React, sem banco).
//
// O que ela resolve:
//  - o mesmo material subido mais de uma vez (o agente de conteúdo publicou
//    quase tudo duas vezes, em 22/11 e 24/11) vira UM cartão, com as versões
//    anteriores guardadas nele;
//  - "livro" com uma parte só não é livro: o cartão é o próprio material;
//  - livro com duas partes ou mais vira UM cartão que abre as partes.

export interface LibraryMaterial {
  id?: string;
  title: string;
  type?: string | null;
  level_tag?: string | null;
  niche?: string | null;
  file_url?: string | null;
  scope?: string | null;
  created_at?: string | null;
  collection_id?: string | null;
  part_number?: number | null;
  approval_status?: string | null;
  rejection_reason?: string | null;
  cover_path?: string | null;
}

export interface LibraryCollection {
  id: string;
  title: string;
  niche?: string | null;
  level_tag?: string | null;
  cover_url?: string | null;
}

export interface MaterialEntry {
  kind: 'material';
  key: string;
  title: string;
  level: string;
  niche: string;
  createdAt: string;
  material: LibraryMaterial;
  /** Outras cópias do mesmo material (mais novas primeiro), fora do cartão. */
  olderVersions: LibraryMaterial[];
}

export interface BookEntry {
  kind: 'book';
  key: string;
  title: string;
  level: string;
  niche: string;
  createdAt: string;
  collection: LibraryCollection;
  /** Partes na ordem do livro, sem cópias repetidas. */
  parts: LibraryMaterial[];
}

export type LibraryEntry = MaterialEntry | BookEntry;

export type LibrarySort = 'level' | 'title' | 'recent';

export interface LibraryFilters {
  search: string;
  level: string;   // 'ALL' | A1..C2 | NO_LEVEL
  niche: string;   // 'ALL' | chave
  type: string;    // 'ALL' | PDF | VIDEO | LINK ...
  sort: LibrarySort;
}

export const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const NO_LEVEL = 'SEM_NIVEL';

const fold = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const levelOf = (value?: string | null) => (value && LEVEL_ORDER.includes(value) ? value : NO_LEVEL);
const levelRank = (value: string) => {
  const index = LEVEL_ORDER.indexOf(value);
  return index === -1 ? 99 : index;
};

const isApproved = (m: LibraryMaterial) => (m.approval_status || 'APPROVED') === 'APPROVED';

/** Aprovado primeiro; entre iguais, o mais novo. */
const preferred = (a: LibraryMaterial, b: LibraryMaterial) => {
  if (isApproved(a) !== isApproved(b)) return isApproved(a) ? -1 : 1;
  return String(b.created_at || '').localeCompare(String(a.created_at || ''));
};

const titleCompare = (a: string, b: string) =>
  a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });

export function buildLibraryEntries(
  materials: LibraryMaterial[],
  collections: LibraryCollection[],
): LibraryEntry[] {
  const collectionById = new Map(collections.map(c => [c.id, c]));

  // 1. Partes por livro (já sem cópias repetidas).
  const partsByCollection = new Map<string, LibraryMaterial[]>();
  for (const m of materials) {
    if (!m.collection_id || !collectionById.has(m.collection_id)) continue;
    const list = partsByCollection.get(m.collection_id) || [];
    list.push(m);
    partsByCollection.set(m.collection_id, list);
  }

  const entries: LibraryEntry[] = [];
  const standalone: LibraryMaterial[] = [];

  for (const m of materials) {
    if (!m.collection_id || !collectionById.has(m.collection_id)) standalone.push(m);
  }

  for (const [collectionId, rawParts] of partsByCollection) {
    const unique = new Map<string, LibraryMaterial>();
    for (const part of [...rawParts].sort(preferred)) {
      const key = `${part.part_number ?? ''}|${fold(part.title || '')}`;
      if (!unique.has(key)) unique.set(key, part);
    }
    const parts = Array.from(unique.values()).sort((a, b) =>
      (a.part_number ?? 999) - (b.part_number ?? 999) || titleCompare(a.title || '', b.title || ''));

    // Livro de uma parte só: o cartão é o material.
    if (parts.length < 2) {
      standalone.push(...rawParts);
      continue;
    }
    const collection = collectionById.get(collectionId)!;
    entries.push({
      kind: 'book',
      key: `book:${collection.id}`,
      title: collection.title,
      level: levelOf(collection.level_tag || parts[0].level_tag),
      niche: collection.niche || parts[0].niche || 'GENERAL',
      createdAt: parts.reduce((max, p) => (String(p.created_at || '') > max ? String(p.created_at || '') : max), ''),
      collection,
      parts,
    });
  }

  // 2. Materiais soltos: cópias do mesmo título, nível e nicho viram um cartão.
  const groups = new Map<string, LibraryMaterial[]>();
  for (const m of standalone) {
    const key = `${fold(m.title || '')}|${levelOf(m.level_tag)}|${m.niche || 'GENERAL'}`;
    const list = groups.get(key) || [];
    list.push(m);
    groups.set(key, list);
  }
  for (const [key, list] of groups) {
    const [main, ...older] = [...list].sort(preferred);
    entries.push({
      kind: 'material',
      key: `material:${main.id || key}`,
      title: main.title,
      level: levelOf(main.level_tag),
      niche: main.niche || 'GENERAL',
      createdAt: String(main.created_at || ''),
      material: main,
      olderVersions: older,
    });
  }

  return entries;
}

const entryTypes = (entry: LibraryEntry) =>
  entry.kind === 'book'
    ? entry.parts.map(p => String(p.type || '').toUpperCase())
    : [String(entry.material.type || '').toUpperCase()];

export function filterAndSortEntries(entries: LibraryEntry[], filters: LibraryFilters): LibraryEntry[] {
  const query = fold(filters.search || '');
  const filtered = entries.filter(entry => {
    if (filters.level !== 'ALL' && entry.level !== filters.level) return false;
    if (filters.niche !== 'ALL' && entry.niche !== filters.niche) return false;
    if (filters.type !== 'ALL' && !entryTypes(entry).includes(filters.type)) return false;
    if (!query) return true;
    if (fold(entry.title).includes(query)) return true;
    return entry.kind === 'book' && entry.parts.some(p => fold(p.title || '').includes(query));
  });

  return filtered.sort((a, b) => {
    if (filters.sort === 'recent') return b.createdAt.localeCompare(a.createdAt) || titleCompare(a.title, b.title);
    if (filters.sort === 'title') return titleCompare(a.title, b.title);
    return levelRank(a.level) - levelRank(b.level) || titleCompare(a.title, b.title);
  });
}

/** Opções de filtro só com o que existe na biblioteca. */
export function libraryFacets(entries: LibraryEntry[]) {
  const levels = new Set<string>();
  const niches = new Set<string>();
  const types = new Set<string>();
  for (const entry of entries) {
    levels.add(entry.level);
    niches.add(entry.niche);
    entryTypes(entry).filter(Boolean).forEach(t => types.add(t));
  }
  return {
    levels: Array.from(levels).sort((a, b) => levelRank(a) - levelRank(b)),
    niches: Array.from(niches),
    types: Array.from(types).sort(),
  };
}

export function paginate<T>(items: T[], page: number, perPage: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(Math.max(1, page), totalPages);
  return {
    page: current,
    totalPages,
    items: items.slice((current - 1) * perPage, current * perPage),
  };
}
