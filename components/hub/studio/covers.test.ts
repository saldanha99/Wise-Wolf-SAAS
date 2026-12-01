import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { HUB_COLLECTION_LEVEL_FILES, HUB_COVER_FILES } from './coverMap';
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

  it('aulas de conversação usam a arte da coleção pelo nível, com rótulo próprio', () => {
    const items = ['A1', 'A1', 'B2', 'C1'].map((lvl, i) => ({ id: `conv-${i}`, title: `Conversation ${lvl}: Topic ${i}`, niche: 'CONVERSATION', level_tag: lvl }));
    const covers = hubShelfCovers(items).map(({ cover }) => cover);
    expect(covers.map((c) => c.collection)).toEqual(['conversation', 'conversation', 'conversation', 'conversation']);
    expect(covers.map((c) => c.file)).toEqual(['capa-conversation-a1.webp', 'capa-conversation-a1.webp', 'capa-conversation-b2.webp', 'capa-conversation-c1.webp']);
    expect(hubCoverSignature(covers[0])).not.toBe(hubCoverSignature(covers[1]));
    expect(covers.map((c) => c.ink)).toEqual(['dark', 'dark', 'dark', 'light']);
    expect(hubCoverTitle('Conversation B1: A Small Mix-Up')).toBe('A Small Mix-Up');
    expect(hubCollectionOf('Speak Now B1: Conversation Lab', 'CONVERSATION')).toBe('speak');
    expect(hubCollectionOf('Mastery C2: Debate', 'CONVERSATION')).toBe('mastery');
    expect(hubShelfCovers([{ id: 'x', title: 'Conversation B1: Topic', level_tag: ' b1 ' }])[0].cover.file).toBe('capa-conversation-b1.webp');
  });

  it('as artes por nível existem em public/', () => {
    for (const files of Object.values(HUB_COLLECTION_LEVEL_FILES)) {
      for (const f of Object.values(files ?? {})) expect(existsSync(`public/assets/hub/capas/${f}`)).toBe(true);
    }
  });

  it('coleção e título curto', () => {
    expect(hubCollectionOf('Speak Now A2: Repeat and Respond')).toBe('speak');
    expect(hubCollectionOf('Office English A2: Emails and Calls', 'BUSINESS')).toBe('business');
    expect(hubCoverTitle('Exam Skills B1: Reading Strategies — Listening')).toBe('Reading Strategies');
    expect(hubCoverTitle('Tech Workplace Basics A1')).toBe('Tech Workplace Basics');
  });
});
