// Dados reais do valuation, calculados a partir do que a direção já lê no banco
// (crm_leads, student_payments, profiles e o DRE de 12 meses). Regra pura,
// testada em `valuationInputs.test.ts`.

import type { ValuationData } from './valuation';

export interface LeadRow { created_at: string; source: string | null; status: string | null }
export interface PaymentRow { student_id: string | null; status: string; value: number | string | null; payment_date: string | null; paid_at: string | null }
export interface StudentRow { id: string; lifecycle_status: string | null; is_test_account: boolean | null }
export interface DreMonthRow { mes: string; receita_bruta: number; resultado: number }

export interface MonthMetrics {
  mes: string;
  leads: number;
  leadsPorDia: number;
  novosPagantes: number;
  pagantes: number;
  sairam: number;
  receita: number;
  resultado: number;
  margem: number | null;
}

export interface SourceMetrics { origem: string; leads: number; ganhos: number }

export interface ValuationInputs {
  data: ValuationData;
  months: MonthMetrics[];
  sources: SourceMetrics[];
  /** Janela usada nas médias (ex.: "set–nov/26"). */
  janela: string;
  avisos: string[];
}

const RECEIVED = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const monthLabel = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

/** Mês (AAAA-MM) no fuso de São Paulo. */
export function spMonth(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 7);
  const sp = new Date(d.getTime() - 3 * 3600 * 1000);
  return sp.toISOString().slice(0, 7);
}

const daysIn = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
const addMonths = (m: string, n: number) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * @param currentMonth mês atual (AAAA-MM). As médias usam os 3 últimos meses até ele.
 * @param today data de hoje (para os leads/dia do mês corrente contarem só os dias passados).
 */
export function buildValuationInputs(
  leads: LeadRow[], payments: PaymentRow[], students: StudentRow[], dre: DreMonthRow[],
  currentMonth: string, today: Date = new Date(),
): ValuationInputs {
  const avisos: string[] = [];
  const testIds = new Set(students.filter(s => s.is_test_account).map(s => s.id));
  const lifecycle = new Map(students.map(s => [s.id, s.lifecycle_status ?? 'active']));

  // Pagamentos recebidos por aluno e mês.
  const byStudent = new Map<string, Set<string>>();
  payments.forEach(p => {
    if (!p.student_id || testIds.has(p.student_id) || !RECEIVED.has(String(p.status))) return;
    const when = p.payment_date ?? p.paid_at;
    if (!when) return;
    const m = when.length <= 10 ? when.slice(0, 7) : spMonth(when);
    if (!byStudent.has(p.student_id)) byStudent.set(p.student_id, new Set());
    byStudent.get(p.student_id)!.add(m);
  });
  const firstMonth = new Map<string, string>();
  const lastMonth = new Map<string, string>();
  byStudent.forEach((ms, id) => {
    const sorted = [...ms].sort();
    firstMonth.set(id, sorted[0]);
    lastMonth.set(id, sorted[sorted.length - 1]);
  });

  const months: MonthMetrics[] = [];
  for (let i = 11; i >= 0; i--) {
    const mes = addMonths(currentMonth, -i);
    const leadsMes = leads.filter(l => spMonth(l.created_at) === mes).length;
    const dias = mes === currentMonth ? Math.max(1, Math.min(daysIn(mes), new Date(today.getTime() - 3 * 3600 * 1000).getUTCDate())) : daysIn(mes);
    const pagantes = [...byStudent.values()].filter(ms => ms.has(mes)).length;
    const novos = [...firstMonth.values()].filter(m => m === mes).length;
    // Saiu = último pagamento neste mês, já não está ativo, e o mês acabou.
    const sairam = [...lastMonth.entries()].filter(([id, m]) => m === mes && lifecycle.get(id) !== 'active' && mes < currentMonth).length;
    const d = dre.find(x => x.mes === mes);
    const receita = Number(d?.receita_bruta ?? 0);
    const resultado = Number(d?.resultado ?? 0);
    months.push({ mes, leads: leadsMes, leadsPorDia: round(leadsMes / dias, 1), novosPagantes: novos, pagantes, sairam, receita, resultado, margem: receita > 0 ? round(resultado / receita, 4) : null });
  }
  const withData = months.filter(m => m.receita > 0 || m.leads > 0 || m.pagantes > 0);

  const last3 = months.slice(-3);
  const last6 = months.slice(-6);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const receitaMensal = avg(last3.map(m => m.receita));
  const lucroMensal = avg(last3.map(m => m.resultado));
  const leadsJanela = last3.reduce((a, m) => a + m.leads, 0);
  const diasJanela = last3.reduce((a, m) => a + (m.mes === currentMonth ? Math.max(1, new Date(today.getTime() - 3 * 3600 * 1000).getUTCDate()) : daysIn(m.mes)), 0);
  const leadsPorDia = diasJanela > 0 ? leadsJanela / diasJanela : 0;
  const leads6 = last6.reduce((a, m) => a + m.leads, 0);
  const novos6 = last6.reduce((a, m) => a + m.novosPagantes, 0);
  const conversao = leads6 > 0 ? Math.min(1, novos6 / leads6) : 0;
  const alunosAtivos = students.filter(s => !s.is_test_account && (s.lifecycle_status ?? 'active') === 'active').length;
  const ticketMensal = alunosAtivos > 0 ? receitaMensal / alunosAtivos : 0;
  // Churn: saídas dos 6 meses ÷ (média de pagantes × meses). Mês corrente não conta saída.
  const fechados = last6.filter(m => m.mes < currentMonth);
  const saidas = fechados.reduce((a, m) => a + m.sairam, 0);
  const basePagantes = avg(fechados.map(m => m.pagantes)) * fechados.length;
  const churnMensal = basePagantes > 0 ? saidas / basePagantes : 0;

  if (leads6 === 0) avisos.push('Sem leads registrados nos últimos 6 meses: conversão e projeção ficam zeradas.');
  if (novos6 > leads6) avisos.push('Mais alunos novos do que leads: parte das matrículas não passou pelo CRM.');
  if (churnMensal === 0) avisos.push('Nenhuma saída de aluno medida em 6 meses: o churn real pode estar subestimado (planos pagos adiantado).');
  if (withData.length < 6) avisos.push('Menos de 6 meses de histórico: os números ainda oscilam muito.');

  const srcMap = new Map<string, SourceMetrics>();
  leads.forEach(l => {
    const origem = (l.source ?? '').trim() || '(sem origem)';
    const s = srcMap.get(origem) ?? { origem, leads: 0, ganhos: 0 };
    s.leads += 1;
    if (l.status === 'WON') s.ganhos += 1;
    srcMap.set(origem, s);
  });

  return {
    data: {
      receitaMensal: round(receitaMensal), lucroMensal: round(lucroMensal), alunosAtivos,
      leadsPorDia: round(leadsPorDia, 2), conversao: round(conversao, 4), ticketMensal: round(ticketMensal),
      churnMensal: round(churnMensal, 4),
    },
    months,
    sources: [...srcMap.values()].sort((a, b) => b.leads - a.leads),
    janela: `${monthLabel(last3[0].mes)}–${monthLabel(last3[2].mes)}`,
    avisos,
  };
}
