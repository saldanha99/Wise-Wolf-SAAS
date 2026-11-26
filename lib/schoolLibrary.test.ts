import { describe, expect, it } from 'vitest';
import {
  buildLibraryEntries, filterAndSortEntries, libraryFacets, paginate,
  type LibraryCollection, type LibraryMaterial, type LibraryFilters,
} from './schoolLibrary';

const base: LibraryFilters = { search: '', level: 'ALL', niche: 'ALL', type: 'ALL', sort: 'level' };

const mat = (over: Partial<LibraryMaterial>): LibraryMaterial => ({
  title: 'Material', type: 'PDF', level_tag: 'A1', niche: 'GENERAL', approval_status: 'APPROVED',
  created_at: '2026-11-01T00:00:00Z', ...over,
});

describe('buildLibraryEntries', () => {
  it('junta as cópias do mesmo material num cartão e mostra a mais nova aprovada', () => {
    const entries = buildLibraryEntries([
      mat({ id: 'old', title: 'Getting Around A2', level_tag: 'A2', created_at: '2026-11-22T00:00:00Z', collection_id: 'c1', part_number: 1 }),
      mat({ id: 'new', title: 'Getting  around a2', level_tag: 'A2', created_at: '2026-11-24T00:00:00Z', collection_id: 'c2', part_number: 1 }),
      mat({ id: 'pending', title: 'Getting Around A2', level_tag: 'A2', created_at: '2026-11-25T00:00:00Z', approval_status: 'PENDING' }),
    ], [
      { id: 'c1', title: 'Getting Around A2' },
      { id: 'c2', title: 'Getting Around A2' },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe('material');
    if (entries[0].kind !== 'material') return;
    expect(entries[0].material.id).toBe('new');
    expect(entries[0].olderVersions.map(m => m.id)).toEqual(['old', 'pending']);
  });

  it('livro com duas partes ou mais vira um cartão com as partes em ordem', () => {
    const collections: LibraryCollection[] = [{ id: 'b', title: 'BOOK A1 WISE WOLF', level_tag: 'A1', niche: 'GENERAL' }];
    const entries = buildLibraryEntries([
      mat({ id: 'p10', title: 'Part 10', collection_id: 'b', part_number: 10 }),
      mat({ id: 'p2', title: 'Part 2', collection_id: 'b', part_number: 2 }),
      mat({ id: 'p2-copy', title: 'Part 2', collection_id: 'b', part_number: 2, created_at: '2026-10-01T00:00:00Z' }),
    ], collections);
    expect(entries).toHaveLength(1);
    const book = entries[0];
    expect(book.kind).toBe('book');
    if (book.kind !== 'book') return;
    expect(book.parts.map(p => p.id)).toEqual(['p2', 'p10']);
  });

  it('material de outro nível ou nicho não é cópia', () => {
    const entries = buildLibraryEntries([
      mat({ id: 'a', title: 'Word Power', level_tag: 'A1' }),
      mat({ id: 'b', title: 'Word Power', level_tag: 'A2' }),
      mat({ id: 'c', title: 'Word Power', level_tag: 'A1', niche: 'KIDS' }),
    ], []);
    expect(entries).toHaveLength(3);
  });
});

describe('filterAndSortEntries', () => {
  const entries = buildLibraryEntries([
    mat({ id: '1', title: 'Aula 10 - Making Plans', level_tag: 'A1' }),
    mat({ id: '2', title: 'Aula 2 - Numbers', level_tag: 'A1' }),
    mat({ id: '3', title: 'Negociação', level_tag: 'B2', niche: 'BUSINESS', created_at: '2026-11-25T00:00:00Z' }),
    mat({ id: '4', title: 'Sem nível', level_tag: null }),
  ], []);

  it('ordena por nível e título em ordem natural, sem nível por último', () => {
    expect(filterAndSortEntries(entries, base).map(e => e.title)).toEqual([
      'Aula 2 - Numbers', 'Aula 10 - Making Plans', 'Negociação', 'Sem nível',
    ]);
  });

  it('busca ignora acento e caixa', () => {
    expect(filterAndSortEntries(entries, { ...base, search: 'NEGOCIACAO' }).map(e => e.title)).toEqual(['Negociação']);
  });

  it('filtra por nível e nicho e ordena pelos mais recentes', () => {
    expect(filterAndSortEntries(entries, { ...base, level: 'A1' })).toHaveLength(2);
    expect(filterAndSortEntries(entries, { ...base, niche: 'BUSINESS' })).toHaveLength(1);
    expect(filterAndSortEntries(entries, { ...base, sort: 'recent' })[0].title).toBe('Negociação');
  });

  it('acha o livro pelo título de uma das partes', () => {
    const books = buildLibraryEntries([
      mat({ id: 'x', title: 'Unit 1 Greetings', collection_id: 'b', part_number: 1 }),
      mat({ id: 'y', title: 'Unit 2 Family', collection_id: 'b', part_number: 2 }),
    ], [{ id: 'b', title: 'Kids A1' }]);
    expect(filterAndSortEntries(books, { ...base, search: 'family' })).toHaveLength(1);
  });
});

describe('libraryFacets e paginate', () => {
  it('só oferece o que existe e pagina sem passar do fim', () => {
    const entries = buildLibraryEntries([
      mat({ id: '1', level_tag: 'B1', title: 'x' }),
      mat({ id: '2', level_tag: 'A1', title: 'y', type: 'VIDEO' }),
    ], []);
    expect(libraryFacets(entries)).toEqual({ levels: ['A1', 'B1'], niches: ['GENERAL'], types: ['PDF', 'VIDEO'] });
    const pages = paginate([1, 2, 3, 4, 5], 9, 2);
    expect(pages).toEqual({ page: 3, totalPages: 3, items: [5] });
  });
});
