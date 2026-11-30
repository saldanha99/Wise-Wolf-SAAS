import { describe, expect, it } from 'vitest';
import { buildContas, grade, situacao, totais } from './contas';
import { buildValuationInputs } from './valuationInputs';

const hoje = '2026-11-30';

describe('contas a pagar e a receber', () => {
  const contas = buildContas({
    hoje,
    receivables: [
      { id: 'a', student_id: 's1', status: 'OVERDUE', value: 187, due_date: '2026-11-10', description: null },
      { id: 'b', student_id: 's2', status: 'PENDING', value: 229, due_date: '2026-11-30', description: 'Mensalidade dez' },
      { id: 'c', student_id: 's3', status: 'PENDING', value: 300, due_date: '2026-12-10', description: null },
      { id: 'd', student_id: 's4', status: 'RECEIVED', value: 999, due_date: '2026-11-01', description: null },
    ],
    studentNames: { s1: 'Ana', s2: 'Bia' },
    closings: [
      { id: 'k1', teacher_id: 't1', month_year: '2026-11', status: 'CONFIRMADO', total_amount: 122.69, paid_at: null },
      { id: 'k2', teacher_id: 't2', month_year: '2026-10', status: 'PAGO', total_amount: 500, paid_at: '2026-11-05' },
      { id: 'k3', teacher_id: 't3', month_year: '2026-10', status: 'REJECTED', total_amount: 50, paid_at: null },
    ],
    teacherNames: { t1: 'Bruna' },
    recurring: [{ id: 'r1', label: 'Claude', amount: 110, day_of_month: 12, start_month: '2026-08', end_month: null, is_active: true, lancada_no_mes: true }],
    oneOff: [{ id: 'o1', description: 'Tráfego Meta', supplier: 'Meta', amount: 300, due_date: '2026-12-05', status: 'PENDENTE' }],
  });

  it('só entra o que está em aberto (pago, recebido e recusado ficam fora)', () => {
    expect(contas.find(c => c.id === 'rec-d')).toBeUndefined();
    expect(contas.find(c => c.id === 'rep-k2')).toBeUndefined();
    expect(contas.find(c => c.id === 'rep-k3')).toBeUndefined();
  });
  it('situação e dias de atraso', () => {
    expect(situacao('2026-11-10', hoje)).toEqual({ situacao: 'VENCIDA', diasAtraso: 20 });
    expect(contas.find(c => c.id === 'rec-b')!.situacao).toBe('HOJE');
    expect(contas.find(c => c.id === 'rec-c')!.situacao).toBe('A_VENCER');
  });
  it('repasse vence no dia 10 do mês seguinte; custo fixo já lançado no mês não repete', () => {
    expect(contas.find(c => c.id === 'rep-k1')!.vencimento).toBe('2026-12-10');
    expect(contas.find(c => c.id === 'fix-r1-2026-11')).toBeUndefined();
    expect(contas.find(c => c.id === 'fix-r1-2026-12')!.vencimento).toBe('2026-12-12');
  });
  it('totais por lado', () => {
    const r = totais(contas, 'RECEBER');
    expect(r).toMatchObject({ vencido: 187, hoje: 229, aVencer: 300, total: 716, qtd: 3 });
  });
  it('grade de 6 meses: vencido cai no mês atual e o acumulado soma', () => {
    const g = grade(contas, hoje);
    expect(g).toHaveLength(6);
    expect(g[0]).toMatchObject({ mes: '2026-11', receber: 416, pagar: 0 });
    expect(g[1].mes).toBe('2026-12');
    expect(g[1].receber).toBe(300);
    expect(g[1].pagar).toBeCloseTo(122.69 + 110 + 300, 2);
    expect(g[1].acumulado).toBeCloseTo(416 + 300 - (122.69 + 110 + 300), 2);
  });
});

