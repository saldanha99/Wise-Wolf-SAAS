// Valor da empresa (valuation) e projeção de 1, 3 e 5 anos.
//
// Pedido do Vinícius (30/11/2026): mostrar o valor atual pelos métodos usuais
// para escola / SaaS de educação (múltiplo de receita recorrente, múltiplo de
// lucro e fluxo de caixa descontado simples) e a projeção com cenários. Os
// números de mercado são PREMISSAS editáveis; os dados da escola vêm do banco
// (`finance_valuation_inputs`). Tudo aqui é regra pura, testada em
// `valuation.test.ts`. Nada é gravado nem cobrado.

export type Scenario = 'pessimista' | 'base' | 'otimista';

/** Dados reais da escola (vindos do banco). */
export interface ValuationData {
  /** Receita recebida média dos últimos 3 meses (R$/mês). */
  receitaMensal: number;
  /** Resultado (lucro) médio dos últimos 3 meses, já com os custos lançados (R$/mês). */
  lucroMensal: number;
  /** Alunos ativos hoje. */
  alunosAtivos: number;
  /** Leads por dia (média dos últimos 3 meses). */
  leadsPorDia: number;
  /** Conversão lead → aluno pagante (0–1), últimos 3–5 meses. */
  conversao: number;
  /** Receita por aluno ativo por mês (R$). */
  ticketMensal: number;
  /** Saída mensal de alunos (churn, 0–1). */
  churnMensal: number;
}

/** Premissas de mercado e de crescimento (editáveis na tela). */
export interface ScenarioAssumptions {
  /** Múltiplo da receita recorrente anual (ARR). */
  multiploReceita: number;
  /** Múltiplo do lucro anual. */
  multiploLucro: number;
  /** Taxa de desconto anual do fluxo de caixa (0–1). */
  taxaDesconto: number;
  /** Crescimento perpétuo depois do 5º ano (0–1). */
  crescimentoPerpetuo: number;
  /** Crescimento dos leads por ano (0–1, pode ser negativo). */
  crescimentoLeadsAno: number;
  /** Multiplicador da conversão real (1 = igual ao real). */
  fatorConversao: number;
  /** Multiplicador do churn real (1 = igual ao real). */
  fatorChurn: number;
  /** Reajuste do ticket por ano (0–1). */
  reajusteTicketAno: number;
}

export interface Assumptions {
  /** Margem de lucro sobre a receita nos anos projetados (0–1). Base: a real. */
  margemLucro: number | null;
  /** Custos que ainda não estão no sistema (tráfego, impostos, pró-labore…), R$/mês. */
  custosForaDoSistemaMensal: number;
  /** Investimento em tráfego pago por mês (R$), para o CAC. Null = falta o valor. */
  investimentoTrafegoMensal: number | null;
  cenarios: Record<Scenario, ScenarioAssumptions>;
}

