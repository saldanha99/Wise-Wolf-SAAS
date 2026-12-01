// Visualizador da Biblioteca do Hub, só leitura (decisão do Vinícius, 01/12/2026): nenhuma conta recebe o PDF;
// as páginas saem como imagem, uma de cada vez, com o nome e o e-mail do professor carimbados.
// Regras puras, usadas pelo serviço services/hub-library-viewer (Node) e testadas em viewer.test.ts.
import { createHmac, timingSafeEqual } from 'node:crypto';

export type ViewerAsset = 'FULL' | 'PREVIEW';

/** O que a sessão do visualizador autoriza: uma conta, um material, um tipo de arquivo, até `exp`. */
export interface ViewerSession {
  u: string; // usuário
  a: string | null; // conta do Hub
  c: string; // material (hub_content_items.id)
  k: ViewerAsset;
  n: number; // páginas
  w: string; // texto do carimbo
  exp: number; // segundos desde 1970
}

export const SESSION_TTL_SECONDS = 15 * 60;

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export function signSession(session: ViewerSession, secret: string): string {
  if (!secret || secret.length < 32) throw new Error('VIEWER_SECRET_TOO_SHORT');
  const body = b64url(Buffer.from(JSON.stringify(session), 'utf8'));
  const mac = b64url(createHmac('sha256', secret).update(body).digest());
  return `${body}.${mac}`;
}

/** Devolve a sessão só se a assinatura confere e ainda não venceu; senão null (nunca lança). */
export function verifySession(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): ViewerSession | null {
  if (typeof token !== 'string' || token.length > 4096 || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = createHmac('sha256', secret).update(parts[0]).digest();
  const given = fromB64url(parts[1]);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(fromB64url(parts[0]).toString('utf8')) as ViewerSession;
    if (typeof s.exp !== 'number' || s.exp <= nowSeconds) return null;
    if (typeof s.u !== 'string' || typeof s.c !== 'string' || (s.k !== 'FULL' && s.k !== 'PREVIEW')) return null;
    if (!Number.isInteger(s.n) || s.n < 1 || s.n > 2000) return null;
    return s;
  } catch {
    return null;
  }
}

/** Página pedida: inteiro de 1 até o total da sessão. */
export function parsePage(raw: string | null, total: number): number | null {
  if (!raw || !/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= total ? n : null;
}

/** Limite de páginas por usuário numa janela deslizante (padrão 60 por minuto). */
export class PageRateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly limit = 60, private readonly windowMs = 60_000) {}
  allow(key: string, now = Date.now()): boolean {
    const since = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (list.length >= this.limit) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => t > since)) this.hits.delete(k);
    return true;
  }
}

const escXml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));

/** Texto do carimbo: nome · e-mail · data (dd/mm/aaaa, São Paulo). Sem nome, só o e-mail. */
export function watermarkText(name: string | null | undefined, email: string | null | undefined, when = new Date()): string {
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(when);
  const parts = [name?.trim(), email?.trim()].filter((p): p is string => !!p).map((p) => p.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter((p) => !!p);
  return [...parts, date].join(' · ');
}

/** Faixa do rodapé: fonte que cabe na largura (texto inteiro, sem corte) e altura da faixa. */
export function footerBand(width: number, text: string): { font: number; band: number; label: string } {
  const label = `Uso exclusivo de ${text} · Wise Wolf Hub`;
  const font = Math.max(10, Math.min(Math.round(width / 52), Math.floor((width * 0.94) / (label.length * 0.56))));
  return { font, band: Math.round(font * 2.2), label };
}

/**
 * SVG do carimbo para a página já estendida com a faixa: o texto repetido na diagonal (−30°) sobre a página, discreto,
 * e a faixa branca ABAIXO da página (não cobre conteúdo) com "Uso exclusivo de …". Sai como imagem, não como texto.
 */
export function watermarkSvg(width: number, pageHeight: number, text: string): string {
  const t = escXml(text);
  const font = Math.max(14, Math.round(width / 46));
  const stepX = Math.round(font * (text.length * 0.62 + 6));
  const stepY = Math.round(font * 7);
  const rows: string[] = [];
  const span = Math.ceil(Math.hypot(width, pageHeight));
  for (let y = -span; y < span; y += stepY) {
    for (let x = -span + ((y / stepY) % 2 === 0 ? 0 : Math.round(stepX / 2)); x < span; x += stepX) {
      rows.push(`<text x="${x}" y="${y}">${t}</text>`);
    }
  }
  const foot = footerBand(width, text);
  const height = pageHeight + foot.band;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<clipPath id="pg"><rect x="0" y="0" width="${width}" height="${pageHeight}"/></clipPath>`
    + `<g clip-path="url(#pg)"><g transform="translate(${width / 2} ${pageHeight / 2}) rotate(-30)" font-family="DejaVu Sans, sans-serif" font-size="${font}" font-weight="700" fill="#1b1f3b" fill-opacity="0.11">${rows.join('')}</g></g>`
    + `<rect x="0" y="${pageHeight}" width="${width}" height="${foot.band}" fill="#ffffff"/>`
    + `<text x="${width / 2}" y="${pageHeight + Math.round(foot.band * 0.64)}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="${foot.font}" fill="#1b1f3b">${escXml(foot.label)}</text>`
    + '</svg>';
}

/** Mesmas condições da hub-library-access para um material poder ser aberto. */
export interface ItemRow {
  is_active: boolean; catalog_scope: string; published_at: string | null; rights_verified_at: string | null;
  rights_basis: string; license_summary: string | null; preview_enabled: boolean;
}
export function itemOpenable(item: ItemRow | null, asset: ViewerAsset, now = Date.now()): 'OK' | 'CONTENT_NOT_FOUND' | 'CONTENT_PREVIEW_UNAVAILABLE' {
  if (
    !item || !item.is_active || item.catalog_scope !== 'COMMERCIAL_GLOBAL' || !item.published_at
    || new Date(item.published_at).getTime() > now || !item.rights_verified_at
    || !['OWNED', 'LICENSED', 'PUBLIC_DOMAIN'].includes(item.rights_basis)
    || typeof item.license_summary !== 'string' || !item.license_summary.trim()
  ) return 'CONTENT_NOT_FOUND';
  if (asset === 'PREVIEW' && !item.preview_enabled) return 'CONTENT_PREVIEW_UNAVAILABLE';
  return 'OK';
}
