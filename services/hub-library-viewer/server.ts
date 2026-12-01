// Visualizador da Biblioteca do Hub, só leitura (decisão do Vinícius, 01/12/2026). Nenhuma conta recebe o PDF:
// este serviço lê o arquivo no Storage (chave de serviço, rede interna), converte cada página em imagem UMA vez
// (pdftoppm → WebP, cache em disco) e entrega uma página por vez, com o nome + e-mail + data do professor
// carimbados na própria imagem. O Caddy manda /hub-viewer/* do host do Hub para cá.
//
// POST /hub-viewer/session  {contentId, asset: FULL|PREVIEW, accountId?}  (Authorization: Bearer <token do login>)
//   → mesmas checagens da hub-library-access (material publicado, direitos, cota pela hub_reserve_feature,
//     registro em hub_content_access_events) → {session, pages, expiresIn}
// GET  /hub-viewer/page?s=<session>&p=<n>  → image/webp carimbada (no-store), 60 páginas/min por usuário, log JSONL.
// Prerender (sem servidor): node server.mjs --prerender all|<contentId>
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  PageRateLimiter, SESSION_TTL_SECONDS, itemOpenable, parsePage, signSession, verifySession,
  footerBand, watermarkSvg, watermarkText, type ItemRow, type ViewerAsset,
} from '../../lib/hubViewer/viewer';

const run = promisify(execFile);
const PORT = Number(process.env.PORT ?? 8790);
const SUPABASE_URL = process.env.SUPABASE_URL ?? '';
const SERVICE_KEY = process.env.SERVICE_ROLE_KEY ?? '';
const SECRET = process.env.VIEWER_SECRET ?? '';
const DATA = process.env.DATA_DIR ?? '/data';
const PAGES_PER_MINUTE = Number(process.env.PAGES_PER_MINUTE ?? 60);
const RENDER_DPI = Number(process.env.RENDER_DPI ?? 110);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const limiter = new PageRateLimiter(PAGES_PER_MINUTE, 60_000);
// Abrir sessão chama o Auth e o PostgREST: 20 por minuto por professor basta para folhear e protege de enxurrada.
const sessionLimiter = new PageRateLimiter(20, 60_000);

// Caches em memória (10 min): carimbo desenhado por professor+tamanho e página pronta por professor+material+página.
const CACHE_MS = 10 * 60_000;
const overlayCache = new Map<string, { at: number; buf: Buffer }>();
const pageCache = new Map<string, { at: number; buf: Buffer }>();
function cacheGet(m: Map<string, { at: number; buf: Buffer }>, k: string): Buffer | null {
  const e = m.get(k);
  if (!e) return null;
  if (Date.now() - e.at > CACHE_MS) { m.delete(k); return null; }
  m.delete(k); m.set(k, e); // mais recente no fim
  return e.buf;
}
function cacheSet(m: Map<string, { at: number; buf: Buffer }>, k: string, buf: Buffer, max: number) {
  m.set(k, { at: Date.now(), buf });
  while (m.size > max) m.delete(m.keys().next().value as string);
}

const svc = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

