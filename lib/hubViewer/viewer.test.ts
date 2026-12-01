// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PageRateLimiter, footerBand, itemOpenable, parsePage, signSession, verifySession, watermarkSvg, watermarkText, type ViewerSession } from './viewer';

const SECRET = 'x'.repeat(40);
const base: ViewerSession = { u: 'user-1', a: 'acct-1', c: 'content-1', k: 'FULL', n: 46, w: 'Ana · ana@x.com · 01/12/2026', exp: 2_000_000_000 };

describe('sessão do visualizador', () => {
  it('assina e confere', () => {
    expect(verifySession(signSession(base, SECRET), SECRET, 1_900_000_000)).toEqual(base);
  });
  it('recusa vencida, adulterada, outra chave e lixo', () => {
    const token = signSession(base, SECRET);
    expect(verifySession(token, SECRET, 2_000_000_001)).toBeNull();
    const [body, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...base, c: 'content-2' })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    expect(verifySession(`${forged}.${mac}`, SECRET, 1)).toBeNull();
    expect(verifySession(`${body}.${mac}`, 'y'.repeat(40), 1)).toBeNull();
    expect(verifySession('abc', SECRET, 1)).toBeNull();
    expect(verifySession('', SECRET, 1)).toBeNull();
  });
  it('não assina com segredo curto', () => {
    expect(() => signSession(base, 'curto')).toThrow();
  });
  it('página dentro do total', () => {
    expect(parsePage('1', 46)).toBe(1);
    expect(parsePage('46', 46)).toBe(46);
    expect(parsePage('47', 46)).toBeNull();
    expect(parsePage('0', 46)).toBeNull();
    expect(parsePage('1e2', 46)).toBeNull();
    expect(parsePage(null, 46)).toBeNull();
  });
});

describe('limite de páginas', () => {
  it('60 por minuto por usuário, janela deslizante', () => {
    const rl = new PageRateLimiter(3, 1000);
    expect([rl.allow('a', 0), rl.allow('a', 1), rl.allow('a', 2), rl.allow('a', 3)]).toEqual([true, true, true, false]);
    expect(rl.allow('b', 3)).toBe(true);
    expect(rl.allow('a', 1001)).toBe(true);
  });
});

describe('carimbo', () => {
  it('nome, e-mail e data de São Paulo', () => {
    expect(watermarkText(' Ana  Souza ', 'ana@x.com', new Date('2026-12-01T02:00:00Z'))).toBe('Ana Souza · ana@x.com · 30/11/2026');
    expect(watermarkText(null, 'ana@x.com', new Date('2026-12-01T12:00:00Z'))).toBe('ana@x.com · 01/12/2026');
    // Caractere de controle no nome viraria XML inválido no carimbo.
    expect(watermarkText('Ana\u0000\u0007 Souza\u001b', 'ana@x.com', new Date('2026-12-01T12:00:00Z'))).toBe('Ana Souza · ana@x.com · 01/12/2026');
    expect(watermarkText('\u0001\u0002', 'ana@x.com', new Date('2026-12-01T12:00:00Z'))).toBe('ana@x.com · 01/12/2026');
  });
  it('rodapé cabe na largura mesmo com nome e e-mail longos', () => {
    const text = 'Maria Aparecida dos Santos Oliveira · maria.aparecida.santos.oliveira@escola-exemplo.com.br · 01/12/2026';
    const f = footerBand(1287, text);
    expect(f.label.length * 0.56 * f.font).toBeLessThanOrEqual(1287 * 0.94);
    expect(f.band).toBeGreaterThan(f.font);
  });
  it('SVG escapa o texto e cobre a página', () => {
    const svg = watermarkSvg(1200, 850, 'A <b> & "c"');
    expect(svg).toContain('A &lt;b&gt; &amp; &quot;c&quot;');
    expect(svg).not.toContain('<b>');
    expect(svg).toContain(`width="1200" height="${850 + footerBand(1200, 'A <b> & "c"').band}"`);
    expect((svg.match(/<text /g) ?? []).length).toBeGreaterThan(10);
  });
});

describe('material que pode abrir', () => {
  const ok = { is_active: true, catalog_scope: 'COMMERCIAL_GLOBAL', published_at: '2026-11-01T00:00:00Z', rights_verified_at: '2026-11-01T00:00:00Z', rights_basis: 'OWNED', license_summary: 'x', preview_enabled: true };
  it('mesmas regras da hub-library-access', () => {
    expect(itemOpenable(ok, 'FULL')).toBe('OK');
    expect(itemOpenable({ ...ok, is_active: false }, 'FULL')).toBe('CONTENT_NOT_FOUND');
    expect(itemOpenable({ ...ok, published_at: '2099-01-01T00:00:00Z' }, 'FULL')).toBe('CONTENT_NOT_FOUND');
    expect(itemOpenable({ ...ok, rights_basis: 'UNKNOWN' }, 'FULL')).toBe('CONTENT_NOT_FOUND');
    expect(itemOpenable({ ...ok, preview_enabled: false }, 'PREVIEW')).toBe('CONTENT_PREVIEW_UNAVAILABLE');
    expect(itemOpenable(null, 'FULL')).toBe('CONTENT_NOT_FOUND');
  });
});
