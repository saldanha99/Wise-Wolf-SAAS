// DRE de 12 meses em pedaços: `finance_dre_completo` (12 meses numa chamada) passa do
// limite de 8 s do banco; `finance_dre_completo_meses` (migration 20261130150000) faz a
// mesma conta para N meses. Pedimos 12 pedaços de 1 mês, 3 de cada vez, e juntamos.
import { supabase } from '../supabase';

export interface DreChunkMonth { mes: string; [k: string]: unknown }
export interface DreChunked { ate: string; meses: DreChunkMonth[]; total: Record<string, number>; alertas: { nivel: 'critico' | 'atencao' | 'info'; texto: string }[] }

const addMonths = (ym: string, n: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const TOTAL_KEYS = ['receita_bruta', 'taxas_asaas', 'estornos', 'imposto_estimado', 'custo_professores', 'custo_ia', 'despesas_operacionais', 'resultado', 'a_classificar_asaas', 'trafego_pago'];

export function mergeChunks(end: string, chunks: { meses?: DreChunkMonth[]; alertas?: DreChunked['alertas'] }[]): DreChunked {
  const byMonth = new Map<string, DreChunkMonth>();
  chunks.forEach(c => (c.meses ?? []).forEach(m => byMonth.set(m.mes, m)));
  const meses = [...byMonth.values()].sort((a, b) => a.mes.localeCompare(b.mes)).slice(-12);
  const total: Record<string, number> = {};
  TOTAL_KEYS.forEach(k => { total[k] = Math.round(meses.reduce((s, m) => s + (Number(m[k]) || 0), 0) * 100) / 100; });
  const seen = new Set<string>();
  // Avisos por mês do extrato do Asaas viram UM aviso com a soma dos 12 meses.
  const porMes = (t: string) => /Cartão Asaas e contas pagas/.test(t) || /sem extrato completo do Asaas/.test(t);
  const alertas = chunks.flatMap(c => c.alertas ?? []).filter(a => !porMes(a.texto)).filter(a => (seen.has(a.texto) ? false : (seen.add(a.texto), true)));
  if (total.a_classificar_asaas > 0) {
    alertas.push({ nivel: 'atencao', texto: `${brl(total.a_classificar_asaas)} em faturas do Cartão Asaas e contas pagas pela conta Asaas ainda sem classificação: ficam FORA do resultado até serem classificadas (podem ser o tráfego pago já lançado).` });
  }
  const estimados = meses.filter(m => m.taxas_asaas_fonte === 'estimativa' && m.mes >= '2026-01').length;
  if (estimados > 0) {
    alertas.push({ nivel: 'info', texto: `${estimados} mês(es) sem extrato completo do Asaas: a taxa desses meses é estimada (valor − líquido ou R$ 1,99 por cobrança).` });
  }
  return { ate: end, meses, total, alertas };
}

/**
 * Sem a função nova no banco (antes da publicação), monta os 12 meses com o DRE gerencial
 * de cada mês (~1,5 s cada, em paralelo). Fica sem taxa do Asaas, imposto estimado e IA, e avisa.
 */
async function loadFromGerencial(end: string): Promise<DreChunked> {
  const months = Array.from({ length: 12 }, (_, i) => addMonths(end, i - 11));
  const parts = await Promise.all(months.map(m => supabase.rpc('dre_gerencial', { p_month: m })));
  const err = parts.find(p => p.error);
  if (err?.error) throw new Error(err.error.message);
  const meses = parts.map((p, i) => {
    const d = (p.data ?? {}) as Record<string, unknown> & { indicadores?: Record<string, number> };
    const receita = Number(d.receita_bruta) || 0;
    const resultado = Number(d.resultado) || 0;
    return {
      mes: months[i], receita_bruta: receita, deducoes_lancadas: Number(d.deducoes) || 0, taxas_asaas: 0, imposto_estimado: 0,
      receita_liquida: Number(d.receita_liquida) || 0, custo_professores: Number(d.custo_servicos) || 0, custo_ia: 0,
      lucro_bruto: Number(d.lucro_bruto) || 0, margem_bruta_pct: d.margem_bruta_pct ?? null, despesas_operacionais: Number(d.despesas_operacionais) || 0,
      resultado, margem_liquida_pct: receita > 0 ? Math.round((resultado / receita) * 1000) / 10 : null, resultado_dre_gerencial: resultado,
      recebimentos_a_classificar: Number(d.recebimentos_a_classificar) || 0, aulas: d.indicadores?.aulas ?? 0, alunos_atendidos: d.indicadores?.alunos_atendidos ?? 0,
    } as DreChunkMonth;
  });
  return mergeChunks(end, [{ meses, alertas: [{ nivel: 'atencao', texto: 'Prévia: DRE montado mês a mês pelo DRE gerencial, sem taxa do Asaas, imposto estimado e custo de IA (a versão completa entra com a publicação).' }] }]);
}

/**
 * 12 meses até `end`, um mês por chamada, no máximo 3 ao mesmo tempo e uma nova tentativa no
 * tempo-limite (57014). Medido em 30/11/2026: 1 mês leva 0,5–2,3 s; 6 pedaços de 2 meses em
 * paralelo passavam de 8 s com o servidor carregado e derrubavam outras telas junto.
 */
export async function loadDre12(end: string, concurrency = 3): Promise<DreChunked> {
  const ends = Array.from({ length: 12 }, (_, i) => addMonths(end, -i));
  type Part = Awaited<ReturnType<typeof callMonth>>;
  const callMonth = (e: string) => supabase.rpc('finance_dre_completo_meses', { p_end_month: e, p_months: 1 });
  const parts: Part[] = new Array(ends.length);
  let next = 0;
  const worker = async () => {
    while (next < ends.length) {
      const i = next++;
      let r = await callMonth(ends[i]);
      if (r.error && /57014|statement timeout/i.test(`${r.error.code ?? ''} ${r.error.message}`)) r = await callMonth(ends[i]);
      parts[i] = r;
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ends.length) }, worker));
  const missing = parts.find(p => p.error && /finance_dre_completo_meses|PGRST202|404/i.test(`${p.error.message} ${p.error.code ?? ''}`));
  if (missing) return loadFromGerencial(end);
  const err = parts.find(p => p.error);
  if (err?.error) throw new Error(err.error.message);
  return mergeChunks(end, parts.map(p => p.data as { meses?: DreChunkMonth[]; alertas?: DreChunked['alertas'] }));
}
