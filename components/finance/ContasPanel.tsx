import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { localYMD } from '../../lib/dateUtils';
import { buildContas, grade, totais, type Conta, type Lado, type OneOffRow, type RecurringRow, type Situacao } from '../../lib/finance/contas';
import { monthLabel } from '../../lib/finance/valuationInputs';
import { money } from './financeUi';

// Contas a pagar e a receber (padrão do MotoFix): cartões que filtram, grade de 6 meses
// e cadastro de custo avulso/variável. Custo avulso pago vira SAÍDA no caixa com a conta
// do DRE (migration 20261130150000); sem ela a tela mostra o resto e avisa.

interface ContaDre { code: string; label: string; kind: string }

const SIT_LABEL: Record<Situacao, string> = { VENCIDA: 'Vencida', HOJE: 'Vence hoje', A_VENCER: 'A vencer' };
const SIT_CLS: Record<Situacao, string> = { VENCIDA: 'bg-red-100 text-red-700', HOJE: 'bg-amber-100 text-amber-800', A_VENCER: 'bg-brand-surface-2 text-brand-muted' };
const ORIGEM: Record<Conta['origem'], string> = { MENSALIDADE: 'Mensalidade', REPASSE: 'Repasse', CUSTO_FIXO: 'Custo fixo', CUSTO_AVULSO: 'Custo avulso' };
const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

