// Visualizador da Biblioteca do Hub, só leitura (decisão do Vinícius, 01/12/2026): o material abre aqui, página por
// página, como imagem carimbada com o nome e o e-mail do professor. Não há botão de baixar nem link para o arquivo.
// O que garante: o PDF nunca chega ao navegador. O que só dissuade: bloqueio de clique direito, Ctrl+S/P e impressão.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export const HUB_VIEW_ONLY = import.meta.env.VITE_HUB_VIEW_ONLY === 'true';
const VIEWER_BASE = (import.meta.env.VITE_HUB_VIEWER_URL as string | undefined)?.replace(/\/+$/, '') || '/hub-viewer';

export interface ViewerSessionInfo { session: string; pages: number; expiresIn: number }

export async function openViewerSession(accountId: string, contentId: string, asset: 'FULL' | 'PREVIEW'): Promise<ViewerSessionInfo> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('AUTH_REQUIRED');
  const r = await fetch(`${VIEWER_BASE}/session`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId, contentId, asset }),
  });
  const body = await r.json().catch(() => ({})) as Partial<ViewerSessionInfo> & { code?: string };
  if (!r.ok || !body.session || !body.pages) throw new Error(body.code || 'CONTENT_UNAVAILABLE');
  return body as ViewerSessionInfo;
}

export const viewerPageUrl = (session: string, page: number) => `${VIEWER_BASE}/page?s=${encodeURIComponent(session)}&p=${page}`;

interface Props {
  title: string;
  accountId: string;
  contentId: string;
  asset: 'FULL' | 'PREVIEW';
  initial: ViewerSessionInfo;
  onClose: () => void;
}

