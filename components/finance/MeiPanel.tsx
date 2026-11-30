import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink, FileDown, Loader2, RefreshCw, Upload } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { localYMD } from '../../lib/dateUtils';
import { monthLabel } from '../../lib/finance/valuationInputs';
import {
  FAIXAS, FONTES, LIMITE_MEI, MEI, competencias, dasValorEstimado, parseExtrato, projetarLimite, relatorioMensal, saidasDoExtrato, situacaoDas, vencimentoDas,
  type DasStatus, type LinhaExtrato,
} from '../../lib/finance/mei';
import { money } from './financeUi';

// Contabilidade do MEI (pedido do Vinícius, 30/11/2026), só direção. Nada aqui emite ou paga DAS:
// o PGMEI é aberto em outra aba. DAS marcado como pago entra no DRE como imposto (4.1.01).
// Migration 20261130160000 (mei_das, mei_das_set, finance_bank_import).

interface DasItem { id: string; competence_month: string; amount: number; due_date: string; status: DasStatus; paid_on: string | null; paid_on_estimated: boolean; no_dre: boolean; source: string | null; notes: string | null }
interface Radar { ano: number; por_mes: { mes: string; valor: number }[]; receita_acumulada: number; receita_asaas: number; receita_manual: number; das_mensal: number }
type Sugestao = LinhaExtrato & { conta: string; incluir: boolean };

const SIT: Record<DasStatus, { label: string; cls: string }> = {
  PAGO: { label: 'Pago', cls: 'bg-emerald-100 text-emerald-700' },
  A_VENCER: { label: 'A vencer', cls: 'bg-brand-surface-2 text-brand-muted' },
  EM_ABERTO: { label: 'Em aberto', cls: 'bg-red-100 text-red-700' },
  A_CONFIRMAR: { label: 'A confirmar', cls: 'bg-amber-100 text-amber-800' },
};
const CONTAS: Record<string, string> = { '4.1.01': 'Impostos', '6.1.03': 'Marketing', '6.2.01': 'Software', '6.2.02': 'Infraestrutura', '6.3.01': 'Administrativo' };
// Sem a migration no banco (staging): a mesma carga inicial da migration, só para ver a tela.
function previaDas(): DasItem[] {
  return competencias('2026-12').map(c => {
    const st: DasStatus = c <= '2025-12' ? 'A_CONFIRMAR' : c <= '2026-10' ? 'PAGO' : 'A_VENCER';
    const due = vencimentoDas(c);
    return { id: c, competence_month: c, amount: dasValorEstimado(Number(c.slice(0, 4))) ?? 0, due_date: due, status: st,
      paid_on: st === 'PAGO' ? due : null, paid_on_estimated: st === 'PAGO', no_dre: false, source: 'prévia', notes: null };
  });
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesPorExtenso = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}`;
const fmtDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
const DASN_PRAZO = '2027-05-31';
const DEZ_INFORMADO = 9643;

const Card: React.FC<{ title: string; children: React.ReactNode; right?: React.ReactNode }> = ({ title, children, right }) => (
  <section className="bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5">
    <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
      <h3 className="text-sm font-bold text-brand-text">{title}</h3>
      {right}
    </div>
    {children}
  </section>
);

async function baixarRelatorioPdf(comp: string, receita: number, comNota: number) {
  const r = relatorioMensal(comp, receita, comNota);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13);
  pdf.text('RELATÓRIO MENSAL DAS RECEITAS BRUTAS', 105, 20, { align: 'center' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  let y = 32;
  const linha = (k: string, v: string, bold = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.rect(18, y - 5, 174, 8);
    pdf.text(k, 20, y); pdf.text(v, 190, y, { align: 'right' }); y += 8;
  };
  linha('CNPJ', MEI.cnpj);
  linha('Empreendedor individual', MEI.nome);
  linha('Período de apuração', mesPorExtenso(comp));
  y += 4;
  pdf.setFont('helvetica', 'bold'); pdf.text('RECEITA BRUTA MENSAL – REVENDA DE MERCADORIAS (COMÉRCIO)', 20, y); y += 7;
  linha('I – Revenda de mercadorias com dispensa de emissão de documento fiscal', brl(0));
  linha('II – Revenda de mercadorias com documento fiscal emitido', brl(0));
  linha('III – Total das receitas com revenda de mercadorias (I + II)', brl(0), true);
  y += 4;
  pdf.setFont('helvetica', 'bold'); pdf.text('RECEITA BRUTA MENSAL – VENDA DE PRODUTOS INDUSTRIALIZADOS (INDÚSTRIA)', 20, y); y += 7;
  linha('IV – Venda de produtos industrializados com dispensa de documento fiscal', brl(0));
  linha('V – Venda de produtos industrializados com documento fiscal emitido', brl(0));
  linha('VI – Total das receitas com venda de produtos industrializados (IV + V)', brl(0), true);
  y += 4;
  pdf.setFont('helvetica', 'bold'); pdf.text('RECEITA BRUTA MENSAL – PRESTAÇÃO DE SERVIÇOS', 20, y); y += 7;
  linha('VII – Receita com prestação de serviços com dispensa de documento fiscal', brl(r.servicosSemNota));
  linha('VIII – Receita com prestação de serviços com documento fiscal emitido', brl(r.servicosComNota));
  linha('IX – Total das receitas com prestação de serviços (VII + VIII)', brl(r.totalServicos), true);
  y += 4;
  linha('X – Total geral das receitas brutas no mês (III + VI + IX)', brl(r.totalGeral), true);
  y += 10;
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${MEI.municipio.split('/')[0]}, ____/____/________`, 20, y); y += 18;
  pdf.line(20, y, 110, y); y += 5; pdf.text('Assinatura do empresário', 20, y); y += 10;
  pdf.setFontSize(8); pdf.setTextColor(90);
  const nota = pdf.splitTextToSize(
    'Anexar a este relatório os documentos fiscais de compras de mercadorias e de prestação de serviços do mês e as notas emitidas. ' +
    `Receita do sistema (Asaas + lançamentos manuais da direção), regime de caixa. Modelo do ${FONTES.portal.split(' —')[0]}. Conferir com contador.`, 174) as string[];
  pdf.text(nota, 18, y);
  pdf.save(`Relatorio_Mensal_Receitas_Brutas_${comp}.pdf`);
}

