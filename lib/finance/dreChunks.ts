// DRE de 12 meses em pedaços: `finance_dre_completo` (12 meses numa chamada) passa do
// limite de 8 s do banco; `finance_dre_completo_meses` (migration 20261130150000) faz a
// mesma conta para N meses. Pedimos 6 pedaços de 2 meses em paralelo e juntamos.
import { supabase } from '../supabase';

export interface DreChunkMonth { mes: string; [k: string]: unknown }
export interface DreChunked { ate: string; meses: DreChunkMonth[]; total: Record<string, number>; alertas: { nivel: 'critico' | 'atencao' | 'info'; texto: string }[] }

const addMonths = (ym: string, n: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);

export const TOTAL_KEYS = ['receita_bruta', 'taxas_asaas', 'imposto_estimado', 'custo_professores', 'custo_ia', 'despesas_operacionais', 'resultado'];

export function mergeChunks(end: string, chunks: { meses?: DreChunkMonth[]; alertas?: DreChunked['alertas'] }[]): DreChunked {
  const byMonth = new Map<string, DreChunkMonth>();
  chunks.forEach(c => (c.meses ?? []).forEach(m => byMonth.set(m.mes, m)));
  const meses = [...byMonth.values()].sort((a, b) => a.mes.localeCompare(b.mes)).slice(-12);
  const total: Record<string, number> = {};
  TOTAL_KEYS.forEach(k => { total[k] = Math.round(meses.reduce((s, m) => s + (Number(m[k]) || 0), 0) * 100) / 100; });
  const seen = new Set<string>();
  const alertas = chunks.flatMap(c => c.alertas ?? []).filter(a => (seen.has(a.texto) ? false : (seen.add(a.texto), true)));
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

/** 12 meses até `end`, em 6 pedaços de 2 meses. */
export async function loadDre12(end: string): Promise<DreChunked> {
  const ends = [0, 2, 4, 6, 8, 10].map(i => addMonths(end, -i));
  const parts = await Promise.all(ends.map(e => supabase.rpc('finance_dre_completo_meses', { p_end_month: e, p_months: 2 })));
  const missing = parts.find(p => p.error && /finance_dre_completo_meses|PGRST202|404/i.test(`${p.error.message} ${p.error.code ?? ''}`));
  if (missing) return loadFromGerencial(end);
  const err = parts.find(p => p.error);
  if (err?.error) throw new Error(err.error.message);
  return mergeChunks(end, parts.map(p => p.data as { meses?: DreChunkMonth[]; alertas?: DreChunked['alertas'] }));
}