/**
 * Premissas iniciais. Faixas usuais de mercado para pequenas escolas de idiomas
 * e edtechs pequenas (estimativas, não dados da escola): por isso aparecem como
 * "premissa" na tela e podem ser trocadas.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  margemLucro: null,
  custosForaDoSistemaMensal: 0,
  investimentoTrafegoMensal: null,
  cenarios: {
    pessimista: { multiploReceita: 0.8, multiploLucro: 2, taxaDesconto: 0.3, crescimentoPerpetuo: 0.02, crescimentoLeadsAno: -0.1, fatorConversao: 0.8, fatorChurn: 1.25, reajusteTicketAno: 0.04 },
    base: { multiploReceita: 1.5, multiploLucro: 3, taxaDesconto: 0.22, crescimentoPerpetuo: 0.03, crescimentoLeadsAno: 0.2, fatorConversao: 1, fatorChurn: 1, reajusteTicketAno: 0.05 },
    otimista: { multiploReceita: 3, multiploLucro: 5, taxaDesconto: 0.16, crescimentoPerpetuo: 0.04, crescimentoLeadsAno: 0.5, fatorConversao: 1.2, fatorChurn: 0.8, reajusteTicketAno: 0.06 },
  },
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Junta o que veio salvo com os padrões (campo inválido volta ao padrão). */
export function mergeAssumptions(saved: unknown): Assumptions {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Assumptions>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const numOrNull = (v: unknown, d: number | null) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? v : d);
  const cen = {} as Record<Scenario, ScenarioAssumptions>;
  (['pessimista', 'base', 'otimista'] as Scenario[]).forEach(k => {
    const d = DEFAULT_ASSUMPTIONS.cenarios[k];
    const v = (s.cenarios?.[k] ?? {}) as Partial<ScenarioAssumptions>;
    cen[k] = {
      multiploReceita: clamp(num(v.multiploReceita, d.multiploReceita), 0, 20),
      multiploLucro: clamp(num(v.multiploLucro, d.multiploLucro), 0, 30),
      taxaDesconto: clamp(num(v.taxaDesconto, d.taxaDesconto), 0.01, 1),
      crescimentoPerpetuo: clamp(num(v.crescimentoPerpetuo, d.crescimentoPerpetuo), -0.5, 0.2),
      crescimentoLeadsAno: clamp(num(v.crescimentoLeadsAno, d.crescimentoLeadsAno), -0.9, 5),
      fatorConversao: clamp(num(v.fatorConversao, d.fatorConversao), 0, 5),
      fatorChurn: clamp(num(v.fatorChurn, d.fatorChurn), 0, 5),
      reajusteTicketAno: clamp(num(v.reajusteTicketAno, d.reajusteTicketAno), -0.5, 1),
    };
  });
  return {
    margemLucro: (() => { const m = numOrNull(s.margemLucro, null); return m === null ? null : clamp(m, -1, 1); })(),
    custosForaDoSistemaMensal: clamp(num(s.custosForaDoSistemaMensal, 0), 0, 1e7),
    investimentoTrafegoMensal: (() => { const t = numOrNull(s.investimentoTrafegoMensal, null); return t === null ? null : clamp(t, 0, 1e7); })(),
    cenarios: cen,
  };
}

export interface UnitMetrics {
  /** Receita recorrente mensal (MRR) e anual (ARR). */
  mrr: number;
  arr: number;
  /** Lucro mensal depois dos custos fora do sistema. */
  lucroMensalAjustado: number;
  margemReal: number | null;
  /** Vida média do aluno em meses (1 / churn). */
  vidaMediaMeses: number | null;
  /** LTV = ticket × margem × vida média. */
  ltv: number | null;
  /** Alunos novos por mês no ritmo atual. */
  novosPorMes: number;
  /** CAC = tráfego / novos alunos (null sem o valor do tráfego). */
  cac: number | null;
  ltvSobreCac: number | null;
  /** Meses para recuperar o CAC com a margem por aluno. */
  payback: number | null;
}

export function unitMetrics(d: ValuationData, a: Assumptions): UnitMetrics {
  const mrr = Math.max(0, d.receitaMensal);
  const lucroMensalAjustado = d.lucroMensal - a.custosForaDoSistemaMensal;
  const margemReal = mrr > 0 ? lucroMensalAjustado / mrr : null;
  const margem = a.margemLucro ?? margemReal;
  const vidaMediaMeses = d.churnMensal > 0 ? 1 / d.churnMensal : null;
  const ltv = vidaMediaMeses !== null && margem !== null ? d.ticketMensal * margem * vidaMediaMeses : null;
  const novosPorMes = d.leadsPorDia * 30 * d.conversao;
  const cac = a.investimentoTrafegoMensal !== null && novosPorMes > 0 ? a.investimentoTrafegoMensal / novosPorMes : null;
  const ltvSobreCac = ltv !== null && cac !== null && cac > 0 ? ltv / cac : null;
  const margemPorAluno = margem !== null ? d.ticketMensal * margem : null;
  const payback = cac !== null && margemPorAluno !== null && margemPorAluno > 0 ? cac / margemPorAluno : null;
  return {
    mrr: round2(mrr), arr: round2(mrr * 12), lucroMensalAjustado: round2(lucroMensalAjustado),
    margemReal: margemReal === null ? null : round2(margemReal * 10000) / 10000,
    vidaMediaMeses: vidaMediaMeses === null ? null : round2(vidaMediaMeses),
    ltv: ltv === null ? null : round2(ltv), novosPorMes: round2(novosPorMes),
    cac: cac === null ? null : round2(cac), ltvSobreCac: ltvSobreCac === null ? null : round2(ltvSobreCac),
    payback: payback === null ? null : round2(payback),
  };
}