const MeiPanel: React.FC<{ tenantId?: string }> = ({ tenantId }) => {
  const hoje = localYMD(new Date());
  const [das, setDas] = useState<DasItem[]>([]);
  const [radar, setRadar] = useState<Radar | null>(null);
  const [dbOk, setDbOk] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<null | { comp: string; paid_on: string }>(null);
  const [aReceber, setAReceber] = useState(String(DEZ_INFORMADO));
  const [comNota, setComNota] = useState<Record<string, string>>({});
  const [extrato, setExtrato] = useState<Sugestao[] | null>(null);
  const [ano, setAno] = useState<'2026' | 'antes'>('2026');

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [d, r] = await Promise.all([supabase.rpc('mei_das_list'), supabase.rpc('get_mei_radar', { p_tenant: tenantId ?? null })]);
      if (d.error) { setDbOk(false); setDas(previaDas()); } else { setDbOk(true); setDas((d.data as DasItem[]) ?? []); }
      if (r.error || (r.data as { error?: string })?.error) throw new Error(r.error?.message || 'Radar do MEI indisponível');
      setRadar(r.data as Radar);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [tenantId]);
  useEffect(() => { void load(); }, [load]);

  const dasVisiveis = useMemo(() => das.filter(x => (ano === '2026' ? x.competence_month >= '2026-01' : x.competence_month < '2026-01')), [das, ano]);
  const pagos2026 = useMemo(() => das.filter(x => x.competence_month.startsWith('2026') && x.status === 'PAGO').reduce((s, x) => s + Number(x.amount), 0), [das]);
  const aConfirmar = das.filter(x => x.status === 'A_CONFIRMAR').length;
  const proximo = das.find(x => situacaoDas(x, hoje) !== 'PAGO' && x.status !== 'A_CONFIRMAR');

  const proj = useMemo(() => (radar ? projetarLimite(Number(radar.receita_acumulada), Number(aReceber.replace(',', '.')) || 0) : null), [radar, aReceber]);
  const diasDasn = Math.round((Date.parse(DASN_PRAZO) - Date.parse(hoje)) / 86400000);

  const marcarPago = async () => {
    if (!edit) return;
    setBusy(true); setMsg(null);
    const { error: e } = await supabase.rpc('mei_das_set', { p_competence: edit.comp, p_status: 'PAGO', p_paid_on: edit.paid_on });
    setBusy(false);
    if (e) { setMsg(e.message); return; }
    setEdit(null); setMsg(`DAS de ${monthLabel(edit.comp)} marcado como pago e lançado no DRE (impostos).`);
    void load();
  };

  const lerExtrato = async (file: File) => {
    setMsg(null);
    const text = await file.text();
    const linhas = saidasDoExtrato(parseExtrato(file.name, text));
    if (!linhas.length) { setMsg('Não achei saídas nesse arquivo. Use o OFX ou o CSV exportado pelo app do Nubank PJ.'); setExtrato(null); return; }
    setExtrato(linhas.map(l => ({ ...l, incluir: true })));
  };

  const importar = async () => {
    if (!extrato) return;
    const sel = extrato.filter(l => l.incluir);
    if (!sel.length) return;
    setBusy(true); setMsg(null);
    const { data, error: e } = await supabase.rpc('finance_bank_import', {
      p_lines: sel.map(l => ({ ref: l.ref, date: l.data, description: l.descricao, amount: l.valor, account_code: l.conta })),
    });
    setBusy(false);
    if (e) { setMsg(e.message); return; }
    const r = data as { importados: number; repetidos: number };
    setMsg(`${r.importados} saída(s) lançada(s) como custo avulso pago${r.repetidos ? `; ${r.repetidos} já tinham sido importadas e ficaram de fora` : ''}.`);
    setExtrato(null);
  };

  if (loading) return <div className="flex items-center gap-2 text-brand-muted p-6"><Loader2 className="animate-spin" size={18} /> Carregando a contabilidade do MEI…</div>;

  return (
    <div className="space-y-4" data-tour="mei-contabilidade">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-black text-brand-text">Contabilidade do MEI</h2>
          <p className="text-xs text-brand-muted">{MEI.nome} · CNPJ {MEI.cnpj} · CNAE {MEI.cnae} · {MEI.municipio} · MEI desde {fmtDate(MEI.aberturaMei)}</p>
        </div>
        <button onClick={() => void load()} className="min-h-[44px] px-3 rounded-xl border border-brand-border text-xs font-bold text-brand-text flex items-center gap-2"><RefreshCw size={14} /> Atualizar</button>
      </div>

      {error && <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3"><AlertCircle size={16} /> {error}</div>}
      {msg && <div className="flex items-center gap-2 text-sm text-brand-text bg-brand-surface-2 border border-brand-border rounded-xl p-3"><CheckCircle2 size={16} /> {msg}</div>}
      {!dbOk && <div className="flex items-center gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3"><AlertTriangle size={16} /> Prévia: o banco ainda não tem a tabela do DAS (migration 20261130160000). A lista abaixo é a carga que ela vai gravar; marcar pago e importar extrato ficam desligados até a publicação.</div>}

      {/* 1. DAS mês a mês */}
      <div data-tour="mei-das">
      <Card title="1. DAS mês a mês" right={
        <a href={MEI.pgmeiUrl} target="_blank" rel="noreferrer" className="min-h-[44px] px-3 rounded-xl bg-brand-accent text-white text-xs font-bold flex items-center gap-2">Abrir o PGMEI <ExternalLink size={13} /></a>
      }>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3 text-xs">
          <div><p className="text-[10px] font-bold uppercase text-brand-muted">Pago em 2026 (no DRE)</p><p className="text-sm font-black text-brand-text">{money(pagos2026)}</p></div>
          <div><p className="text-[10px] font-bold uppercase text-brand-muted">Próximo vencimento</p><p className="text-sm font-black text-brand-text">{proximo ? `${fmtDate(proximo.due_date)} · ${money(Number(proximo.amount))}` : '—'}</p></div>
          <div><p className="text-[10px] font-bold uppercase text-brand-muted">DAS do mês</p><p className="text-sm font-black text-brand-text">{money(Number(radar?.das_mensal ?? 86.05))}</p></div>
          <div><p className="text-[10px] font-bold uppercase text-brand-muted">A confirmar (2024–2025)</p><p className={`text-sm font-black ${aConfirmar ? 'text-amber-700' : 'text-brand-text'}`}>{aConfirmar}</p></div>
        </div>
        <div className="flex gap-2 mb-2">
          {(['2026', 'antes'] as const).map(a => (
            <button key={a} onClick={() => setAno(a)} className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border ${ano === a ? 'bg-brand-accent/10 text-brand-accent border-brand-accent' : 'border-brand-border text-brand-text'}`}>{a === '2026' ? '2026' : '2024–2025'}</button>
          ))}
        </div>
        {ano === 'antes' && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2 mb-2">O PGMEI não mostrou a situação de jul/2024 a dez/2025. Os valores são pela regra (5% do salário mínimo + R$ 5 de ISS). Confira no extrato do PGMEI (gov.br) e marque o que foi pago com a data.</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-brand-muted border-b border-brand-border">
              <th className="py-2 pr-2">Competência</th><th className="pr-2 text-right">Valor</th><th className="pr-2">Vencimento</th><th className="pr-2">Situação</th><th className="pr-2">Pago em</th><th />
            </tr></thead>
            <tbody>
              {dasVisiveis.map(x => {
                const s = situacaoDas(x, hoje);
                return (
                  <tr key={x.id} className="border-b border-brand-border/60">
                    <td className="py-2 pr-2 font-medium text-brand-text">{monthLabel(x.competence_month)}</td>
                    <td className="pr-2 text-right">{money(Number(x.amount))}</td>
                    <td className="pr-2">{fmtDate(x.due_date)}</td>
                    <td className="pr-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${SIT[s].cls}`}>{SIT[s].label}</span></td>
                    <td className="pr-2">{fmtDate(x.paid_on)}{x.paid_on_estimated ? <span className="text-brand-muted" title="Data estimada = vencimento"> (est.)</span> : null}</td>
                    <td className="text-right">
                      {s !== 'PAGO' && (edit?.comp === x.competence_month ? (
                        <span className="inline-flex items-center gap-1">
                          <input type="date" value={edit.paid_on} onChange={e => setEdit({ ...edit, paid_on: e.target.value })} className="border border-brand-border rounded-lg px-2 py-1 bg-brand-surface text-brand-text" />
                          <button disabled={busy || !edit.paid_on} onClick={() => void marcarPago()} className="min-h-[36px] px-2 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-50">Salvar</button>
                          <button onClick={() => setEdit(null)} className="min-h-[36px] px-2 rounded-lg border border-brand-border">Cancelar</button>
                        </span>
                      ) : (
                        <button disabled={!dbOk} onClick={() => setEdit({ comp: x.competence_month, paid_on: '' })} className="min-h-[36px] px-2 rounded-lg border border-brand-border font-bold text-brand-text disabled:opacity-50">Marcar pago</button>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-brand-muted mt-2">"Marcar pago" só registra o que já foi pago no PGMEI; a tela não gera nem paga DAS. Pago de jan–out/2026 conferido no PGMEI em 30/11/2026 (data do pagamento estimada = vencimento).</p>
      </Card>
      </div>

      {/* 2. Relatório mensal */}
      <div data-tour="mei-relatorio">
      <Card title={`2. Relatório Mensal das Receitas Brutas (${radar?.ano ?? 2026})`}>
        <p className="text-xs text-brand-muted mb-2">Modelo oficial do Portal do Empreendedor, um por mês. A receita vem do sistema (Asaas + lançamentos manuais da direção). Informe quanto teve nota fiscal emitida; o resto vai em "com dispensa".</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-brand-muted border-b border-brand-border"><th className="py-2 pr-2">Mês</th><th className="pr-2 text-right">Receita de serviços</th><th className="pr-2">Com nota (R$)</th><th /></tr></thead>
            <tbody>
              {(radar?.por_mes ?? []).map(m => (
                <tr key={m.mes} className="border-b border-brand-border/60">
                  <td className="py-2 pr-2 font-medium text-brand-text">{monthLabel(m.mes)}{m.mes === hoje.slice(0, 7) ? <span className="text-brand-muted"> (em andamento)</span> : null}</td>
                  <td className="pr-2 text-right">{money(Number(m.valor))}</td>
                  <td className="pr-2"><input inputMode="decimal" value={comNota[m.mes] ?? ''} placeholder="0,00" onChange={e => setComNota({ ...comNota, [m.mes]: e.target.value })} className="w-24 border border-brand-border rounded-lg px-2 py-1 bg-brand-surface text-brand-text" /></td>
                  <td className="text-right"><button onClick={() => void baixarRelatorioPdf(m.mes, Number(m.valor), Number((comNota[m.mes] || '0').replace(/\./g, '').replace(',', '.')) || 0)} className="min-h-[36px] px-2 rounded-lg border border-brand-border font-bold text-brand-text inline-flex items-center gap-1"><FileDown size={13} /> PDF</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      </div>

      {/* 3. DASN-SIMEI */}
      <div data-tour="mei-dasn">
      <Card title="3. Declaração anual (DASN-SIMEI 2026) — rascunho" right={
        <span className={`text-[10px] font-black uppercase px-3 py-1 rounded-full border ${diasDasn <= 30 ? 'bg-red-500/10 text-red-600 border-red-500/30' : 'bg-brand-surface-2 text-brand-muted border-brand-border'}`}>Prazo {fmtDate(DASN_PRAZO)} · faltam {diasDasn} dias</span>
      }>
        {radar && proj && (
          <div className="grid sm:grid-cols-2 gap-2 text-xs">
            <div className="flex justify-between"><span className="text-brand-muted">Receita bruta de serviços até hoje</span><b>{money(Number(radar.receita_acumulada))}</b></div>
            <div className="flex justify-between"><span className="text-brand-muted">+ previsão de dezembro</span><b>{money(proj.aReceber)}</b></div>
            <div className="flex justify-between"><span className="text-brand-muted">Receita bruta total do ano (estimada)</span><b>{money(proj.projetado)}</b></div>
            <div className="flex justify-between"><span className="text-brand-muted">Comércio e indústria</span><b>{money(0)}</b></div>
            <div className="flex justify-between"><span className="text-brand-muted">Teve empregado no ano?</span><b>Não (conferir)</b></div>
            <div className="flex justify-between"><span className="text-brand-muted">Faixa</span><b>{proj.faixa.titulo}</b></div>
          </div>
        )}
        <p className="text-[10px] text-brand-muted mt-2">A declaração é entregue pela direção no site da Receita, a partir de janeiro, com o valor fechado de dezembro. <a className="underline" href={MEI.dasnUrl} target="_blank" rel="noreferrer">Abrir a DASN-SIMEI</a>. Conferir com contador.</p>
      </Card>
      </div>

      {/* 4. Limite */}
      <div data-tour="mei-limite">
      <Card title={`4. Limite do MEI (R$ ${LIMITE_MEI.toLocaleString('pt-BR')}/ano)`}>
        {proj && (
          <>
            <div className="flex flex-wrap items-end gap-3 mb-3 text-xs">
              <div><p className="text-[10px] font-bold uppercase text-brand-muted">Recebido no ano</p><p className="text-sm font-black">{money(proj.acumulado)}</p></div>
              <label className="flex flex-col"><span className="text-[10px] font-bold uppercase text-brand-muted">A receber até 31/12</span>
                <input inputMode="decimal" value={aReceber} onChange={e => setAReceber(e.target.value)} className="w-28 border border-brand-border rounded-lg px-2 py-1 bg-brand-surface text-brand-text" /></label>
              <div><p className="text-[10px] font-bold uppercase text-brand-muted">Projeção em 31/12</p><p className={`text-sm font-black ${proj.faixa.id === 'DENTRO' ? 'text-emerald-700' : proj.faixa.id === 'ATE_20' ? 'text-amber-700' : 'text-red-600'}`}>{money(proj.projetado)} ({proj.pctLimite}%)</p></div>
              <div><p className="text-[10px] font-bold uppercase text-brand-muted">{proj.folgaAteLimite >= 0 ? 'Folga até o limite' : 'Acima do limite'}</p><p className="text-sm font-black">{money(Math.abs(proj.folgaAteLimite))}</p></div>
              <div><p className="text-[10px] font-bold uppercase text-brand-muted">Folga até +20%</p><p className="text-sm font-black">{money(proj.folgaAte20)}</p></div>
            </div>
            <div className="space-y-2">
              {FAIXAS.map(f => (
                <div key={f.id} className={`rounded-xl border p-3 text-xs ${f.id === proj.faixa.id ? (f.id === 'DENTRO' ? 'border-emerald-400 bg-emerald-50' : f.id === 'ATE_20' ? 'border-amber-400 bg-amber-50' : 'border-red-400 bg-red-50') : 'border-brand-border'}`}>
                  <p className="font-bold text-brand-text">{f.id === proj.faixa.id ? '▶ ' : ''}{f.titulo}</p>
                  <p className="text-brand-muted mt-0.5">{f.consequencia}</p>
                  <p className="text-[10px] text-brand-muted mt-0.5">{f.fonte}</p>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-brand-muted mt-2">A receber até 31/12 começa com R$ {DEZ_INFORMADO.toLocaleString('pt-BR')} (informado pela direção em 30/11); mude para simular. Fontes: {FONTES.lc123}; {FONTES.portal}. <b>Conferir com contador.</b></p>
          </>
        )}
      </Card>
      </div>

      {/* 5. Extrato */}
      <div data-tour="mei-extrato">
      <Card title="5. Importar extrato do banco (Nubank PJ)">
        <p className="text-xs text-brand-muted mb-2">Exporte o extrato no app do banco (OFX ou CSV) e escolha o arquivo. A tela lê só as saídas, sugere a conta do DRE e você confirma. Cada saída confirmada vira custo avulso já pago; a mesma linha não entra duas vezes. Nenhum acesso ao banco.</p>
        <label className="min-h-[44px] px-3 rounded-xl border border-brand-border text-xs font-bold text-brand-text inline-flex items-center gap-2 cursor-pointer">
          <Upload size={14} /> Escolher arquivo
          <input type="file" accept=".ofx,.csv,.txt" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void lerExtrato(f); e.target.value = ''; }} />
        </label>
        {extrato && (
          <div className="mt-3">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-brand-muted border-b border-brand-border"><th className="py-2 pr-2">Lançar</th><th className="pr-2">Data</th><th className="pr-2">Descrição</th><th className="pr-2 text-right">Valor</th><th>Conta do DRE</th></tr></thead>
                <tbody>
                  {extrato.map((l, i) => (
                    <tr key={l.ref} className="border-b border-brand-border/60">
                      <td className="py-2 pr-2"><input type="checkbox" checked={l.incluir} onChange={e => setExtrato(extrato.map((x, j) => (j === i ? { ...x, incluir: e.target.checked } : x)))} /></td>
                      <td className="pr-2">{fmtDate(l.data)}</td>
                      <td className="pr-2">{l.descricao}</td>
                      <td className="pr-2 text-right">{money(l.valor)}</td>
                      <td><select value={l.conta} onChange={e => setExtrato(extrato.map((x, j) => (j === i ? { ...x, conta: e.target.value } : x)))} className="border border-brand-border rounded-lg px-2 py-1 bg-brand-surface text-brand-text">
                        {Object.entries(CONTAS).map(([c, n]) => <option key={c} value={c}>{c} {n}</option>)}
                      </select></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2 mt-3">
              <button disabled={busy || !dbOk || !extrato.some(l => l.incluir)} onClick={() => void importar()} className="min-h-[44px] px-3 rounded-xl bg-brand-accent text-white text-xs font-bold disabled:opacity-50">
                Lançar {extrato.filter(l => l.incluir).length} saída(s) · {money(extrato.filter(l => l.incluir).reduce((s, l) => s + l.valor, 0))}
              </button>
              <button onClick={() => setExtrato(null)} className="min-h-[44px] px-3 rounded-xl border border-brand-border text-xs font-bold">Descartar</button>
            </div>
            <p className="text-[10px] text-brand-muted mt-2">⚠️ Desmarque o que já está no sistema por outro caminho (custos fixos, DAS marcado acima, repasses), para não contar duas vezes.</p>
          </div>
        )}
      </Card>
      </div>
    </div>
  );
};

export default MeiPanel;
