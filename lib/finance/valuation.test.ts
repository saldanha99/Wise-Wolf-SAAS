import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS, mergeAssumptions, project, unitMetrics, valuate, type ValuationData } from './valuation';

const real: ValuationData = {
  receitaMensal: 8000, lucroMensal: 3600, alunosAtivos: 46, leadsPorDia: 1.6, conversao: 0.12, ticketMensal: 172, churnMensal: 0.045,
};

describe('métricas por aluno', () => {
  it('MRR, ARR, margem, vida média, LTV', () => {
    const m = unitMetrics(real, DEFAULT_ASSUMPTIONS);
    expect(m.arr).toBe(96000);
    expect(m.margemReal).toBe(0.45);
    expect(m.vidaMediaMeses).toBeCloseTo(22.22, 1);
    expect(m.ltv).toBeCloseTo(172 * 0.45 * 22.222, 0);
    expect(m.novosPorMes).toBeCloseTo(5.76, 2);
  });
  it('sem o valor do tráfego, CAC e LTV/CAC ficam vazios (não inventa)', () => {
    const m = unitMetrics(real, DEFAULT_ASSUMPTIONS);
    expect(m.cac).toBeNull();
    expect(m.ltvSobreCac).toBeNull();
    expect(m.payback).toBeNull();
  });
  it('com tráfego, CAC = tráfego / novos alunos', () => {
    const m = unitMetrics(real, { ...DEFAULT_ASSUMPTIONS, investimentoTrafegoMensal: 576 });
    expect(m.cac).toBe(100);
    expect(m.payback).toBeCloseTo(100 / (172 * 0.45), 2);
  });
  it('custos fora do sistema reduzem o lucro e a margem', () => {
    const m = unitMetrics(real, { ...DEFAULT_ASSUMPTIONS, custosForaDoSistemaMensal: 1600 });
    expect(m.lucroMensalAjustado).toBe(2000);
    expect(m.margemReal).toBe(0.25);
  });
});

describe('projeção e valor', () => {
  it('cenários em ordem: pessimista ≤ base ≤ otimista', () => {
    const p = valuate(real, DEFAULT_ASSUMPTIONS, 'pessimista').referencia;
    const b = valuate(real, DEFAULT_ASSUMPTIONS, 'base').referencia;
    const o = valuate(real, DEFAULT_ASSUMPTIONS, 'otimista').referencia;
    expect(p).toBeLessThan(b);
    expect(b).toBeLessThan(o);
  });
  it('sem leads nem conversão, os alunos só diminuem pelo churn', () => {
    const r = project({ ...real, leadsPorDia: 0 }, DEFAULT_ASSUMPTIONS, DEFAULT_ASSUMPTIONS.cenarios.base, 1);
    expect(r[0].alunosFim).toBe(Math.round(46 * Math.pow(1 - 0.045, 12)));
  });
  it('equilíbrio: entradas = saídas mantém os alunos', () => {
    const d = { ...real, alunosAtivos: 100, leadsPorDia: 1.5, conversao: 0.1, churnMensal: 0.045 };
    const s = { ...DEFAULT_ASSUMPTIONS.cenarios.base, crescimentoLeadsAno: 0 };
    expect(project(d, DEFAULT_ASSUMPTIONS, s, 1)[0].alunosFim).toBe(100);
  });
  it('múltiplos: ARR × múltiplo e lucro anual × múltiplo', () => {
    const v = valuate(real, DEFAULT_ASSUMPTIONS, 'base');
    expect(v.porReceita).toBe(96000 * 1.5);
    expect(v.porLucro).toBe(3600 * 12 * 3);
    expect(v.porFluxoDescontado).toBeGreaterThan(0);
    expect(v.projecao.map(p => p.ano)).toEqual([1, 2, 3, 4, 5]);
  });
  it('lucro negativo não gera valor negativo', () => {
    const v = valuate({ ...real, lucroMensal: -1000 }, DEFAULT_ASSUMPTIONS, 'base');
    expect(v.porLucro).toBe(0);
    expect(v.porFluxoDescontado).toBe(0);
  });
});

describe('premissas salvas', () => {
  it('campo inválido volta ao padrão e limites são respeitados', () => {
    const a = mergeAssumptions({ cenarios: { base: { multiploReceita: 'x', taxaDesconto: 9 } }, investimentoTrafegoMensal: 500 });
    expect(a.cenarios.base.multiploReceita).toBe(DEFAULT_ASSUMPTIONS.cenarios.base.multiploReceita);
    expect(a.cenarios.base.taxaDesconto).toBe(1);
    expect(a.investimentoTrafegoMensal).toBe(500);
    expect(mergeAssumptions(null)).toEqual(DEFAULT_ASSUMPTIONS);
  });
});

import { trafficOf, trafficOutsideSystem } from './traffic';
import { mergeChunks } from './dreChunks';

describe('tráfego lançado no financeiro não conta duas vezes', () => {
  it('mês com tráfego lançado sai da tabela fixa; sem lançamento, usa a tabela', () => {
    expect(trafficOutsideSystem('2026-10', 98.72)).toBeUndefined();
    expect(trafficOutsideSystem('2026-10', 0)).toEqual(trafficOf('2026-10'));
  });
  it('avisos mensais do extrato viram um aviso somado', () => {
    const aviso = (v: string) => ({ nivel: 'atencao' as const, texto: `R$ ${v} em faturas do Cartão Asaas e contas pagas pela conta Asaas ainda sem classificação: x` });
    const out = mergeChunks('2026-11', [
      { meses: [{ mes: '2026-10', a_classificar_asaas: 120.23, taxas_asaas_fonte: 'extrato' }], alertas: [aviso('120,23')] },
      { meses: [{ mes: '2026-11', a_classificar_asaas: 134.24, taxas_asaas_fonte: 'estimativa' }], alertas: [aviso('134,24')] },
    ]);
    expect(out.total.a_classificar_asaas).toBe(254.47);
    expect(out.alertas.filter(a => a.texto.includes('Cartão Asaas'))).toHaveLength(1);
    expect(out.alertas.some(a => a.texto.startsWith('1 mês(es) sem extrato'))).toBe(true);
  });
});