export interface YearProjection {
  ano: number;
  alunosFim: number;
  receitaAno: number;
  lucroAno: number;
  leadsPorDia: number;
}

/**
 * Projeção mês a mês: alunos(t+1) = alunos(t) × (1 − churn) + novos;
 * novos = leads/dia × 30 × conversão; leads crescem ao ano; ticket reajusta
 * ao ano; lucro = receita × margem − custos fora do sistema.
 */
export function project(d: ValuationData, a: Assumptions, s: ScenarioAssumptions, years = 5): YearProjection[] {
  const margemReal = d.receitaMensal > 0 ? (d.lucroMensal - a.custosForaDoSistemaMensal) / d.receitaMensal : 0;
  const margem = a.margemLucro ?? margemReal;
  const churn = clamp(d.churnMensal * s.fatorChurn, 0, 1);
  const conv = clamp(d.conversao * s.fatorConversao, 0, 1);
  let alunos = Math.max(0, d.alunosAtivos);
  const out: YearProjection[] = [];
  for (let y = 1; y <= years; y++) {
    const leads = d.leadsPorDia * Math.pow(1 + s.crescimentoLeadsAno, y - 1);
    const ticket = d.ticketMensal * Math.pow(1 + s.reajusteTicketAno, y - 1);
    let receita = 0;
    for (let m = 0; m < 12; m++) {
      alunos = alunos * (1 - churn) + leads * 30 * conv;
      receita += alunos * ticket;
    }
    out.push({ ano: y, alunosFim: Math.round(alunos), receitaAno: round2(receita), lucroAno: round2(receita * margem), leadsPorDia: round2(leads) });
  }
  return out;
}

export interface Valuation {
  porReceita: number;
  porLucro: number;
  porFluxoDescontado: number;
  /** Média dos três métodos (o que a tela mostra como "valor de referência"). */
  referencia: number;
  projecao: YearProjection[];
}

export function valuate(d: ValuationData, a: Assumptions, scenario: Scenario): Valuation {
  const s = a.cenarios[scenario];
  const m = unitMetrics(d, a);
  const porReceita = Math.max(0, m.arr * s.multiploReceita);
  const lucroAnual = m.lucroMensalAjustado * 12;
  const porLucro = Math.max(0, lucroAnual * s.multiploLucro);
  const projecao = project(d, a, s, 5);
  let dcf = 0;
  projecao.forEach(p => { dcf += p.lucroAno / Math.pow(1 + s.taxaDesconto, p.ano); });
  const ultimo = projecao[projecao.length - 1]?.lucroAno ?? 0;
  if (s.taxaDesconto > s.crescimentoPerpetuo && ultimo > 0) {
    const terminal = (ultimo * (1 + s.crescimentoPerpetuo)) / (s.taxaDesconto - s.crescimentoPerpetuo);
    dcf += terminal / Math.pow(1 + s.taxaDesconto, projecao.length);
  }
  const porFluxoDescontado = Math.max(0, dcf);
  return {
    porReceita: round2(porReceita), porLucro: round2(porLucro), porFluxoDescontado: round2(porFluxoDescontado),
    referencia: round2((porReceita + porLucro + porFluxoDescontado) / 3), projecao,
  };
}