async function rest<T>(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const r = await fetch(`${SUPABASE_URL}${path}`, { ...init, headers: { ...svc, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    const text = await r.text();
    if (!r.ok) {
      // Só o código do erro do PostgREST, nunca o corpo inteiro (pode ter dado de usuário).
      let code = '';
      try { code = String((JSON.parse(text) as { code?: string }).code ?? ''); } catch { /* corpo não é JSON */ }
      console.error('[viewer] rest', path.split('?')[0], r.status, code);
    }
    return { ok: r.ok, status: r.status, data: text ? JSON.parse(text) as T : null };
  } catch (e) {
    console.error('[viewer] rest', path.split('?')[0], e instanceof Error ? e.name : 'erro');
    return { ok: false, status: 0, data: null };
  }
}

const rpc = <T>(fn: string, body: Record<string, unknown>) => rest<T>(`/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) });

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  res.end(JSON.stringify(body));
}

// Mesma tabela da hub-library-access (o front já traduz esses códigos).
function accessStatus(code: string): number {
  if (code === 'USAGE_LIMIT_REACHED') return 429;
  if (code === 'SUBSCRIPTION_REQUIRED') return 402;
  if (['REQUEST_IN_PROGRESS', 'REQUEST_ALREADY_COMPLETED', 'IDEMPOTENCY_KEY_REUSED', 'HUB_ACCOUNT_AMBIGUOUS'].includes(code)) return 409;
  if (code === 'HUB_DISABLED') return 503;
  return 403;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 4096) throw new Error('BODY_TOO_LARGE'); chunks.push(c as Buffer); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

// ── Páginas em disco: <DATA>/pages/<asset>/<contentId>/<n>.webp + meta.json (sha do arquivo de origem) ──
const rendering = new Map<string, Promise<number>>();

async function assetFor(contentId: string, asset: ViewerAsset) {
  const r = await rest<Array<{ bucket_id: string; object_path: string; external_url: string | null }>>(
    `/rest/v1/hub_content_assets?select=bucket_id,object_path,external_url&content_id=eq.${contentId}&asset_kind=eq.${asset}`,
  );
  const a = r.data?.[0];
  if (!r.ok || !a || a.bucket_id !== 'hub-library' || !a.object_path || (a.external_url && a.external_url.trim())) return null;
  return a;
}

async function ensureRendered(contentId: string, asset: ViewerAsset, objectPath: string): Promise<number> {
  const dir = join(DATA, 'pages', asset, contentId);
  const tag = createHash('sha256').update(objectPath).digest('hex').slice(0, 16);
  try {
    const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as { pages: number; tag: string };
    if (meta.tag === tag && meta.pages > 0) return meta.pages;
  } catch { /* ainda não convertido */ }
  const key = `${asset}/${contentId}`;
  const busy = rendering.get(key);
  if (busy) return busy;
  const job = (async () => {
    const work = await mkdtemp(join(tmpdir(), 'hubview-'));
    try {
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/hub-library/${objectPath.split('/').map(encodeURIComponent).join('/')}`, { headers: svc });
      if (!r.ok) throw new Error(`STORAGE_${r.status}`);
      const pdf = join(work, 'in.pdf');
      await writeFile(pdf, Buffer.from(await r.arrayBuffer()));
      await run('pdftoppm', ['-r', String(RENDER_DPI), '-png', pdf, join(work, 'p')], { timeout: 600_000, maxBuffer: 1 << 20 });
      const pngs = (await readdir(work)).filter((f) => /^p-\d+\.png$/.test(f)).sort((x, y) => Number(x.match(/\d+/)![0]) - Number(y.match(/\d+/)![0]));
      if (!pngs.length) throw new Error('NO_PAGES');
      const out = `${dir}.tmp-${randomUUID().slice(0, 8)}`;
      await mkdir(out, { recursive: true });
      for (let i = 0; i < pngs.length; i += 1) {
        await sharp(join(work, pngs[i])).resize({ width: 1600, withoutEnlargement: true }).flatten({ background: '#ffffff' }).webp({ quality: 80 }).toFile(join(out, `${i + 1}.webp`));
      }
      await writeFile(join(out, 'meta.json'), JSON.stringify({ pages: pngs.length, tag, at: new Date().toISOString() }));
      await rm(dir, { recursive: true, force: true });
      await mkdir(join(DATA, 'pages', asset), { recursive: true });
      await rename(out, dir);
      // Material reconvertido: a capa guardada (da página 1) sai para ser refeita na próxima visita.
      if (asset === 'FULL') await rm(join(DATA, 'covers', `${contentId}.webp`), { force: true });
      return pngs.length;
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  })();
  rendering.set(key, job);
  try { return await job; } finally { rendering.delete(key); }
}

