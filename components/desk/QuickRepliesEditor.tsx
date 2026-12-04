import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { QuickReply } from '../../lib/desk';

/** Lista editável de respostas rápidas (atalho, título, texto com {nome}). */
export const QuickRepliesEditor: React.FC<{
  items: QuickReply[];
  onChange: (items: QuickReply[]) => void;
  disabled?: boolean;
}> = ({ items, onChange, disabled }) => {
  const update = (index: number, patch: Partial<QuickReply>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="space-y-2">
      {items.length === 0 && (
        <p className="text-xs text-brand-muted">Nenhuma resposta rápida ainda.</p>
      )}
      {items.map((item, index) => (
        <div key={index} className="grid gap-2 rounded-xl border border-brand-border bg-brand-surface-2 p-2 sm:grid-cols-[8rem_10rem_minmax(0,1fr)_auto]">
          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Atalho
            <div className="mt-1 flex items-center rounded-lg border border-brand-border bg-brand-surface px-2">
              <span className="text-xs font-black text-tenant-primary">/</span>
              <input
                value={item.shortcut}
                disabled={disabled}
                onChange={(event) => update(index, { shortcut: event.target.value.toLowerCase().replace(/^\/+/, '').slice(0, 30) })}
                className="min-h-8 w-full bg-transparent px-1 text-xs font-bold normal-case tracking-normal text-brand-text outline-hidden"
                placeholder="preco"
              />
            </div>
          </label>
          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Título
            <input
              value={item.title}
              disabled={disabled}
              onChange={(event) => update(index, { title: event.target.value.slice(0, 60) })}
              className="mt-1 min-h-8 w-full rounded-lg border border-brand-border bg-brand-surface px-2 text-xs font-bold normal-case tracking-normal text-brand-text"
              placeholder="Valores do plano"
            />
          </label>
          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Texto (use {'{nome}'} para o primeiro nome)
            <textarea
              value={item.text}
              disabled={disabled}
              rows={2}
              onChange={(event) => update(index, { text: event.target.value.slice(0, 2000) })}
              className="mt-1 w-full rounded-lg border border-brand-border bg-brand-surface px-2 py-1.5 text-xs normal-case tracking-normal text-brand-text"
              placeholder="Oi {nome}! ..."
            />
          </label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(items.filter((_, i) => i !== index))}
            className="self-end rounded-lg p-2 text-red-500 hover:bg-red-500/10"
            aria-label={`Remover /${item.shortcut || 'resposta'}`}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || items.length >= 50}
        onClick={() => onChange([...items, { shortcut: '', title: '', text: '' }])}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-dashed border-brand-border px-3 text-xs font-black text-brand-text disabled:opacity-50"
      >
        <Plus size={14} aria-hidden="true" /> Adicionar resposta
      </button>
    </div>
  );
};

export default QuickRepliesEditor;
