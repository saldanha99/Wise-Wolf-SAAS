// Contas a pagar e a receber (padrão do AccountsPanel do MotoFix, adaptado à escola).
// A receber = mensalidades do Asaas em aberto. A pagar = repasses de professores
// sem baixa + custos fixos do mês ainda não lançados + custos avulsos em aberto.
// Regra pura, testada em `contas.test.ts`.

export type Situacao = 'VENCIDA' | 'HOJE' | 'A_VENCER';
export type Lado = 'RECEBER' | 'PAGAR';

export interface Conta {
  id: string;
  lado: Lado;
  descricao: string;
  /** Aluno, professor ou fornecedor. */
  quem: string;
  valor: number;
  vencimento: string; // AAAA-MM-DD
  origem: 'MENSALIDADE' | 'REPASSE' | 'CUSTO_FIXO' | 'CUSTO_AVULSO';
  situacao: Situacao;
  diasAtraso: number;
}

const toDate = (s: string) => new Date(`${s}T12:00:00Z`);
const diffDays = (a: string, b: string) => Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86400000);

export function situacao(vencimento: string, hoje: string): { situacao: Situacao; diasAtraso: number } {
  const d = diffDays(hoje, vencimento);
  if (d > 0) return { situacao: 'VENCIDA', diasAtraso: d };
  if (d === 0) return { situacao: 'HOJE', diasAtraso: 0 };
  return { situacao: 'A_VENCER', diasAtraso: 0 };
}

export interface ReceivableRow { id: string; student_id: string | null; status: string; value: number | string | null; due_date: string | null; description: string | null }
export interface ClosingRow { id: string; teacher_id: string; month_year: string; status: string; total_amount: number | string | null; paid_at: string | null }
export interface RecurringRow { id: string; label: string; amount: number; day_of_month: number; start_month: string; end_month: string | null; is_active: boolean; lancada_no_mes?: boolean }
export interface OneOffRow { id: string; description: string; supplier: string | null; amount: number | string; due_date: string; status: string }

/** Dia de pagamento do repasse: dia 10 do mês seguinte à competência (regra usada na projeção). */
export const PAYOUT_DAY = 10;

const lastDay = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
const addMonths = (ym: string, n: number) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const dayIn = (ym: string, d: number) => `${ym}-${String(Math.min(d, lastDay(ym))).padStart(2, '0')}`;

export function buildContas(input: {
  hoje: string;
  receivables: ReceivableRow[];
  studentNames: Record<string, string>;
  closings: ClosingRow[];
  teacherNames: Record<string, string>;
  recurring: RecurringRow[];
  oneOff: OneOffRow[];
  /** Meses à frente para gerar custos fixos (inclui o atual). */
  horizonte?: number;
}): Conta[] {
  const { hoje } = input;
  const mesAtual = hoje.slice(0, 7);
  const out: Conta[] = [];
  const push = (c: Omit<Conta, 'situacao' | 'diasAtraso'>) => out.push({ ...c, ...situacao(c.vencimento, hoje) });

  input.receivables
    .filter(r => (r.status === 'PENDING' || r.status === 'OVERDUE') && r.due_date)
    .forEach(r => push({
      id: `rec-${r.id}`, lado: 'RECEBER', origem: 'MENSALIDADE', descricao: r.description?.trim() || 'Mensalidade',
      quem: (r.student_id && input.studentNames[r.student_id]) || 'Aluno', valor: Number(r.value) || 0, vencimento: r.due_date!.slice(0, 10),
    }));

  input.closings
    .filter(c => !c.paid_at && !['REJECTED', 'REJEITADO', 'CANCELADO'].includes(String(c.status).toUpperCase()) && Number(c.total_amount) > 0)
    .forEach(c => push({
      id: `rep-${c.id}`, lado: 'PAGAR', origem: 'REPASSE', descricao: `Repasse ${c.month_year.slice(5, 7)}/${c.month_year.slice(0, 4)}`,
      quem: input.teacherNames[c.teacher_id] || 'Professor', valor: Number(c.total_amount) || 0, vencimento: dayIn(addMonths(c.month_year, 1), PAYOUT_DAY),
    }));

  const horizonte = input.horizonte ?? 6;
  input.recurring.filter(r => r.is_active).forEach(r => {
    for (let i = 0; i < horizonte; i++) {
      const ym = addMonths(mesAtual, i);
      if (ym < r.start_month || (r.end_month && ym > r.end_month)) continue;
      if (i === 0 && r.lancada_no_mes) continue; // já saiu do caixa este mês
      push({ id: `fix-${r.id}-${ym}`, lado: 'PAGAR', origem: 'CUSTO_FIXO', descricao: r.label, quem: 'Custo fixo', valor: Number(r.amount) || 0, vencimento: dayIn(ym, r.day_of_month) });
    }
  });

  input.oneOff.filter(o => o.status === 'PENDENTE').forEach(o => push({
    id: `avu-${o.id}`, lado: 'PAGAR', origem: 'CUSTO_AVULSO', descricao: o.description, quem: o.supplier || 'Fornecedor',
    valor: Number(o.amount) || 0, vencimento: o.due_date.slice(0, 10),
  }));

  return out.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
}

export interface Totais { vencido: number; hoje: number; aVencer: number; total: number; qtd: number }

export function totais(contas: Conta[], lado: Lado): Totais {
  const xs = contas.filter(c => c.lado === lado);
  const sum = (s: Situacao) => xs.filter(c => c.situacao === s).reduce((a, c) => a + c.valor, 0);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { vencido: r(sum('VENCIDA')), hoje: r(sum('HOJE')), aVencer: r(sum('A_VENCER')), total: r(xs.reduce((a, c) => a + c.valor, 0)), qtd: xs.length };
}

export interface GradeMes { mes: string; receber: number; pagar: number; saldo: number; acumulado: number }

/** Grade de 6 meses (como o MotoFix): o que já venceu entra no mês atual. */
export function grade(contas: Conta[], hoje: string, meses = 6): GradeMes[] {
  const atual = hoje.slice(0, 7);
  const rows: GradeMes[] = [];
  let acc = 0;
  for (let i = 0; i < meses; i++) {
    const ym = addMonths(atual, i);
    const doMes = (lado: Lado) => contas.filter(c => c.lado === lado && (i === 0 ? c.vencimento.slice(0, 7) <= ym : c.vencimento.slice(0, 7) === ym)).reduce((a, c) => a + c.valor, 0);
    const receber = Math.round(doMes('RECEBER') * 100) / 100;
    const pagar = Math.round(doMes('PAGAR') * 100) / 100;
    acc += receber - pagar;
    rows.push({ mes: ym, receber, pagar, saldo: Math.round((receber - pagar) * 100) / 100, acumulado: Math.round(acc * 100) / 100 });
  }
  return rows;
}
