import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { HUB_COLLECTION_HUE, HUB_COLLECTION_LABEL, hubCoverTitle, hubShelfCovers, type HubCover } from './covers';

export interface HubShelfItem {
  id: string;
  title: string;
  level_tag?: string | null;
  niche?: string | null;
  skills?: string[] | null;
}

const LEVEL_LABEL: Record<string, string> = { A1: 'Iniciante', A2: 'Básico', B1: 'Intermediário', B2: 'Intermediário superior', C1: 'Avançado', C2: 'Proficiente' };
export const SKILL_LABEL: Record<string, string> = { reading: 'Leitura', vocabulary: 'Vocabulário', speaking: 'Fala', writing: 'Escrita', grammar: 'Gramática', listening: 'Compreensão oral' };

// Capa com a 1ª página do próprio material (servida pelo visualizador só leitura). Sem a página convertida, a arte antiga.
const HUB_PHOTO_COVERS = import.meta.env.VITE_HUB_VIEW_ONLY === 'true';
const VIEWER_BASE = (import.meta.env.VITE_HUB_VIEWER_URL as string | undefined)?.replace(/\/+$/, '') || '/hub-viewer';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failedPhotos = new Set<string>();
export const hubPhotoCoverUrl = (id: string): string | null => (HUB_PHOTO_COVERS && UUID_RE.test(id) && !failedPhotos.has(id) ? `${VIEWER_BASE}/cover/${id}.webp` : null);

export const HubCoverArt: React.FC<{ item: HubShelfItem; cover: HubCover; photo?: string | null; onPhotoError?: () => void }> = ({ item, cover, photo, onPhotoError }) => {
  const v = cover.variant;
  if (photo) {
    return (
      <div className="hs-cover hs-cover--photo">
        <img src={photo} alt="" loading="lazy" decoding="async" draggable={false} onError={() => { failedPhotos.add(item.id); onPhotoError?.(); }} />
      </div>
    );
  }
  return (
    <div className={`hs-cover hs-cover--ink-${cover.ink}`} style={{ ['--hue' as string]: HUB_COLLECTION_HUE[cover.collection] }}>
      {cover.url && <div className="hs-cover__art" style={{ backgroundImage: `url('${cover.url}')`, backgroundSize: `${v.zoom}% auto`, backgroundPosition: `${v.x}% ${v.y}%`, filter: v.hue ? `hue-rotate(${v.hue}deg)` : undefined }} />}
      {v.band > 0 && <div className={`hs-cover__band hs-cover__band--${v.band}`} />}
      <div className="hs-cover__inner">
        <span className="hs-cover__series">{HUB_COLLECTION_LABEL[cover.collection]}</span>
        <span className="hs-cover__title">{hubCoverTitle(item.title)}</span>
        {item.level_tag && <span className="hs-cover__level">{item.level_tag}</span>}
        <span className="hs-cover__brand">Wise Wolf Hub</span>
      </div>
    </div>
  );
};

export const HubBook: React.FC<{ item: HubShelfItem; cover: HubCover; onOpen?: () => void; tabIndex?: number; usePhoto?: boolean }> = ({ item, cover, onOpen, tabIndex, usePhoto }) => {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = usePhoto && !photoFailed ? hubPhotoCoverUrl(item.id) : null;
  const spineStyle = { background: `linear-gradient(180deg, oklch(0.5 0.15 ${HUB_COLLECTION_HUE[cover.collection]}), oklch(0.3 0.1 ${HUB_COLLECTION_HUE[cover.collection]}))`, color: 'oklch(0.97 0.01 85)' };
  return (
    <button type="button" className={`hs-book${photo ? ' hs-book--photo' : ''}`} onClick={onOpen} tabIndex={tabIndex} aria-label={`${item.title}${item.level_tag ? `, nível ${item.level_tag}` : ''}`} data-cover={`${cover.file ?? cover.collection}:${cover.variant.zoom}:${cover.variant.x}`}>
      <div className="hs-book__back" style={spineStyle} />
      <div className={`hs-book__spine hs-spine--${cover.variant.spine}`} style={spineStyle}><span>{hubCoverTitle(item.title)}</span></div>
      <div className="hs-book__pages" />
      <div className="hs-book__front"><HubCoverArt item={item} cover={cover} photo={photo} onPhotoError={() => setPhotoFailed(true)} /></div>
    </button>
  );
};