export default function HubLibraryViewer({ title, accountId, contentId, asset, initial, onClose }: Props) {
  const [info, setInfo] = useState(initial);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const renewing = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Páginas já baixadas desta sessão (blob na memória): a atual primeiro, depois as próximas, para virar sem espera.
  const pagesRef = useRef(new Map<number, string>());
  const inflight = useRef(new Set<number>());
  const [, setTick] = useState(0);
  const pageRef = useRef(1);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const go = useCallback((delta: number) => {
    setPage((p) => Math.min(info.pages, Math.max(1, p + delta)));
  }, [info.pages]);

  pageRef.current = page;
  useEffect(() => { setError(''); }, [page, info.session]);

  // Sessão nova (renovada): descarta o que era da anterior.
  useEffect(() => {
    const map = pagesRef.current;
    const flight = inflight.current;
    return () => { for (const u of map.values()) URL.revokeObjectURL(u); map.clear(); flight.clear(); };
  }, [info.session]);

  // Erro só aparece se a página falhada é a que está na tela agora (pode ter começado como adiantada).
  const fetchPage = useCallback(async (n: number, session: string) => {
    if (pagesRef.current.has(n) || inflight.current.has(n)) return;
    inflight.current.add(n);
    try {
      const r = await fetch(viewerPageUrl(session, n), { cache: 'no-store' });
      if (!r.ok) {
        if (mountedRef.current && n === pageRef.current) await onPageError(r.status);
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      if (!mountedRef.current || session !== infoRef.current.session) { URL.revokeObjectURL(url); return; }
      pagesRef.current.set(n, url);
      renewing.current = false;
      setTick((t) => t + 1);
    } catch {
      if (mountedRef.current && n === pageRef.current) setError('Sem conexão. Confira a internet e tente de novo.');
    } finally {
      inflight.current.delete(n);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const session = info.session;
    void (async () => {
      await fetchPage(page, session);
      for (const n of [page + 1, page + 2, page - 1]) if (n >= 1 && n <= info.pages) void fetchPage(n, session);
    })();
    // Guarda só uma janela pequena em volta da página atual.
    for (const [n, u] of pagesRef.current) if (n < page - 3 || n > page + 3) { URL.revokeObjectURL(u); pagesRef.current.delete(n); }
  }, [page, info.session, info.pages, fetchPage]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'p')) { e.preventDefault(); return; }
      if (k === 'escape') onClose();
      else if (k === 'arrowright' || k === 'pagedown') go(1);
      else if (k === 'arrowleft' || k === 'pageup') go(-1);
    };
    const block = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('beforeprint', block);
    document.body.classList.add('hub-viewer-open');
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('beforeprint', block);
      document.body.classList.remove('hub-viewer-open');
    };
  }, [go, onClose]);

  const infoRef = useRef(info);
  infoRef.current = info;

  // A sessão vence em 15 min: na primeira recusa da página pede outra (conta como uma nova abertura).
  async function onPageError(status: number) {
    if (status === 429) { setError('Muitas páginas em pouco tempo. Aguarde um minuto.'); return; }
    if (renewing.current || status !== 401) { setError('Não foi possível mostrar esta página agora.'); return; }
    renewing.current = true;
    try {
      setInfo(await openViewerSession(accountId, contentId, asset));
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(code === 'VIEWER_RATE_LIMITED' ? 'Muitas páginas em pouco tempo. Aguarde um minuto.' : 'Não foi possível mostrar esta página agora.');
    } finally {
      window.setTimeout(() => { renewing.current = false; }, 5000);
    }
  }

  const src = pagesRef.current.get(page);
  const loading = !src;

  return (
    <div className="hub-viewer" role="dialog" aria-modal="true" aria-label={`${title}, página ${page} de ${info.pages}`} onContextMenu={(e) => e.preventDefault()}>
      <style>{`
        .hub-viewer { position: fixed; inset: 0; z-index: 115; display: flex; flex-direction: column; background: oklch(0.16 0.02 270); color: #fff; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
        .hub-viewer__bar { display: flex; align-items: center; gap: 8px; padding: max(8px, env(safe-area-inset-top)) 12px 8px; border-bottom: 1px solid oklch(1 0 0 / .1); }
        .hub-viewer__title { flex: 1; min-width: 0; font-weight: 700; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .hub-viewer__btn { min-width: 44px; min-height: 44px; display: inline-grid; place-items: center; border-radius: 12px; background: oklch(1 0 0 / .08); color: #fff; border: 0; }
        .hub-viewer__btn:disabled { opacity: .35; }
        .hub-viewer__stage { flex: 1; min-height: 0; overflow: auto; display: grid; place-items: center; padding: 12px; touch-action: pan-x pan-y pinch-zoom; }
        .hub-viewer__page { max-width: 100%; max-height: 100%; width: auto; height: auto; background: #fff; border-radius: 6px; box-shadow: 0 10px 40px oklch(0 0 0 / .4); pointer-events: none; -webkit-user-drag: none; }
        .hub-viewer__foot { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 12px max(8px, env(safe-area-inset-bottom)); font-size: 14px; font-variant-numeric: tabular-nums; }
        .hub-viewer__note { font-size: 12px; opacity: .7; text-align: center; padding: 0 12px 6px; }
        @media print { body.hub-viewer-open * { display: none !important; } }
      `}</style>
      <div className="hub-viewer__bar">
        <span className="hub-viewer__title">{title}{asset === 'PREVIEW' ? ' · prévia' : ''}</span>
        <button ref={closeRef} type="button" className="hub-viewer__btn" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
      </div>
      <div className="hub-viewer__stage">
        {loading && !error && <Loader2 className="animate-spin" size={28} aria-label="Carregando página" style={{ position: 'absolute' }} />}
        {error
          ? <p role="alert" style={{ maxWidth: 320, textAlign: 'center' }}>{error}</p>
          : (
            src && (
              <img
                key={`${info.session.slice(-12)}-${page}`}
                className="hub-viewer__page"
                src={src}
                alt={`Página ${page} de ${info.pages}`}
                draggable={false}
                decoding="async"
              />
            )
          )}
      </div>
      <div className="hub-viewer__note">Uso dentro do Hub. Cada página leva o seu nome e e-mail.</div>
      <div className="hub-viewer__foot">
        <button type="button" className="hub-viewer__btn" onClick={() => go(-1)} disabled={page <= 1} aria-label="Página anterior"><ChevronLeft size={22} /></button>
        <span aria-live="polite">{page} / {info.pages}</span>
        <button type="button" className="hub-viewer__btn" onClick={() => go(1)} disabled={page >= info.pages} aria-label="Próxima página"><ChevronRight size={22} /></button>
      </div>
    </div>
  );
}
