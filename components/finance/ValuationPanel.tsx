import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Save } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '../../lib/supabase';
import { localMonth } from '../../lib/dateUtils';
import { DEFAULT_ASSUMPTIONS, mergeAssumptions, unitMetrics, valuate, type Assumptions, type Scenario, type ScenarioAssumptions } from '../../lib/finance/valuation';
import { buildValuationInputs, monthLabel, type ValuationInputs } from '../../lib/finance/valuationInputs';
import { Kpi, money, pct } from './financeUi';
import { loadDre12 } from '../../lib/finance/dreChunks';
import { TRAFFIC_MONTHS, TRAFFIC_SOURCE, cacBySource, trafficOutsideSystem, type CacResult } from '../../lib/finance/traffic';

// Valor da empresa (pedido do Vinícius, 30/11/2026). Dado real vem do banco (DRE, CRM,
// mensalidades, alunos); premissa é estimativa de mercado e fica editável e marcada.

const SCENARIOS: { id: Scenario; label: string; cls: string }[] = [
  { id: 'pessimista', label: 'Pessimista', cls: 'text-red-600' },
  { id: 'base', label: 'Base', cls: 'text-brand-text' },
  { id: 'otimista', label: 'Otimista', cls: 'text-emerald-600' },
];

const PREMISSAS: { key: keyof ScenarioAssumptions; label: string; pct?: boolean; step: number }[] = [
  { key: 'multiploReceita', label: 'Múltiplo da receita anual (ARR)', step: 0.1 },
  { key: 'multiploLucro', label: 'Múltiplo do lucro anual', step: 0.5 },
  { key: 'taxaDesconto', label: 'Taxa de desconto ao ano', pct: true, step: 1 },
  { key: 'crescimentoPerpetuo', label: 'Crescimento depois do 5º ano', pct: true, step: 0.5 },
  { key: 'crescimentoLeadsAno', label: 'Crescimento dos leads ao ano', pct: true, step: 5 },
  { key: 'fatorConversao', label: 'Conversão × (1 = igual à real)', step: 0.05 },
  { key: 'fatorChurn', label: 'Churn × (1 = igual ao real)', step: 0.05 },
  { key: 'reajusteTicketAno', label: 'Reajuste da mensalidade ao ano', pct: true, step: 1 },
];

/** Custos que ainda não estão no sistema (levantados em 30/11/2026). */
const FORA_DO_SISTEMA = [
  'Impostos (DAS do MEI ou outro regime)', 'Pró-labore', 'Contador',
  'Servidor (VPS) e WhatsApp (Evolution)', 'Google Workspace (gravação das aulas)', 'Faturas de IA (OpenAI/Anthropic)',
  'Gamma, Resend, domínios', 'Taxa real do cartão no Asaas',
];

const STORAGE_KEY = 'wisewolf.valuation.assumptions.v1';