export const HubBookReader: React.FC<{
  item: HubShelfItem; cover: HubCover; onClose: () => void; children: React.ReactNode;
}> = ({ item, cover, onClose, children }) => {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpen(true));
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      // Devolve o foco ao livro que abriu o leitor (a11y).
      if (opener?.isConnected) opener.focus();
    };
  }, [onClose]);
  return (
    <div className={`hs-reader ${open ? 'hs-reader--open' : ''}`} role="dialog" aria-modal="true" aria-labelledby="hs-reader-title" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <button ref={closeRef} type="button" onClick={onClose} className="hs-btn hs-btn--sm" style={{ position: 'absolute', top: 18, right: 18 }}><X size={15} />Fechar</button>
      <div className="hs-reader__book">
        <div className="hs-reader__page">
          <span className="hs-kicker" style={{ color: 'oklch(0.5 0.15 30)' }}>{HUB_COLLECTION_LABEL[cover.collection]}{item.level_tag ? ` · ${item.level_tag} ${LEVEL_LABEL[item.level_tag] ?? ''}` : ''}</span>
          <h3 id="hs-reader-title" className="hs-display" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.15 }}>{item.title}</h3>
          {!!item.skills?.length && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{item.skills.map((s) => <span key={s} className="hs-chip" style={{ background: 'oklch(0.93 0.01 285)', color: 'oklch(0.3 0.02 285)', borderColor: 'transparent' }}>{SKILL_LABEL[s] ?? s}</span>)}</div>}
          {children}
        </div>
        <div className="hs-reader__cover" aria-hidden="true">
          <div style={{ ['--w' as string]: 'min(300px, 38vw)' } as React.CSSProperties} className="hs-reader__coverbox"><HubCoverArt item={item} cover={cover} photo={hubPhotoCoverUrl(item.id)} /></div>
          <div className="hs-reader__endpaper">{HUB_COLLECTION_LABEL[cover.collection]}</div>
        </div>
      </div>
    </div>
  );
};

export const HubShelves: React.FC<{
  items: HubShelfItem[];
  group: 'level' | 'skill';
  onOpen: (item: HubShelfItem, cover: HubCover) => void;
}> = ({ items, group, onOpen }) => {
  const rows = useMemo(() => {
    const keys = group === 'level' ? ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] : Object.keys(SKILL_LABEL);
    const out = keys.map((key) => ({ key, items: items.filter((it) => group === 'level' ? it.level_tag === key : (it.skills ?? []).includes(key)) })).filter((r) => r.items.length);
    if (group === 'level') {
      const rest = items.filter((it) => !it.level_tag || !keys.includes(it.level_tag));
      if (rest.length) out.push({ key: 'outros', items: rest });
    }
    return out;
  }, [group, items]);
  return (
    <div>
      {rows.map((row) => (
        <section key={row.key} className="hs-shelf" aria-label={`Prateleira ${group === 'level' ? row.key : SKILL_LABEL[row.key] ?? row.key}`}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '0 4px' }}>
            <h2 style={{ fontSize: 22, fontWeight: 700 }}>{group === 'level' ? (row.key === 'outros' ? 'Outros' : row.key) : SKILL_LABEL[row.key]}</h2>
            {group === 'level' && LEVEL_LABEL[row.key] && <span style={{ color: 'var(--hs-muted)', fontWeight: 600 }}>{LEVEL_LABEL[row.key]}</span>}
            <span style={{ color: 'var(--hs-muted)', fontSize: 13 }}>{row.items.length} {row.items.length === 1 ? 'aula' : 'aulas'}</span>
          </div>
          <div className="hs-shelf__track">
            {hubShelfCovers(row.items).map(({ item, cover }) => <HubBook key={item.id} item={item} cover={cover} usePhoto onOpen={() => onOpen(item, cover)} />)}
          </div>
          <div className="hs-shelf__plank" aria-hidden="true" />
        </section>
      ))}
    </div>
  );
};
