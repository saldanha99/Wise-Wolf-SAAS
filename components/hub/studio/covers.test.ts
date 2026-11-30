import { describe, expect, it } from 'vitest';
import { HUB_COVER_FILES } from './coverMap';
import { hubCollectionOf, hubCoverSignature, hubCoverTitle, hubShelfCovers } from './covers';

describe('capas da estante', () => {
  it('as 70 aulas do catálogo têm arte do Codex', () => {
    expect(Object.keys(HUB_COVER_FILES)).toHaveLength(70);
  });

  it('aulas da mesma arte nunca ficam idênticas na prateleira (até 10 iguais)', () => {
    const ids = Object.entries(HUB_COVER_FILES).filter(([, f]) => f === 'capa-exam-b1.webp').map(([id]) => id);
    const items = ids.map((id, i) => ({ id, title: `Exam Skills B1: Item ${i}`, niche: 'TOEFL_IELTS' }));
    const sigs = hubShelfCovers(items).map(({ cover }) => hubCoverSignature(cover));
    expect(new Set(sigs).size).toBe(sigs.length);
    for (let i = 1; i < sigs.length; i += 1) expect(sigs[i]).not.toBe(sigs[i - 1]);
  });

  it('material novo sem arte usa a capa por código da coleção', () => {
    const [{ cover }] = hubShelfCovers([{ id: 'novo', title: 'My Daily Routine', niche: 'GENERAL' }]);
    expect(cover.url).toBeNull();
    expect(cover.collection).toBe('life');
  });

  it('coleção e título curto', () => {
    expect(hubCollectionOf('Speak Now A2: Repeat and Respond')).toBe('speak');
    expect(hubCollectionOf('Office English A2: Emails and Calls', 'BUSINESS')).toBe('business');
    expect(hubCoverTitle('Exam Skills B1: Reading Strategies — Listening')).toBe('Reading Strategies');
    expect(hubCoverTitle('Tech Workplace Basics A1')).toBe('Tech Workplace Basics');
  });
});
