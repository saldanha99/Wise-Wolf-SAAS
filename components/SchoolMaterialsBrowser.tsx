import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen, ChevronLeft, ChevronRight, FileText, Layers, Link as LinkIcon, Music, Pencil, Search, Trash2, Video, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { openMaterialAccess } from '../services/materialAccessService';
import {
  buildLibraryEntries, filterAndSortEntries, libraryFacets, paginate, NO_LEVEL,
  type LibraryCollection, type LibraryEntry, type LibraryMaterial, type LibrarySort,
} from '../lib/schoolLibrary';

// Biblioteca da escola em cartões (Gestão Pedagógica → Biblioteca).
// Um cartão por material (cópias juntas) ou por livro (abre as partes), com a
// capa da 1ª página quando ela existe. O Hub e a visão do aluno continuam no
// MaterialsLibrary.

interface Props {
  materials: LibraryMaterial[];
  collections: LibraryCollection[];
  nicheLabels: Record<string, string>;
  onEdit?: (m: LibraryMaterial) => void;
  onDelete?: (id: string) => void;
  onEditCollection?: (c: LibraryCollection) => void;
  onDeleteCollection?: (id: string) => void;
  emptyText?: string;
}

const PER_PAGE_OPTIONS = [12, 24, 48];

const SORT_LABELS: Record<LibrarySort, string> = {
  level: 'Nível: A1 → C2',
  title: 'Título: A → Z',
  recent: 'Mais recentes',
};

const typeIcon = (type?: string | null) => {
  const t = String(type || '').toUpperCase();
  if (t === 'VIDEO') return Video;
  if (t === 'AUDIO') return Music;
  if (t === 'LINK') return LinkIcon;
  return FileText;
};

const stripEmoji = (label: string) => label.replace(/^[^\p{L}\p{N}]+/u, '').trim();

const selectClass = 'h-10 min-w-0 rounded-xl border border-brand-border bg-brand-surface px-3 text-sm font-semibold text-brand-text focus:outline-hidden focus:ring-2 focus:ring-brand-accent/30';