describe('dados reais do valuation', () => {
  const students = [
    { id: 'a', lifecycle_status: 'active', is_test_account: false },
    { id: 'b', lifecycle_status: 'offboarded', is_test_account: false },
    { id: 'c', lifecycle_status: 'active', is_test_account: false },
    { id: 'z', lifecycle_status: 'active', is_test_account: true },
  ];
  const payments = [
    { student_id: 'a', status: 'RECEIVED', value: 200, payment_date: '2026-09-05', paid_at: null },
    { student_id: 'a', status: 'RECEIVED', value: 200, payment_date: '2026-10-05', paid_at: null },
    { student_id: 'a', status: 'RECEIVED', value: 200, payment_date: '2026-11-05', paid_at: null },
    { student_id: 'b', status: 'RECEIVED', value: 200, payment_date: '2026-09-07', paid_at: null },
    { student_id: 'c', status: 'CONFIRMED', value: 200, payment_date: '2026-11-07', paid_at: null },
    { student_id: 'z', status: 'RECEIVED', value: 999, payment_date: '2026-11-07', paid_at: null },
    { student_id: 'c', status: 'PENDING', value: 200, payment_date: null, paid_at: null },
  ];
  const leads = [
    ...Array.from({ length: 30 }, () => ({ created_at: '2026-09-10T15:00:00Z', source: 'site', status: 'NEW' })),
    ...Array.from({ length: 31 }, () => ({ created_at: '2026-10-10T15:00:00Z', source: 'WhatsApp (IA)', status: 'WON' })),
    ...Array.from({ length: 30 }, () => ({ created_at: '2026-11-10T15:00:00Z', source: null, status: 'NEW' })),
  ];
  const dre = [{ mes: '2026-09', receita_bruta: 9000, resultado: 4500 }, { mes: '2026-10', receita_bruta: 8000, resultado: 3000 }, { mes: '2026-11', receita_bruta: 7000, resultado: 3500 }];
  const r = buildValuationInputs(leads, payments, students, dre, '2026-11', new Date('2026-11-30T15:00:00Z'));

  it('médias dos 3 últimos meses e leads por dia', () => {
    expect(r.data.receitaMensal).toBe(8000);
    expect(r.data.lucroMensal).toBeCloseTo(3666.67, 2);
    expect(r.data.leadsPorDia).toBeCloseTo(91 / 91, 2);
    expect(r.janela).toBe('set/26–nov/26');
  });
  it('conta de teste fica fora; ativos e ticket', () => {
    expect(r.data.alunosAtivos).toBe(2);
    expect(r.data.ticketMensal).toBe(4000);
    expect(r.months.find(m => m.mes === '2026-11')!.pagantes).toBe(2);
  });
  it('novos pagantes, conversão e saída (churn)', () => {
    expect(r.months.find(m => m.mes === '2026-09')!.novosPagantes).toBe(2);
    expect(r.months.find(m => m.mes === '2026-09')!.sairam).toBe(1);
    expect(r.data.conversao).toBeCloseTo(3 / 91, 4);
    expect(r.data.churnMensal).toBeGreaterThan(0);
  });
  it('origens ordenadas e "(sem origem)"', () => {
    expect(r.sources[0].leads).toBe(31);
    expect(r.sources.find(s => s.origem === '(sem origem)')!.leads).toBe(30);
  });
});

import { TRAFFIC_MONTHS, cacBySource } from './traffic';

describe('tráfego e CAC por origem', () => {
  it('soma do relatório: R$ 997,78 aquisição + R$ 659,42 recrutamento', () => {
    const a = TRAFFIC_MONTHS.reduce((s, t) => s + t.aquisicao, 0);
    const r = TRAFFIC_MONTHS.reduce((s, t) => s + t.recrutamento, 0);
    expect(Math.round(a * 100) / 100).toBe(997.78);
    expect(Math.round(r * 100) / 100).toBe(659.42);
  });
  it('lead pago vira aluno pelo telefone; aluno antigo não conta; orgânico separado', () => {
    const leads = [
      { created_at: '2026-09-10T12:00:00Z', source: 'lp_oportunidade', phone: '(11) 98888-1111', email: null },
      { created_at: '2026-09-11T12:00:00Z', source: 'lp_oportunidade', phone: '11977772222', email: null },
      { created_at: '2026-10-01T12:00:00Z', source: 'WhatsApp (IA)', phone: null, email: 'Ana@x.com' },
      { created_at: '2026-10-02T12:00:00Z', source: 'whatsapp_float', phone: '11966663333', email: null },
    ];
    const students = [
      { id: 'a', phone: '+55 11 98888-1111', email: null, is_test_account: false },
      { id: 'b', phone: '11977772222', email: null, is_test_account: false },
      { id: 'c', phone: null, email: 'ana@x.com', is_test_account: false },
    ];
    const payments = [
      { student_id: 'a', status: 'RECEIVED', payment_date: '2026-09-15', paid_at: null },
      { student_id: 'b', status: 'RECEIVED', payment_date: '2026-03-01', paid_at: null },
      { student_id: 'c', status: 'CONFIRMED', payment_date: '2026-10-05', paid_at: null },
    ];
    const r = cacBySource(leads, students, payments);
    expect(r.pago).toMatchObject({ leads: 2, alunos: 1, investimento: 997.78, cac: 997.78 });
    expect(r.organico).toEqual({ leads: 2, alunos: 1 });
    expect(r.geral.cac).toBe(498.89);
  });
});

import { mergeChunks } from './dreChunks';

describe('DRE em pedaços', () => {
  it('junta os pedaços em ordem, sem repetir mês nem alerta, e soma os totais', () => {
    const r = mergeChunks('2026-11', [
      { meses: [{ mes: '2026-10', resultado: 10, receita_bruta: 100 }, { mes: '2026-11', resultado: 20, receita_bruta: 200 }], alertas: [{ nivel: 'atencao', texto: 'Imposto não configurado' }] },
      { meses: [{ mes: '2026-08', resultado: 5, receita_bruta: 50 }, { mes: '2026-09', resultado: -1, receita_bruta: 60 }], alertas: [{ nivel: 'atencao', texto: 'Imposto não configurado' }] },
    ]);
    expect(r.meses.map(m => m.mes)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);
    expect(r.total.resultado).toBe(34);
    expect(r.total.receita_bruta).toBe(410);
    expect(r.alertas).toHaveLength(1);
  });
});