const Tag: React.FC<{ kind: 'real' | 'premissa' }> = ({ kind }) => (
  <span className={`ml-1 rounded-full px-1.5 py-0.5 align-middle text-[9px] font-black uppercase tracking-wider ${kind === 'real' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
    {kind === 'real' ? 'dado real' : 'premissa'}
  </span>
);

const ValuationPanel: React.FC = () => {
  const [inputs, setInputs] = useState<ValuationInputs | null>(null);
  const [cac, setCac] = useState<CacResult | null>(null);
  const [assumptions, setAssumptions] = useState<Assumptions>(DEFAULT_ASSUMPTIONS);
  const [savedInDb, setSavedInDb] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const month = localMonth();
      const [dre, leads, pays, studs, prem] = await Promise.all([
        loadDre12(month).then(data => ({ data, error: null as null | { message: string } })).catch((e: Error) => ({ data: null, error: { message: e.message } })),
        supabase.from('crm_leads').select('created_at,source,status,phone,email').range(0, 9999),
        supabase.from('student_payments').select('student_id,status,value,payment_date,paid_at').range(0, 19999),
        supabase.from('profiles').select('id,lifecycle_status,is_test_account,phone,email').eq('role', 'STUDENT').range(0, 9999),
        supabase.rpc('finance_valuation_assumptions_get'),
      ]);
      const firstError = dre.error || leads.error || pays.error || studs.error;
      if (firstError) throw new Error(firstError.message);
      const meses = ((dre.data as { meses?: { mes: string; receita_bruta: number; resultado: number; trafego_pago?: number }[] })?.meses) ?? [];
      const lancado = new Map(meses.map(m => [m.mes, Number(m.trafego_pago) || 0]));
      const built = buildValuationInputs(leads.data ?? [], pays.data ?? [], studs.data ?? [], meses, month);
      // Lucro real já sem o tráfego pago (aquisição + recrutamento) dos mesmos meses;
      // mês com tráfego lançado no financeiro já o tem no resultado.
      const janela = built.months.slice(-3);
      const trafegoMedio = janela.reduce((a, m) => { const t = trafficOutsideSystem(m.mes, lancado.get(m.mes) ?? 0); return a + (t ? t.aquisicao + t.recrutamento : 0); }, 0) / 3;
      setInputs({ ...built, data: { ...built.data, lucroMensal: Math.round((built.data.lucroMensal - trafegoMedio) * 100) / 100 } });
      setCac(cacBySource(leads.data ?? [], studs.data ?? [], pays.data ?? []));
      if (!prem.error) {
        setSavedInDb(true);
        setAssumptions(mergeAssumptions(prem.data));
      } else {
        setSavedInDb(false);
        try { setAssumptions(mergeAssumptions(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))); } catch { setAssumptions(DEFAULT_ASSUMPTIONS); }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar os dados.');
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    if (savedInDb) {
      const { error: e } = await supabase.rpc('finance_valuation_assumptions_save', { p_assumptions: assumptions });
      setNotice(e ? `Não salvou: ${e.message}` : 'Premissas salvas para toda a direção.');
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(assumptions));
      setNotice('Premissas salvas neste aparelho (o salvamento no banco entra com a publicação).');
    }
    setSaving(false);
  };

  const metrics = useMemo(() => (inputs ? unitMetrics(inputs.data, assumptions) : null), [inputs, assumptions]);
  const ltvSobreCacReal = metrics?.ltv && cac?.pago.cac ? Math.round((metrics.ltv / cac.pago.cac) * 100) / 100 : null;
  const results = useMemo(() => (inputs ? SCENARIOS.map(s => ({ ...s, v: valuate(inputs.data, assumptions, s.id) })) : []), [inputs, assumptions]);
  const chart = useMemo(() => [1, 2, 3, 4, 5].map(ano => ({
    ano: `Ano ${ano}`,
    ...Object.fromEntries(results.map(r => [r.label, r.v.projecao[ano - 1]?.receitaAno ?? 0])),
  })), [results]);

  const setScenario = (s: Scenario, key: keyof ScenarioAssumptions, raw: string, isPct?: boolean) => {
    const n = Number(raw.replace(',', '.'));
    if (!Number.isFinite(n)) return;
    setAssumptions(a => mergeAssumptions({ ...a, cenarios: { ...a.cenarios, [s]: { ...a.cenarios[s], [key]: isPct ? n / 100 : n } } }));
  };

  if (loading) return <div className="flex items-center gap-2 p-8 text-brand-muted"><Loader2 className="animate-spin" size={18} /> Calculando o valor da empresa…</div>;
  if (error || !inputs || !metrics) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <p className="flex items-center gap-2 font-bold"><AlertCircle size={16} /> {error ?? 'Sem dados.'}</p>
        <button type="button" onClick={() => void load()} className="mt-3 rounded-lg bg-white px-3 py-2 font-bold">Tentar de novo</button>
      </div>
    );
  }

  const d = inputs.data;
  const base = results.find(r => r.id === 'base')!.v;

  return (
    <div className="space-y-6" data-tour="finance-valuation">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-brand-text">Valor da empresa</h2>
          <p className="text-sm text-brand-muted">Dado real = medido no sistema ({inputs.janela}). Premissa = estimativa de mercado, editável. Não é laudo de avaliação.</p>
        </div>
        <button type="button" onClick={() => void load()} className="flex min-h-[44px] items-center gap-2 rounded-xl border border-brand-border px-3 font-bold"><RefreshCw size={16} /> Atualizar</button>
      </div>

      <div className="rounded-3xl border border-brand-border bg-gradient-to-br from-brand-surface to-brand-surface-2 p-5 sm:p-6">
        <p className="text-[10px] font-black uppercase tracking-widest text-brand-muted">Valor de referência · cenário base <Tag kind="premissa" /></p>
        <p className="mt-2 text-4xl font-black tracking-tight text-brand-text">{money(base.referencia)}</p>
        <p className="mt-1 text-xs text-brand-muted">Média de 3 métodos: múltiplo de receita {money(base.porReceita)} · múltiplo de lucro {money(base.porLucro)} · fluxo de caixa descontado {money(base.porFluxoDescontado)}</p>
      </div>

      <section>
        <h3 className="mb-2 font-black text-brand-text">Dados da escola <Tag kind="real" /></h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Receita recorrente (MRR)" value={money(metrics.mrr)} hint={`ARR ${money(metrics.arr)}`} />
          <Kpi label="Lucro por mês" value={money(metrics.lucroMensalAjustado)} hint={assumptions.custosForaDoSistemaMensal > 0 ? `já sem ${money(assumptions.custosForaDoSistemaMensal)} de custos fora do sistema` : 'antes dos custos fora do sistema'} tone={metrics.lucroMensalAjustado < 0 ? 'bad' : 'good'} />
          <Kpi label="Margem" value={pct(metrics.margemReal === null ? null : metrics.margemReal * 100)} />
          <Kpi label="Alunos ativos" value={String(d.alunosAtivos)} hint={`receita por aluno ${money(d.ticketMensal)}/mês`} />
          <Kpi label="Leads por dia" value={d.leadsPorDia.toLocaleString('pt-BR')} hint={`${Math.round(d.leadsPorDia * 30)} por mês`} />
          <Kpi label="Conversão lead → aluno" value={pct(d.conversao * 100)} hint={`≈ ${metrics.novosPorMes.toLocaleString('pt-BR')} alunos novos/mês`} />
          <Kpi label="Churn (saída/mês)" value={pct(d.churnMensal * 100)} hint={metrics.vidaMediaMeses ? `vida média ${metrics.vidaMediaMeses.toLocaleString('pt-BR')} meses` : 'sem saída medida'} />
          <Kpi label="LTV (valor do aluno)" value={metrics.ltv === null ? '—' : money(metrics.ltv)} hint="receita × margem × vida média" />
          <Kpi label="CAC do tráfego pago" value={cac?.pago.cac === null || !cac ? '—' : money(cac.pago.cac)} hint={cac ? `${money(cac.pago.investimento)} ÷ ${cac.pago.alunos} alunos de ${cac.pago.leads} leads pagos · LTV/CAC ${ltvSobreCacReal ?? '—'}` : ''} />
          <Kpi label="CAC geral (pago + orgânico)" value={cac?.geral.cac === null || !cac ? '—' : money(cac.geral.cac)} hint={cac ? `${cac.organico.alunos} de ${cac.geral.alunos} alunos vieram de orgânico/indicação` : ''} />
        </div>
        {inputs.avisos.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            {inputs.avisos.map(a => <li key={a}>⚠️ {a}</li>)}
          </ul>
        )}
      </section>

      <section className="overflow-x-auto rounded-2xl border border-brand-border">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-brand-surface-2 text-left text-[11px] font-black uppercase tracking-wider text-brand-muted">
            <tr><th className="p-3">Método <Tag kind="premissa" /></th>{SCENARIOS.map(s => <th key={s.id} className={`p-3 text-right ${s.cls}`}>{s.label}</th>)}</tr>
          </thead>
          <tbody>
            {([['Múltiplo da receita (ARR)', 'porReceita'], ['Múltiplo do lucro', 'porLucro'], ['Fluxo de caixa descontado (5 anos)', 'porFluxoDescontado'], ['Valor de referência (média)', 'referencia']] as const).map(([label, k]) => (
              <tr key={k} className={`border-t border-brand-border ${k === 'referencia' ? 'font-black' : ''}`}>
                <td className="p-3">{label}</td>
                {results.map(r => <td key={r.id} className="p-3 text-right tabular-nums">{money(r.v[k])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h3 className="mb-2 font-black text-brand-text">Projeção: 1, 3 e 5 anos <Tag kind="premissa" /></h3>
        <p className="mb-3 text-xs text-brand-muted">Ritmo atual: leads/dia × conversão entram, o churn tira; leads crescem e a mensalidade reajusta pelas premissas de cada cenário.</p>
        <div className="overflow-x-auto rounded-2xl border border-brand-border">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-brand-surface-2 text-left text-[11px] font-black uppercase tracking-wider text-brand-muted">
              <tr><th className="p-3">Cenário</th>{[1, 3, 5].map(a => <th key={a} className="p-3 text-right">Ano {a}: alunos · receita · lucro</th>)}</tr>
            </thead>
            <tbody>
              {results.map(r => (
                <tr key={r.id} className="border-t border-brand-border">
                  <td className={`p-3 font-bold ${r.cls}`}>{r.label}</td>
                  {[1, 3, 5].map(a => { const p = r.v.projecao[a - 1]; return <td key={a} className="p-3 text-right tabular-nums">{p.alunosFim} · {money(p.receitaAno)} · {money(p.lucroAno)}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 h-64 rounded-2xl border border-brand-border p-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="ano" fontSize={12} />
              <YAxis fontSize={11} tickFormatter={v => `${Math.round(Number(v) / 1000)}k`} />
              <Tooltip formatter={(v: number) => money(v)} />
              <Legend />
              <Line type="monotone" dataKey="Pessimista" stroke="#dc2626" strokeWidth={2} />
              <Line type="monotone" dataKey="Base" stroke="#002366" strokeWidth={3} />
              <Line type="monotone" dataKey="Otimista" stroke="#059669" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-black text-brand-text">Premissas <Tag kind="premissa" /></h3>
          <button type="button" onClick={() => void save()} disabled={saving} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-accent px-4 font-bold text-white disabled:opacity-50"><Save size={16} /> Salvar premissas</button>
        </div>
        {notice && <p className="mb-3 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-brand-text">{notice}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-bold text-brand-muted">Custos fora do sistema (R$/mês)
            <input type="number" min={0} step={50} value={assumptions.custosForaDoSistemaMensal} onChange={e => setAssumptions(a => mergeAssumptions({ ...a, custosForaDoSistemaMensal: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-brand-border bg-white px-2 py-2 text-sm font-bold text-brand-text" />
          </label>
          <label className="text-xs font-bold text-brand-muted">Investimento futuro em tráfego (R$/mês, projeção do CAC)
            <input type="number" min={0} step={50} placeholder="falta o valor" value={assumptions.investimentoTrafegoMensal ?? ''} onChange={e => setAssumptions(a => mergeAssumptions({ ...a, investimentoTrafegoMensal: e.target.value === '' ? null : Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-brand-border bg-white px-2 py-2 text-sm font-bold text-brand-text" />
          </label>
          <label className="text-xs font-bold text-brand-muted">Margem nos anos projetados (%; vazio = a real)
            <input type="number" step={1} placeholder={pct(metrics.margemReal === null ? null : metrics.margemReal * 100)} value={assumptions.margemLucro === null ? '' : Math.round(assumptions.margemLucro * 1000) / 10} onChange={e => setAssumptions(a => mergeAssumptions({ ...a, margemLucro: e.target.value === '' ? null : Number(e.target.value) / 100 }))} className="mt-1 w-full rounded-lg border border-brand-border bg-white px-2 py-2 text-sm font-bold text-brand-text" />
          </label>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-[11px] font-black uppercase tracking-wider text-brand-muted">
              <tr><th className="p-2">Premissa</th>{SCENARIOS.map(s => <th key={s.id} className={`p-2 ${s.cls}`}>{s.label}</th>)}</tr>
            </thead>
            <tbody>
              {PREMISSAS.map(p => (
                <tr key={p.key} className="border-t border-amber-200">
                  <td className="p-2 text-xs font-bold text-brand-text">{p.label}{p.pct ? ' (%)' : ''}</td>
                  {SCENARIOS.map(s => {
                    const v = assumptions.cenarios[s.id][p.key];
                    return (
                      <td key={s.id} className="p-2">
                        <input type="number" step={p.step} aria-label={`${p.label} — ${s.label}`} value={p.pct ? Math.round(v * 1000) / 10 : v} onChange={e => setScenario(s.id, p.key, e.target.value, p.pct)} className="w-24 rounded-lg border border-brand-border bg-white px-2 py-1.5 text-sm font-bold text-brand-text" />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => setAssumptions(DEFAULT_ASSUMPTIONS)} className="mt-3 text-xs font-bold text-brand-muted underline">Voltar às premissas iniciais</button>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-brand-border" data-tour="finance-traffic">
        <p className="border-b border-brand-border bg-brand-surface-2 p-3 text-[11px] font-black uppercase tracking-wider text-brand-muted">Tráfego pago mês a mês <Tag kind="real" /> · {TRAFFIC_SOURCE}</p>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-[11px] font-black uppercase text-brand-muted"><tr><th className="p-2">Mês</th><th className="p-2 text-right">Aquisição de alunos</th><th className="p-2 text-right">Leads (Meta)</th><th className="p-2 text-right">Custo por lead</th><th className="p-2 text-right">Recrutamento (RH)</th></tr></thead>
          <tbody>
            {TRAFFIC_MONTHS.map(t => (
              <tr key={t.mes} className="border-t border-brand-border">
                <td className="p-2 font-bold">{monthLabel(t.mes)}{t.mes === '2026-11' ? ' (até 28)' : ''}</td>
                <td className="p-2 text-right tabular-nums">{money(t.aquisicao)}</td>
                <td className="p-2 text-right tabular-nums">{t.leadsAquisicao ?? '—'}</td>
                <td className="p-2 text-right tabular-nums">{t.leadsAquisicao ? money(t.aquisicao / t.leadsAquisicao) : '—'}</td>
                <td className="p-2 text-right tabular-nums">{money(t.recrutamento)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {cac && <p className="p-3 text-xs text-brand-muted">Desde jun: {cac.pago.leads} leads das páginas do tráfego (LP Oportunidade e LP Home) viraram {cac.pago.alunos} alunos; {cac.organico.leads} leads orgânicos/indicação viraram {cac.organico.alunos}. Cruzamento por telefone ou e-mail com o 1º pagamento. Quais páginas contam como "pago" é <b>premissa</b>. Recrutamento é custo de RH, não entra no CAC. O lucro acima já desconta o tráfego dos mesmos meses.</p>}
      </section>

      <section className="rounded-2xl border border-red-200 bg-red-50/60 p-4">
        <h3 className="font-black text-brand-text">Custos que ainda não estão no sistema</h3>
        <p className="mb-2 text-xs text-brand-muted">O lucro acima não desconta estes itens. Lance-os em "Contas a pagar e receber" (custo avulso) ou em custos fixos, ou some-os em "Custos fora do sistema" acima.</p>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">{FORA_DO_SISTEMA.map(c => <li key={c} className="flex items-center gap-2"><span className="rounded bg-white px-1.5 text-[10px] font-black uppercase text-red-700">falta o valor</span>{c}</li>)}</ul>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-x-auto rounded-2xl border border-brand-border">
          <p className="border-b border-brand-border bg-brand-surface-2 p-3 text-[11px] font-black uppercase tracking-wider text-brand-muted">Mês a mês <Tag kind="real" /></p>
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-[11px] font-black uppercase text-brand-muted"><tr><th className="p-2">Mês</th><th className="p-2 text-right">Leads/dia</th><th className="p-2 text-right">Novos</th><th className="p-2 text-right">Pagantes</th><th className="p-2 text-right">Receita</th><th className="p-2 text-right">Resultado</th></tr></thead>
            <tbody>
              {inputs.months.filter(m => m.receita > 0 || m.leads > 0 || m.pagantes > 0).map(m => (
                <tr key={m.mes} className="border-t border-brand-border">
                  <td className="p-2 font-bold">{monthLabel(m.mes)}</td>
                  <td className="p-2 text-right tabular-nums">{m.leadsPorDia.toLocaleString('pt-BR')}</td>
                  <td className="p-2 text-right tabular-nums">{m.novosPagantes}</td>
                  <td className="p-2 text-right tabular-nums">{m.pagantes}</td>
                  <td className="p-2 text-right tabular-nums">{money(m.receita)}</td>
                  <td className={`p-2 text-right tabular-nums ${m.resultado < 0 ? 'text-red-600' : ''}`}>{money(m.resultado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-brand-border">
          <p className="border-b border-brand-border bg-brand-surface-2 p-3 text-[11px] font-black uppercase tracking-wider text-brand-muted">Origem dos leads (desde o início) <Tag kind="real" /></p>
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] font-black uppercase text-brand-muted"><tr><th className="p-2">Origem</th><th className="p-2 text-right">Leads</th><th className="p-2 text-right">Viraram aluno no CRM</th></tr></thead>
            <tbody>
              {inputs.sources.slice(0, 12).map(s => (
                <tr key={s.origem} className="border-t border-brand-border"><td className="p-2">{s.origem}</td><td className="p-2 text-right tabular-nums">{s.leads}</td><td className="p-2 text-right tabular-nums">{s.ganhos}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default ValuationPanel;
