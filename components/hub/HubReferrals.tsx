// Tela "Indicações" do parceiro (30/11/2026). Só leitura: link para copiar, indicados (nome mascarado
// pelo servidor) e comissão. Fechamento e Pix são manuais pela direção por enquanto.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Gift, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { hubReferralLink } from './partner';

export interface HubReferralRow {
  label_masked: string;
  signed_up_at: string | null;
  status: string;
  months_paid: number;
  commission_total: number;
}

export interface HubReferralSummary {
  is_partner: boolean;
  code: string | null;
  link: string | null;
  month: { competence: string | null; amount: number };
  totals: { pending: number; paid: number };
  referrals: HubReferralRow[];
}

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const parseHubReferralSummary = (raw: unknown): HubReferralSummary | null => {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const month = (data.month || {}) as Record<string, unknown>;
  const totals = (data.totals || {}) as Record<string, unknown>;
  const code = typeof data.code === 'string' && data.code ? data.code : null;
  return {
    is_partner: data.is_partner === true,
    code,
    link: typeof data.link === 'string' && data.link ? data.link : code ? hubReferralLink(code) : null,
    month: { competence: typeof month.competence === 'string' ? month.competence : null, amount: num(month.amount) },
    totals: { pending: num(totals.pending), paid: num(totals.paid) },
    referrals: Array.isArray(data.referrals)
      ? data.referrals.map((row) => {
        const r = (row || {}) as Record<string, unknown>;
        return {
          label_masked: String(r.label_masked || 'Indicado'),
          signed_up_at: typeof r.signed_up_at === 'string' ? r.signed_up_at : null,
          status: String(r.status || ''),
          months_paid: num(r.months_paid),
          commission_total: num(r.commission_total),
        };
      })
      : [],
  };
};

/** Busca o resumo do parceiro. Sem a função no servidor (ou erro), não é parceiro: o menu não aparece. */
export const useHubReferralSummary = (accountId: string) => {
  const [summary, setSummary] = useState<HubReferralSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('hub_my_referrals');
      setSummary(error ? null : parseHubReferralSummary(data));
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load, accountId]);
  return { summary, loading, reload: load };
};

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const STATUS_LABEL: Record<string, string> = { TRIAL: 'Em teste', PAYING: 'Pagante', CANCELLED: 'Cancelou', FREE: 'Gratuito' };
const competenceLabel = (competence: string | null) => {
  if (!competence) return 'este mês';
  const [y, m] = competence.split('-').map(Number);
  if (!y || !m) return competence;
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export const HubReferrals: React.FC<{ summary: HubReferralSummary | null; loading: boolean; onReload: () => void }> = ({ summary, loading, onReload }) => {
  const [copied, setCopied] = useState(false);
  const link = summary?.link || '';
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };
  if (loading && !summary) return <p className="p-6 text-sm text-brand-muted">Carregando suas indicações…</p>;
  if (!summary?.is_partner) return <p className="p-6 text-sm text-brand-muted">Esta área é para parceiros da Wise Wolf.</p>;
  return (
    <div className="mx-auto max-w-4xl space-y-5" data-tour="hub-referrals">
      <header>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-tenant-primary">Parceiro Wise Wolf</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-brand-text">Indicações</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-brand-muted">
          Quem criar a conta pelo seu link fica ligado a você. Você recebe 30% de cada pagamento nos 12 primeiros meses da pessoa (no plano anual, 30% do ano, uma vez). A Wise Wolf fecha e paga por Pix todo mês.
        </p>
      </header>

      <section className="rounded-3xl border border-brand-border bg-brand-surface p-5">
        <p className="text-sm font-black text-brand-text">Seu link de indicação</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input readOnly value={link} aria-label="Seu link de indicação" onFocus={(e) => e.currentTarget.select()} className="min-h-12 w-full min-w-0 rounded-2xl border border-brand-border bg-brand-surface-2 px-4 text-sm font-bold text-brand-text" />
          <button type="button" onClick={() => void copy()} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-tenant-primary px-5 text-sm font-black text-white">
            {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copiado' : 'Copiar link'}
          </button>
        </div>
        {summary.code && <p className="mt-2 text-xs text-brand-muted">Código: <b className="text-brand-text">{summary.code}</b></p>}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-3xl border border-brand-border bg-brand-surface p-5">
          <p className="text-xs font-bold text-brand-muted">Comissão de {competenceLabel(summary.month.competence)}</p>
          <p className="mt-1 text-2xl font-black text-brand-text">{brl(summary.month.amount)}</p>
        </div>
        <div className="rounded-3xl border border-brand-border bg-brand-surface p-5">
          <p className="text-xs font-bold text-brand-muted">A receber</p>
          <p className="mt-1 text-2xl font-black text-brand-text">{brl(summary.totals.pending)}</p>
        </div>
        <div className="rounded-3xl border border-brand-border bg-brand-surface p-5">
          <p className="text-xs font-bold text-brand-muted">Já pago</p>
          <p className="mt-1 text-2xl font-black text-brand-text">{brl(summary.totals.paid)}</p>
        </div>
      </section>

      <section className="rounded-3xl border border-brand-border bg-brand-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-black text-brand-text">Seus indicados ({summary.referrals.length})</p>
          <button type="button" onClick={onReload} aria-label="Atualizar indicações" className="grid size-11 place-items-center rounded-2xl border border-brand-border text-brand-muted"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>
        </div>
        {summary.referrals.length === 0 ? (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-brand-surface-2 p-4 text-sm text-brand-muted"><Gift size={18} /> Ninguém se cadastrou pelo seu link ainda. Mande o link para um colega professor.</div>
        ) : (
          <ul className="mt-3 divide-y divide-brand-border">
            {summary.referrals.map((row, index) => (
              <li key={`${row.label_masked}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-brand-text">{row.label_masked}</p>
                  <p className="text-xs text-brand-muted">
                    {row.signed_up_at ? `Desde ${new Date(row.signed_up_at).toLocaleDateString('pt-BR')}` : ''}
                    {row.months_paid > 0 ? ` · ${row.months_paid} ${row.months_paid === 1 ? 'mês pago' : 'meses pagos'}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold text-brand-muted">{STATUS_LABEL[row.status] || row.status}</p>
                  <p className="font-black text-brand-text">{brl(row.commission_total)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default HubReferrals;