const SchoolMaterialsBrowser: React.FC<Props> = ({
  materials, collections, nicheLabels, onEdit, onDelete, onEditCollection, onDeleteCollection,
  emptyText = 'Nenhum material na biblioteca ainda.',
}) => {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('ALL');
  const [niche, setNiche] = useState('ALL');
  const [type, setType] = useState('ALL');
  const [sort, setSort] = useState<LibrarySort>('level');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(12);
  const [openBook, setOpenBook] = useState<Extract<LibraryEntry, { kind: 'book' }> | null>(null);
  const [versionsOf, setVersionsOf] = useState<Extract<LibraryEntry, { kind: 'material' }> | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});

  const nicheName = (key: string) => stripEmoji(nicheLabels[key] || key) || key;

  const entries = useMemo(() => buildLibraryEntries(materials, collections), [materials, collections]);
  const facets = useMemo(() => libraryFacets(entries), [entries]);
  const visible = useMemo(
    () => filterAndSortEntries(entries, { search, level, niche, type, sort }),
    [entries, search, level, niche, type, sort],
  );
  const pageData = paginate(visible, page, perPage);

  // Filtro novo volta para a 1ª página.
  useEffect(() => { setPage(1); }, [search, level, niche, type, sort, perPage]);

  // Capas: URL assinada só do que está na tela (a página e o livro aberto).
  const coverPathOf = (entry: LibraryEntry) =>
    entry.kind === 'book' ? entry.parts.find(p => p.cover_path)?.cover_path : entry.material.cover_path;
  const wantedCovers = useMemo(() => {
    const paths = pageData.items.map(coverPathOf);
    if (openBook) paths.push(...openBook.parts.map(p => p.cover_path));
    return Array.from(new Set(paths.filter((p): p is string => Boolean(p)))).filter(p => !covers[p]);
  }, [pageData.items, openBook, covers]);

  useEffect(() => {
    if (wantedCovers.length === 0) return;
    let cancelled = false;
    supabase.storage.from('material-covers').createSignedUrls(wantedCovers, 3600).then(({ data }) => {
      if (cancelled || !data) return;
      const next: Record<string, string> = {};
      for (const item of data) if (item.path && item.signedUrl) next[item.path] = item.signedUrl;
      if (Object.keys(next).length) setCovers(prev => ({ ...prev, ...next }));
    });
    return () => { cancelled = true; };
  }, [wantedCovers.join('|')]);

  const openMaterial = async (m: LibraryMaterial) => {
    if (!m.file_url) return;
    setOpening(m.id || m.file_url);
    try {
      await openMaterialAccess(m.file_url);
    } catch {
      alert('Não foi possível abrir este material. Confirme seu acesso e tente novamente.');
    } finally {
      setOpening(null);
    }
  };

  const Cover: React.FC<{ path?: string | null; type?: string | null; book?: boolean }> = ({ path, type: kind, book }) => {
    const url = path ? covers[path] : undefined;
    const Icon = book ? BookOpen : typeIcon(kind);
    return (
      <span className="relative flex h-[72px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-brand-border bg-brand-accent/10 text-brand-accent">
        <Icon size={24} />
        {url && (
          <img
            src={url}
            alt=""
            loading="lazy"
            onError={e => { e.currentTarget.style.display = 'none'; }}
            className="absolute inset-0 h-full w-full bg-white object-contain"
          />
        )}
        {book && url && (
          <span className="absolute bottom-0 inset-x-0 bg-black/55 py-0.5 text-center text-[9px] font-black text-white">LIVRO</span>
        )}
      </span>
    );
  };

  const StatusBadge: React.FC<{ m: LibraryMaterial }> = ({ m }) => {
    if (m.approval_status === 'PENDING') return <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black text-amber-700 dark:text-amber-300">Em aprovação</span>;
    if (m.approval_status === 'REJECTED') return <span title={m.rejection_reason || ''} className="rounded-md bg-red-500/15 px-1.5 py-0.5 text-[10px] font-black text-red-700 dark:text-red-300">Reprovado</span>;
    return null;
  };

  const Badges: React.FC<{ entry: LibraryEntry }> = ({ entry }) => (
    <span className="mt-1.5 flex flex-wrap items-center gap-1">
      <span className="rounded-md bg-brand-accent/10 px-1.5 py-0.5 text-[10px] font-black text-brand-accent">
        {entry.level === NO_LEVEL ? 'Sem nível' : entry.level}
      </span>
      <span className="rounded-md bg-brand-surface-2 px-1.5 py-0.5 text-[10px] font-bold text-brand-muted">{nicheName(entry.niche)}</span>
      {entry.kind === 'book' && (
        <span className="rounded-md bg-brand-surface-2 px-1.5 py-0.5 text-[10px] font-bold text-brand-muted">{entry.parts.length} partes</span>
      )}
      {entry.kind === 'material' && <StatusBadge m={entry.material} />}
    </span>
  );

  const actionButton = 'rounded-lg p-1.5 text-brand-muted transition-colors hover:bg-brand-surface-2';

  const renderEntry = (entry: LibraryEntry) => {
    const isBook = entry.kind === 'book';
    const busy = !isBook && opening === (entry.material.id || entry.material.file_url);
    return (
      <li key={entry.key} className="group relative flex flex-wrap items-center gap-3 rounded-2xl border border-brand-border bg-brand-surface p-3 transition-all hover:border-brand-accent/40 hover:shadow-sm">
        <button
          type="button"
          disabled={busy}
          onClick={() => (isBook ? setOpenBook(entry) : void openMaterial(entry.material))}
          className="flex min-w-0 flex-1 basis-full items-center gap-3 text-left disabled:opacity-60"
          aria-label={isBook ? `Abrir o livro ${entry.title}` : `Abrir ${entry.title}`}
        >
          <Cover path={coverPathOf(entry)} type={isBook ? null : entry.material.type} book={isBook} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-bold leading-snug text-brand-text group-hover:text-brand-accent">{entry.title}</span>
            <Badges entry={entry} />
          </span>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-accent text-white dark:text-brand-bg">
            <ChevronRight size={16} />
          </span>
        </button>
        {(onEdit || onDelete || onEditCollection || onDeleteCollection || (!isBook && entry.olderVersions.length > 0)) && (
          <span className="-mt-1 flex w-full justify-end gap-0.5 border-t border-brand-border pt-1 sm:absolute sm:right-12 sm:top-1.5 sm:mt-0 sm:w-auto sm:rounded-lg sm:border-0 sm:bg-brand-surface/95 sm:pt-0 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            {!isBook && entry.olderVersions.length > 0 && (
              <button type="button" onClick={() => setVersionsOf(entry)} className={`${actionButton} text-[10px] font-black`} title="Outras cópias deste material">
                +{entry.olderVersions.length}
              </button>
            )}
            {isBook && onEditCollection && (
              <button type="button" onClick={() => onEditCollection(entry.collection)} className={`${actionButton} hover:text-brand-accent`} title="Editar livro"><Pencil size={14} /></button>
            )}
            {isBook && onDeleteCollection && (
              <button type="button" onClick={() => onDeleteCollection(entry.collection.id)} className={`${actionButton} hover:text-red-500`} title="Excluir livro (as partes viram avulsas)"><Trash2 size={14} /></button>
            )}
            {!isBook && onEdit && entry.material.id && (
              <button type="button" onClick={() => onEdit(entry.material)} className={`${actionButton} hover:text-brand-accent`} title="Editar material"><Pencil size={14} /></button>
            )}
            {!isBook && onDelete && entry.material.id && (
              <button type="button" onClick={() => onDelete(entry.material.id!)} className={`${actionButton} hover:text-red-500`} title="Excluir material"><Trash2 size={14} /></button>
            )}
          </span>
        )}
      </li>
    );
  };

  const hasFilter = Boolean(search.trim()) || level !== 'ALL' || niche !== 'ALL' || type !== 'ALL';

  return (
    <div data-tour="school-library-grid" className="flex flex-col gap-4">
      {/* Filtros */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <label className="relative col-span-2 lg:col-span-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-muted" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar materiais..."
            aria-label="Buscar materiais"
            className="h-10 w-full rounded-xl border border-brand-border bg-brand-surface pl-9 pr-3 text-sm text-brand-text placeholder:text-brand-muted focus:outline-hidden focus:ring-2 focus:ring-brand-accent/30"
          />
        </label>
        <select aria-label="Nível" value={level} onChange={e => setLevel(e.target.value)} className={selectClass}>
          <option value="ALL">Todos os níveis</option>
          {facets.levels.map(l => <option key={l} value={l}>{l === NO_LEVEL ? 'Sem nível' : l}</option>)}
        </select>
        <select aria-label="Nicho" value={niche} onChange={e => setNiche(e.target.value)} className={selectClass}>
          <option value="ALL">Todos os nichos</option>
          {facets.niches
            .map(k => ({ k, label: nicheName(k) }))
            .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
            .map(({ k, label }) => <option key={k} value={k}>{label}</option>)}
        </select>
        <select aria-label="Ordenar" value={sort} onChange={e => setSort(e.target.value as LibrarySort)} className={`${selectClass} col-span-2 lg:col-span-1`}>
          {(Object.keys(SORT_LABELS) as LibrarySort[]).map(s => <option key={s} value={s}>Ordenar: {SORT_LABELS[s]}</option>)}
        </select>
      </div>

      {facets.types.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {['ALL', ...facets.types].map(t => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}
              className={`rounded-full px-3 py-1 text-xs font-bold ${type === t ? 'bg-brand-accent text-white dark:text-brand-bg' : 'bg-brand-surface-2 text-brand-muted hover:text-brand-text'}`}>
              {t === 'ALL' ? 'Todos os tipos' : t}
            </button>
          ))}
        </div>
      )}

      <p className="text-xs font-semibold text-brand-muted">
        {visible.length} {visible.length === 1 ? 'resultado' : 'resultados'}
        {hasFilter && (
          <button type="button" onClick={() => { setSearch(''); setLevel('ALL'); setNiche('ALL'); setType('ALL'); }} className="ml-2 font-bold text-brand-accent hover:underline">
            Limpar filtros
          </button>
        )}
      </p>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-brand-border py-12 text-center text-sm text-brand-muted">
          {hasFilter ? 'Nenhum material com esses filtros.' : emptyText}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {pageData.items.map(renderEntry)}
        </ul>
      )}

      {/* Paginação */}
      {visible.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-border pt-4">
          <div className="flex items-center gap-2">
            <button type="button" disabled={pageData.page <= 1} onClick={() => setPage(pageData.page - 1)}
              className="flex h-10 items-center gap-1 rounded-xl border border-brand-border px-3 text-sm font-bold text-brand-text disabled:opacity-40">
              <ChevronLeft size={16} /> Anterior
            </button>
            <button type="button" disabled={pageData.page >= pageData.totalPages} onClick={() => setPage(pageData.page + 1)}
              className="flex h-10 items-center gap-1 rounded-xl bg-brand-accent px-4 text-sm font-bold text-white disabled:opacity-40 dark:text-brand-bg">
              Próxima <ChevronRight size={16} />
            </button>
            <span className="text-sm font-semibold text-brand-muted">Página {pageData.page} de {pageData.totalPages}</span>
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-brand-muted">
            Por página
            <select value={perPage} onChange={e => setPerPage(Number(e.target.value))} className={selectClass}>
              {PER_PAGE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      )}

      {/* Livro aberto: as partes */}
      {openBook && (
        <div className="fixed inset-0 z-100 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4" onClick={() => setOpenBook(null)}>
          <div role="dialog" aria-modal="true" aria-label={openBook.title} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-brand-border bg-brand-surface p-5 sm:rounded-3xl" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-bold text-brand-muted"><Layers size={13} /> Livro · {openBook.parts.length} partes</p>
                <h3 className="text-lg font-black text-brand-text">{openBook.title}</h3>
                <Badges entry={openBook} />
              </div>
              <button type="button" onClick={() => setOpenBook(null)} className="rounded-xl p-2 text-brand-muted hover:bg-brand-surface-2" aria-label="Fechar"><X size={18} /></button>
            </div>
            <ul className="space-y-2">
              {openBook.parts.map(part => (
                <li key={part.id} className="group flex items-center gap-3 rounded-2xl border border-brand-border p-2.5 hover:border-brand-accent/40">
                  <button type="button" onClick={() => void openMaterial(part)} disabled={opening === (part.id || part.file_url)} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60">
                    <Cover path={part.cover_path} type={part.type} />
                    <span className="min-w-0 flex-1">
                      {part.part_number != null && <span className="text-[10px] font-black uppercase text-brand-accent">Parte {part.part_number}</span>}
                      <span className="block truncate text-sm font-bold text-brand-text">{part.title}</span>
                      <StatusBadge m={part} />
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-brand-muted" />
                  </button>
                  {onEdit && part.id && <button type="button" onClick={() => { setOpenBook(null); onEdit(part); }} className={`${actionButton} hover:text-brand-accent`} title="Editar parte"><Pencil size={14} /></button>}
                  {onDelete && part.id && <button type="button" onClick={() => { setOpenBook(null); onDelete(part.id!); }} className={`${actionButton} hover:text-red-500`} title="Excluir parte"><Trash2 size={14} /></button>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Cópias de um material */}
      {versionsOf && (
        <div className="fixed inset-0 z-100 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4" onClick={() => setVersionsOf(null)}>
          <div role="dialog" aria-modal="true" aria-label="Outras cópias" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-brand-border bg-brand-surface p-5 sm:rounded-3xl" onClick={e => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-brand-text">Outras cópias</h3>
                <p className="text-xs text-brand-muted">O cartão mostra a cópia aprovada mais nova de "{versionsOf.title}". Estas são as outras que existem na biblioteca.</p>
              </div>
              <button type="button" onClick={() => setVersionsOf(null)} className="rounded-xl p-2 text-brand-muted hover:bg-brand-surface-2" aria-label="Fechar"><X size={18} /></button>
            </div>
            <ul className="space-y-2">
              {versionsOf.olderVersions.map(v => (
                <li key={v.id} className="flex items-center gap-2 rounded-xl border border-brand-border p-2.5">
                  <button type="button" onClick={() => void openMaterial(v)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-bold text-brand-text">{v.title}</span>
                    <span className="flex items-center gap-1.5 text-xs text-brand-muted">
                      {v.created_at ? new Date(v.created_at).toLocaleDateString('pt-BR') : 'sem data'} <StatusBadge m={v} />
                    </span>
                  </button>
                  {onEdit && v.id && <button type="button" onClick={() => { setVersionsOf(null); onEdit(v); }} className={`${actionButton} hover:text-brand-accent`} title="Editar"><Pencil size={14} /></button>}
                  {onDelete && v.id && <button type="button" onClick={() => { setVersionsOf(null); onDelete(v.id!); }} className={`${actionButton} hover:text-red-500`} title="Excluir"><Trash2 size={14} /></button>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default SchoolMaterialsBrowser;
