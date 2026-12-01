import { describe, expect, it } from 'vitest';
import { normalizeMeetLink } from './meetLink';

describe('normalizeMeetLink', () => {
  it('mantém vazio e links https', () => {
    expect(normalizeMeetLink('')).toBe('');
    expect(normalizeMeetLink('   ')).toBe('');
    expect(normalizeMeetLink(' https://meet.google.com/abc-defg-hij ')).toBe('https://meet.google.com/abc-defg-hij');
  });

  it('completa link colado sem https', () => {
    expect(normalizeMeetLink('meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
    expect(normalizeMeetLink('http://zoom.us/j/123')).toBe('https://zoom.us/j/123');
  });

  it('não inventa link a partir de texto solto', () => {
    expect(normalizeMeetLink('nenhum')).toBe('nenhum');
  });

  it('não reescreve outro esquema (o servidor recusa e a tela explica)', () => {
    expect(normalizeMeetLink('mailto:x@y.com')).toBe('mailto:x@y.com');
  });
});