// ── Sessão: as mesmas checagens da hub-library-access ──
async function createSession(req: IncomingMessage, res: ServerResponse) {
  const auth = req.headers.authorization ?? '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!jwt) return json(res, 401, { code: 'AUTH_REQUIRED' });
  const userR = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${jwt}` } }).catch(() => null);
  if (!userR || !userR.ok) return json(res, 401, { code: 'AUTH_REQUIRED' });
  const user = await userR.json() as { id?: string; email?: string };
  if (!user.id || !UUID.test(user.id)) return json(res, 401, { code: 'AUTH_REQUIRED' });
  if (!sessionLimiter.allow(user.id)) return json(res, 429, { code: 'VIEWER_RATE_LIMITED' });
  // Mesma regra da request-auth: perfil precisa existir e estar ativo.
  const prof = await rest<Array<{ full_name: string | null; lifecycle_status: string | null }>>(`/rest/v1/profiles?select=full_name,lifecycle_status&id=eq.${user.id}`);
  if (!prof.ok) return json(res, 503, { code: 'HUB_ACCESS_UNAVAILABLE' });
  const profile = prof.data?.[0];
  if (!profile || String(profile.lifecycle_status ?? '').trim().toLowerCase() !== 'active') return json(res, 403, { code: 'CONTENT_ACCESS_DENIED' });

  let body: Record<string, unknown>;
  try { body = await readBody(req); } catch { return json(res, 400, { code: 'INVALID_CONTENT_REQUEST' }); }
  const contentId = typeof body.contentId === 'string' ? body.contentId.trim() : '';
  const asset: ViewerAsset | '' = body.asset === 'FULL' ? 'FULL' : body.asset === 'PREVIEW' ? 'PREVIEW' : '';
  const accountId = typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : null;
  if (!UUID.test(contentId) || !asset || (accountId !== null && !UUID.test(accountId))) return json(res, 400, { code: 'INVALID_CONTENT_REQUEST' });

  const itemR = await rest<ItemRow[]>(`/rest/v1/hub_content_items?select=is_active,catalog_scope,published_at,rights_verified_at,rights_basis,license_summary,preview_enabled&id=eq.${contentId}`);
  if (!itemR.ok) return json(res, 503, { code: 'HUB_ACCESS_UNAVAILABLE' });
  const openable = itemOpenable(itemR.data?.[0] ?? null, asset);
  if (openable !== 'OK') return json(res, openable === 'CONTENT_NOT_FOUND' ? 404 : 403, { code: openable });
  const a = await assetFor(contentId, asset);
  if (!a) return json(res, 404, { code: 'CONTENT_ASSET_UNAVAILABLE' });

  const featureKey = asset === 'FULL' ? 'library.full_access' : 'library.preview';
  const requestKey = randomUUID();
  const fingerprint = createHash('sha256').update(JSON.stringify({ feature: featureKey, accountId, contentId, assetKind: asset })).digest('hex');
  const reserve = await rpc<{ allowed?: boolean; code?: string; reservationId?: string; leaseToken?: string; accountId?: string }>('hub_reserve_feature', {
    p_user_id: user.id, p_feature_key: featureKey, p_units: 1, p_request_key: requestKey, p_request_fingerprint: fingerprint,
    // A reserva (private.hub_reserve_feature_internal) só aceita a origem 'hub-library-access': é o mesmo portão.
    p_account_id: accountId, p_metadata: { source: 'hub-library-access', contentId, assetKind: asset },
  });
  if (!reserve.ok || !reserve.data) return json(res, 503, { code: 'HUB_ACCESS_UNAVAILABLE' });
  if (!reserve.data.allowed) { const code = reserve.data.code ?? 'CONTENT_ACCESS_DENIED'; return json(res, accessStatus(code), { code }); }
  const { reservationId, leaseToken } = reserve.data;
  const release = (reason: string) => rpc('hub_release_feature', { p_user_id: user.id, p_reservation_id: reservationId, p_lease_token: leaseToken, p_request_key: requestKey, p_reason: reason });

  // A reserva só fica gasta quando o commit confirma; qualquer outro caminho (erro, exceção) a libera.
  let committed = false;
  let failReason = 'DELIVERY_FAILED';
  let pages: number;
  let resolvedAccount: string | null;
  let remaining: number | null;
  try {
    try {
      pages = await ensureRendered(contentId, asset, a.object_path);
    } catch (e) {
      console.error('[viewer] render', contentId, e instanceof Error ? e.message : 'erro');
      return json(res, 503, { code: 'CONTENT_DELIVERY_UNAVAILABLE' });
    }
    resolvedAccount = reserve.data.accountId ?? accountId;
    if (resolvedAccount) {
      const audit = await rest('/rest/v1/hub_content_access_events', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ account_id: resolvedAccount, user_id: user.id, content_id: contentId, access_kind: asset === 'PREVIEW' ? 'PREVIEW' : 'OPEN' }),
      });
      if (!audit.ok) { failReason = 'PERSISTENCE_FAILED'; return json(res, 503, { code: 'CONTENT_AUDIT_UNAVAILABLE' }); }
    }
    failReason = 'COMMIT_FAILED';
    const commit = await rpc<{ allowed?: boolean; code?: string; remaining?: number | null }>('hub_commit_feature', {
      p_user_id: user.id, p_reservation_id: reservationId, p_lease_token: leaseToken, p_request_key: requestKey,
    });
    if (!commit.ok || !commit.data) return json(res, 503, { code: 'HUB_ACCESS_UNAVAILABLE' });
    if (!commit.data.allowed) { const code = commit.data.code ?? 'HUB_ACCESS_UNAVAILABLE'; return json(res, accessStatus(code), { code }); }
    committed = true;
    remaining = commit.data.remaining ?? null;
  } finally {
    if (!committed) await release(failReason).catch(() => undefined);
  }

  const name = profile.full_name ?? null;
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const session = signSession({ u: user.id, a: resolvedAccount, c: contentId, k: asset, n: pages, w: watermarkText(name, user.email), exp }, SECRET);
  return json(res, 200, { session, pages, expiresIn: SESSION_TTL_SECONDS, remaining });
}

async function servePage(url: URL, req: IncomingMessage, res: ServerResponse) {
  const s = verifySession(url.searchParams.get('s') ?? '', SECRET);
  if (!s) return json(res, 401, { code: 'VIEWER_SESSION_EXPIRED' });
  const page = parsePage(url.searchParams.get('p'), s.n);
  if (!page) return json(res, 400, { code: 'INVALID_PAGE' });
  if (!limiter.allow(s.u)) {
    await log({ ev: 'rate_limited', u: s.u, a: s.a, c: s.c, k: s.k, p: page });
    return json(res, 429, { code: 'VIEWER_RATE_LIMITED' });
  }
  let base: Buffer;
  try { base = await readFile(join(DATA, 'pages', s.k, s.c, `${page}.webp`)); } catch { return json(res, 404, { code: 'PAGE_NOT_READY' }); }
  const pageKey = `${s.u}|${s.k}|${s.c}|${page}|${s.w}`;
  let out = cacheGet(pageCache, pageKey);
  if (!out) {
    const { width = 1600, height = 1130 } = await sharp(base).metadata();
    const { band } = footerBand(width, s.w);
    // O carimbo (SVG → PNG) é o passo caro: desenhado uma vez por professor e tamanho de página.
    const overlayKey = `${width}x${height}|${s.w}`;
    let overlay = cacheGet(overlayCache, overlayKey);
    if (!overlay) {
      overlay = await sharp(Buffer.from(watermarkSvg(width, height, s.w))).png().toBuffer();
      cacheSet(overlayCache, overlayKey, overlay, 64);
    }
    // A faixa "Uso exclusivo de …" vai ABAIXO da página (extend), sem cobrir conteúdo.
    // Uma etapa só (o composite roda depois do extend) e compressão rápida: ~0,28 s em vez de ~1,1 s por página
    // com 0,5 CPU (medido em 01/12), ~76 KB por página.
    out = await sharp(base).extend({ bottom: band, background: '#ffffff' })
      .composite([{ input: overlay, top: 0, left: 0 }]).webp({ quality: 78, effort: 1 }).toBuffer();
    cacheSet(pageCache, pageKey, out, 300);
  }
  await log({ ev: 'page', u: s.u, a: s.a, c: s.c, k: s.k, p: page, ip: (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? null });
  res.writeHead(200, {
    'Content-Type': 'image/webp', 'Content-Length': out.length, 'Cache-Control': 'private, no-store, max-age=0',
    'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(out);
}

// Capa da estante (decisão do Vinícius, 01/12/2026): a 1ª página do material (a capa dele), reduzida a 720 px e sem
// carimbo. Só a página 1, que é a vitrine do material; o conteúdo segue só pelo visualizador carimbado.
const COVER_RE = /^\/cover\/([0-9a-f-]{36})\.webp$/i;
async function serveCover(id: string, res: ServerResponse) {
  if (!UUID.test(id)) return json(res, 404, { code: 'NOT_FOUND' });
  const file = join(DATA, 'covers', `${id}.webp`);
  let out = await readFile(file).catch(() => null);
  if (!out) {
    // Do livro completo: a prévia leva a marca "AMOSTRA" na diagonal.
    const src = await readFile(join(DATA, 'pages', 'FULL', id, '1.webp')).catch(() => readFile(join(DATA, 'pages', 'PREVIEW', id, '1.webp'))).catch(() => null);
    if (!src) return json(res, 404, { code: 'COVER_NOT_READY' });
    out = await sharp(src).resize({ width: 720, withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    await mkdir(join(DATA, 'covers'), { recursive: true });
    const tmp = `${file}.${randomUUID().slice(0, 8)}`;
    await writeFile(tmp, out).then(() => rename(tmp, file)).catch(() => rm(tmp, { force: true }));
  }
  res.writeHead(200, {
    'Content-Type': 'image/webp', 'Content-Length': out.length, 'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(out);
}

async function log(entry: Record<string, unknown>) {
  const day = new Date().toISOString().slice(0, 10);
  try {
    await mkdir(join(DATA, 'logs'), { recursive: true });
    await appendFile(join(DATA, 'logs', `views-${day}.jsonl`), `${JSON.stringify({ t: new Date().toISOString(), ...entry })}\n`);
  } catch { /* log nunca derruba a entrega */ }
}

async function prerender(target: string) {
  const items = target === 'all'
    ? (await rest<Array<{ id: string }>>('/rest/v1/hub_content_items?select=id&is_active=eq.true&published_at=not.is.null&order=created_at.asc')).data ?? []
    : [{ id: target }];
  let done = 0;
  for (const { id } of items) {
    for (const asset of ['PREVIEW', 'FULL'] as const) {
      const a = await assetFor(id, asset);
      if (!a) { console.log(`${id} ${asset}: sem arquivo`); continue; }
      const t0 = Date.now();
      try { const n = await ensureRendered(id, asset, a.object_path); console.log(`${id} ${asset}: ${n} páginas em ${((Date.now() - t0) / 1000).toFixed(1)} s`); }
      catch (e) { console.log(`${id} ${asset}: FALHOU ${e instanceof Error ? e.message : ''}`); }
    }
    done += 1;
  }
  const total = await stat(join(DATA, 'pages')).then(() => 'ok').catch(() => 'vazio');
  console.log(`prerender: ${done} materiais (${total})`);
}

if (!SUPABASE_URL || !SERVICE_KEY || SECRET.length < 32) {
  console.error('[viewer] faltam SUPABASE_URL, SERVICE_ROLE_KEY ou VIEWER_SECRET (≥ 32)');
  process.exit(1);
}

const pre = process.argv.indexOf('--prerender');
if (pre !== -1) {
  prerender(process.argv[pre + 1] ?? 'all').then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
} else {
  createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname.replace(/^\/hub-viewer/, '');
    if (req.method === 'GET' && path === '/health') return json(res, 200, { ok: true });
    if (req.method === 'POST' && path === '/session') return void createSession(req, res).catch(() => json(res, 500, { code: 'HUB_VIEWER_FAILED' }));
    if (req.method === 'GET' && path === '/page') return void servePage(url, req, res).catch(() => json(res, 500, { code: 'HUB_VIEWER_FAILED' }));
    const cover = req.method === 'GET' ? COVER_RE.exec(path) : null;
    if (cover) return void serveCover(cover[1], res).catch(() => json(res, 500, { code: 'HUB_VIEWER_FAILED' }));
    return json(res, 404, { code: 'NOT_FOUND' });
  }).listen(PORT, () => console.log(`[viewer] ouvindo em ${PORT}`));
}
