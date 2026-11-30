// Parceiro e indicação (30/11/2026, pedido do Vinícius via Chefe de Gabinete).
// - Convite de parceiro: `/parceiro/<token>` (ou `/hub/parceiro/<token>` no system). O token sobrevive
//   ao cadastro/login em localStorage (a confirmação de e-mail abre outra aba) e é aceito uma vez pelo servidor.
// - Indicação: `?ref=<código>` em qualquer página do Hub. PRIMEIRO TOQUE: o primeiro código visto fica
//   (sessionStorage + cookie de 30 dias) e não é trocado por outro; o servidor grava na conta uma vez.

type ReadStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

export const PARTNER_STORAGE_KEY = 'wisewolf.hub.partner';
export const REF_STORAGE_KEY = 'wisewolf.hub.ref';
export const REF_COOKIE = 'ww_hub_ref';
const REF_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const PARTNER_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const PARTNER_PATH_PATTERN = /^(?:\/hub)?\/parceiro\/([0-9a-fA-F]{64})\/?$/;
export const REF_CODE_PATTERN = /^[a-z0-9]{4,24}$/;

export const partnerTokenFromPath = (pathname: string): string | null => {
  const match = PARTNER_PATH_PATTERN.exec(pathname || '');
  return match ? match[1].toLowerCase() : null;
};

/** Token do convite: da URL (e guarda) ou do que ficou guardado antes do login. */
export const readHubPartnerToken = (pathname: string, storage: ReadStorage): string | null => {
  const fromPath = partnerTokenFromPath(pathname);
  if (fromPath) {
    try { storage?.setItem(PARTNER_STORAGE_KEY, fromPath); } catch {}
    return fromPath;
  }
  try {
    const stored = storage?.getItem(PARTNER_STORAGE_KEY) || '';
    return PARTNER_TOKEN_PATTERN.test(stored) ? stored : null;
  } catch {
    return null;
  }
};

export const clearHubPartnerToken = (storage: Pick<Storage, 'removeItem'> | null) => {
  try { storage?.removeItem(PARTNER_STORAGE_KEY); } catch {}
};

/** A rota do convite vira a raiz do Hub (o resto do app só conhece as páginas do Hub). */
export const partnerPathBase = (pathname: string): string => (pathname.startsWith('/hub/') ? '/hub/' : '/');

export const normalizeRefCode = (value: string | null | undefined): string | null => {
  const code = String(value || '').trim().toLowerCase();
  return REF_CODE_PATTERN.test(code) ? code : null;
};

const readCookie = (cookie: string, name: string): string | null => {
  for (const part of (cookie || '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      try { return decodeURIComponent(rest.join('=')); } catch { return null; }
    }
  }
  return null;
};

interface CookieDoc { cookie: string }

/** Código guardado (sessionStorage primeiro, cookie depois). */
export const readHubRef = (storage: ReadStorage, doc: CookieDoc | null): string | null => {
  try {
    const stored = normalizeRefCode(storage?.getItem(REF_STORAGE_KEY));
    if (stored) return stored;
  } catch {}
  return doc ? normalizeRefCode(readCookie(doc.cookie, REF_COOKIE)) : null;
};

/**
 * Guarda o `?ref=` da URL SÓ se ainda não houver um (primeiro toque). Devolve o código em vigor.
 * Código inválido é ignorado e não apaga o anterior.
 */
export const captureHubRef = (search: string, storage: ReadStorage, doc: CookieDoc | null, secure = true): string | null => {
  const existing = readHubRef(storage, doc);
  if (existing) {
    // Mantém os dois lugares iguais (ex.: veio só do cookie numa aba nova).
    try { storage?.setItem(REF_STORAGE_KEY, existing); } catch {}
    return existing;
  }
  let fromUrl: string | null = null;
  try { fromUrl = normalizeRefCode(new URLSearchParams(search).get('ref')); } catch {}
  if (!fromUrl) return null;
  try { storage?.setItem(REF_STORAGE_KEY, fromUrl); } catch {}
  if (doc) {
    try {
      doc.cookie = `${REF_COOKIE}=${encodeURIComponent(fromUrl)}; Max-Age=${REF_COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
    } catch {}
  }
  return fromUrl;
};

export const clearHubRef = (storage: Pick<Storage, 'removeItem'> | null, doc: CookieDoc | null, secure = true) => {
  try { storage?.removeItem(REF_STORAGE_KEY); } catch {}
  if (doc) {
    try { doc.cookie = `${REF_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`; } catch {}
  }
};

/** Respostas do servidor que encerram a tentativa (não adianta repetir). */
export const REF_FINAL_CODES = new Set(['SELF_REFERRAL', 'ALREADY_REFERRED', 'CODE_INVALID', 'ACCOUNT_NOT_NEW', 'NOT_ELIGIBLE']);

export const PARTNER_INVITE_ERRORS: Record<string, string> = {
  INVITE_INVALID: 'Este convite de parceiro não é válido. Peça um link novo à Wise Wolf.',
  INVITE_EXPIRED: 'Este convite de parceiro venceu. Peça um link novo à Wise Wolf.',
  INVITE_USED: 'Este convite de parceiro já foi usado. Se foi você, é só entrar normalmente.',
  ALREADY_PARTNER: 'Sua conta já é de parceiro. É só entrar.',
};

export const hubReferralLink = (code: string): string => `https://hub.wisewolflanguage.com.br/?ref=${encodeURIComponent(code)}`;