const ContasPanel: React.FC = () => {
  const hoje = localYMD(new Date());
  const [contas, setContas] = useState<Conta[]>([]);
  const [contasDre, setContasDre] = useState<ContaDre[]>([]);
  const [avulsosOk, setAvulsosOk] = useState(true);
  const [antigos, setAntigos] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<{ lado: Lado | 'TODOS'; sit: Situacao | 'TODAS' }>({ lado: 'TODOS', sit: 'TODAS' });
  const [form, setForm] = useState<null | { description: string; supplier: string; amount: string; account_code: string; kind: 'FIXO' | 'VARIAVEL'; due_date: string }>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rec, clo, recur, avu] = await Promise.all([
        supabase.from('student_payments').select('id,student_id,status,value,due_date,description').in('status', ['PENDING', 'OVERDUE']).range(0, 4999),
        supabase.from('teacher_closings').select('id,teacher_id,month_year,status,total_amount,paid_at').is('paid_at', null).range(0, 4999),
        supabase.rpc('list_recurring_expenses'),
        supabase.rpc('finance_one_off_costs_list'),
      ]);
      if (rec.error || clo.error) throw new Error((rec.error || clo.error)!.message);
      const ids = Array.from(new Set([...(rec.data ?? []).map(r => r.student_id), ...(clo.data ?? []).map(c => c.teacher_id)].filter(Boolean))) as string[];
      const names: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.from('profiles').select('id,full_name').in('id', ids.slice(i, i + 200));
        (data ?? []).forEach(p => { names[p.id] = (p.full_name || '').trim(); });
      }
      const recurring = ((recur.data as { despesas?: RecurringRow[] } | null)?.despesas ?? []);
      const recurContas = ((recur.data as { contas?: ContaDre[] } | null)?.contas ?? []);
      let oneOff: OneOffRow[] = [];
      if (avu.error) {
        setAvulsosOk(false);
        setContasDre(recurContas.filter(c => ['DEDUCAO', 'CUSTO', 'DESPESA'].includes(c.kind)));
      } else {
        setAvulsosOk(true);
        oneOff = ((avu.data as { items?: OneOffRow[] })?.items ?? []);
        setContasDre(((avu.data as { contas?: ContaDre[] })?.contas ?? recurContas));
      }
      const closings = clo.data ?? [];
      const limite = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 3, 1)).toISOString().slice(0, 7);
      setAntigos(closings.filter(c => c.month_year < limite && Number(c.total_amount) > 0 && !['REJECTED', 'REJEITADO'].includes(String(c.status).toUpperCase())).length);
      setContas(buildContas({ hoje, receivables: rec.data ?? [], studentNames: names, closings, teacherNames: names, recurring, oneOff }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar as contas.');
    }
    setLoading(false);
  }, [hoje]);

  useEffect(() => { void load(); }, [load]);

  const tRec = useMemo(() => totais(contas, 'RECEBER'), [contas]);
  const tPag = useMemo(() => totais(contas, 'PAGAR'), [contas]);
  const g = useMemo(() => grade(contas, hoje), [contas, hoje]);
  const lista = contas.filter(c => (filtro.lado === 'TODOS' || c.lado === filtro.lado) && (filtro.sit === 'TODAS' || c.situacao === filtro.sit));

  const card = (lado: Lado, sit: Situacao | 'TODAS', label: string, valor: number, tone: string) => {
    const on = filtro.lado === lado && filtro.sit === sit;
    return (
      <button type="button" onClick={() => setFiltro(on ? { lado: 'TODOS', sit: 'TODAS' } : { lado, sit })} aria-pressed={on}
        className={`rounded-2xl border p-4 text-left transition ${on ? 'border-brand-primary ring-2 ring-brand-primary/30' : 'border-brand-border'} bg-brand-surface hover:bg-brand-surface-2`}>
        <p className="text-[10px] font-black uppercase tracking-widest text-brand-muted">{label}</p>
        <p className={`mt-1 text-xl font-black ${tone}`}>{money(valor)}</p>
      </button>
    );
  };

  const saveCost = async () => {
    if (!form) return;
    setBusy(true);
    setMsg(null);
    const { error: e } = await supabase.rpc('finance_one_off_cost_save', { p_cost: { ...form, amount: Number(form.amount.replace(',', '.')) } });
    setBusy(false);
    if (e) { setMsg(`Não salvou: ${e.message}`); return; }
    setForm(null);
    setMsg('Custo lançado em contas a pagar.');
    void load();
  };

  const act = async (c: Conta, kind: 'pay' | 'cancel') => {
    const id = c.id.replace(/^avu-/, '');
    setBusy(true);
    const { error: e } = kind === 'pay'
      ? await supabase.rpc('finance_one_off_cost_pay', { p_id: id, p_paid_on: hoje })
      : await supabase.rpc('finance_one_off_cost_cancel', { p_id: id });
    setBusy(false);
    setMsg(e ? `Não foi possível: ${e.message}` : kind === 'pay' ? 'Pago: entrou no caixa e no DRE.' : 'Custo cancelado.');
    void load();
  };

  if (loading) return <div className="flex items-center gap-2 p-8 text-brand-muted"><Loader2 className="animate-spin" size={18} /> Carregando contas…</div>;
  if (error) return <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800"><p className="flex items-center gap-2 font-bold"><AlertCircle size={16} /> {error}</p></div>;

  return (
    <div className="space-y-6" data-tour="finance-accounts">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-brand-text">Contas a pagar e receber</h2>
          <p className="text-sm text-brand-muted">Mensalidades em aberto no Asaas, repasses sem baixa, custos fixos dos próximos meses e custos avulsos. Toque num cartão para filtrar.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="flex min-h-[44px] items-center gap-2 rounded-xl border border-brand-border px-3 font-bold"><RefreshCw size={16} /> Atualizar</button>
          <button type="button" disabled={!avulsosOk} title={avulsosOk ? '' : 'Entra com a publicação do banco'} onClick={() => setForm({ description: '', supplier: '', amount: '', account_code: contasDre.find(c => c.code === '6.1.03')?.code ?? contasDre[0]?.code ?? '', kind: 'VARIAVEL', due_date: hoje })}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-primary px-3 font-bold text-white disabled:opacity-40"><Plus size={16} /> Novo custo</button>
        </div>
      </div>
      {!avulsosOk && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">O cadastro de custo avulso (tráfego, imposto, contador…) entra com a publicação do banco. O resto desta tela já usa os dados reais.</p>}
      {antigos > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">⚠️ {antigos} fechamento(s) de professor com mais de 2 meses sem baixa no sistema. Se já foram pagos por fora, dê baixa em Dinheiro → Repasse a profs para sumirem daqui.</p>}
      {msg && <p className="rounded-xl bg-brand-surface-2 px-3 py-2 text-sm font-semibold text-brand-text">{msg}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {card('RECEBER', 'VENCIDA', 'A receber · vencido', tRec.vencido, 'text-red-600')}
        {card('RECEBER', 'HOJE', 'A receber · hoje', tRec.hoje, 'text-amber-600')}
        {card('RECEBER', 'A_VENCER', 'A receber · a vencer', tRec.aVencer, 'text-emerald-600')}
        {card('RECEBER', 'TODAS', `A receber · total (${tRec.qtd})`, tRec.total, 'text-brand-text')}
        {card('PAGAR', 'VENCIDA', 'A pagar · vencido', tPag.vencido, 'text-red-600')}
        {card('PAGAR', 'HOJE', 'A pagar · hoje', tPag.hoje, 'text-amber-600')}
        {card('PAGAR', 'A_VENCER', 'A pagar · a vencer', tPag.aVencer, 'text-brand-text')}
        {card('PAGAR', 'TODAS', `A pagar · total (${tPag.qtd})`, tPag.total, 'text-brand-text')}
      </div>

      <section className="overflow-x-auto rounded-2xl border border-brand-border">
        <p className="border-b border-brand-border bg-brand-surface-2 p-3 text-[11px] font-black uppercase tracking-wider text-brand-muted">Próximos 6 meses (o que já venceu entra no mês atual)</p>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-[11px] font-black uppercase text-brand-muted"><tr><th className="p-2">Mês</th><th className="p-2 text-right">A receber</th><th className="p-2 text-right">A pagar</th><th className="p-2 text-right">Saldo</th><th className="p-2 text-right">Acumulado</th></tr></thead>
          <tbody>
            {g.map(r => (
              <tr key={r.mes} className="border-t border-brand-border">
                <td className="p-2 font-bold">{monthLabel(r.mes)}</td>
                <td className="p-2 text-right tabular-nums text-emerald-700">{money(r.receber)}</td>
                <td className="p-2 text-right tabular-nums text-red-700">{money(r.pagar)}</td>
                <td className={`p-2 text-right font-bold tabular-nums ${r.saldo < 0 ? 'text-red-600' : ''}`}>{money(r.saldo)}</td>
                <td className={`p-2 text-right tabular-nums ${r.acumulado < 0 ? 'text-red-600' : ''}`}>{money(r.acumulado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="p-3 text-[11px] text-brand-muted">Mensalidades: só as cobranças já geradas no Asaas. Repasse do mês corrente aparece quando o fechamento é criado (dia 1). Custos fora do sistema não entram.</p>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-brand-border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-brand-surface-2 text-left text-[11px] font-black uppercase tracking-wider text-brand-muted">
            <tr><th className="p-3">Vencimento</th><th className="p-3">Tipo</th><th className="p-3">Descrição</th><th className="p-3">De / para</th><th className="p-3 text-right">Valor</th><th className="p-3">Situação</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {lista.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-brand-muted">Nada neste filtro.</td></tr>}
            {lista.slice(0, 300).map(c => (
              <tr key={c.id} className="border-t border-brand-border">
                <td className="p-3 tabular-nums">{fmtDate(c.vencimento)}</td>
                <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${c.lado === 'RECEBER' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{c.lado === 'RECEBER' ? 'Receber' : 'Pagar'}</span> <span className="text-xs text-brand-muted">{ORIGEM[c.origem]}</span></td>
                <td className="p-3">{c.descricao}</td>
                <td className="p-3">{c.quem}</td>
                <td className="p-3 text-right font-bold tabular-nums">{money(c.valor)}</td>
                <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${SIT_CLS[c.situacao]}`}>{SIT_LABEL[c.situacao]}{c.diasAtraso > 0 ? ` · ${c.diasAtraso}d` : ''}</span></td>
                <td className="p-3 text-right">
                  {c.origem === 'CUSTO_AVULSO' && (
                    <span className="flex justify-end gap-1">
                      <button type="button" disabled={busy} onClick={() => void act(c, 'pay')} className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-600 px-2 text-xs font-bold text-white"><CheckCircle2 size={14} /> Pago</button>
                      <button type="button" disabled={busy} onClick={() => void act(c, 'cancel')} aria-label="Cancelar custo" className="min-h-[36px] rounded-lg border border-brand-border px-2 text-xs font-bold"><X size={14} /></button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {form && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-label="Novo custo">
          <div className="w-full max-w-md rounded-t-3xl bg-brand-surface p-5 shadow-2xl sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-black">Novo custo</h3><button type="button" onClick={() => setForm(null)} aria-label="Fechar" className="rounded-lg p-2"><X size={18} /></button></div>
            <div className="space-y-3 text-sm">
              <label className="block font-bold">Descrição<input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Ex.: Tráfego Meta de dezembro" className="mt-1 w-full rounded-lg border border-brand-border px-3 py-2" /></label>
              <label className="block font-bold">Fornecedor<input value={form.supplier} onChange={e => setForm({ ...form, supplier: e.target.value })} className="mt-1 w-full rounded-lg border border-brand-border px-3 py-2" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block font-bold">Valor (R$)<input inputMode="decimal" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="mt-1 w-full rounded-lg border border-brand-border px-3 py-2" /></label>
                <label className="block font-bold">Vencimento<input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="mt-1 w-full rounded-lg border border-brand-border px-3 py-2" /></label>
              </div>
              <label className="block font-bold">Conta do DRE
                <select value={form.account_code} onChange={e => setForm({ ...form, account_code: e.target.value })} className="mt-1 w-full rounded-lg border border-brand-border px-3 py-2">
                  {contasDre.map(c => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                </select>
              </label>
              <div className="flex gap-2">{(['VARIAVEL', 'FIXO'] as const).map(k => <button key={k} type="button" onClick={() => setForm({ ...form, kind: k })} className={`flex-1 rounded-lg px-3 py-2 font-bold ${form.kind === k ? 'bg-brand-primary text-white' : 'bg-brand-surface-2'}`}>{k === 'VARIAVEL' ? 'Variável' : 'Fixo (só este mês)'}</button>)}</div>
              <p className="text-xs text-brand-muted">Custo que se repete todo mês vai em custos fixos (Lançamentos do Caixa). Aqui é o avulso: fica em aberto até você marcar "Pago", e aí entra no caixa e no DRE.</p>
              <button type="button" disabled={busy || !form.description.trim() || !(Number(form.amount.replace(',', '.')) > 0)} onClick={() => void saveCost()} className="w-full rounded-xl bg-brand-primary px-4 py-3 font-black text-white disabled:opacity-40">Lançar em contas a pagar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContasPanel;
