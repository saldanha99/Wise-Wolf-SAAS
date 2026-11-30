import { describe, expect, it } from 'vitest';
import { CATEGORIAS_EXTRATO, LIMITES_FUTUROS, categorizarSaida, competencias, conciliarRepasse, dasValorEstimado, faixaDe, parseCsv, parseExtrato, parseOfx, projetarLimite, relatorioMensal, resumoExtrato, saidasDoExtrato, situacaoDas, sugerirConta, vencimentoDas } from './mei';

describe('DAS do MEI', () => {
  it('valor pela regra 5% do salário mínimo + R$ 5 (2026 = R$ 86,05, igual ao PGMEI)', () => {
    expect(dasValorEstimado(2026)).toBe(86.05);
    expect(dasValorEstimado(2025)).toBe(80.9);
    expect(dasValorEstimado(2024)).toBe(75.6);
    expect(dasValorEstimado(2099)).toBeNull();
  });
  it('vencimento dia 20 do mês seguinte, fim de semana vai para segunda (nov/26 → 21/12, dez/26 → 20/01/27)', () => {
    expect(vencimentoDas('2026-11')).toBe('2026-12-21');
    expect(vencimentoDas('2026-12')).toBe('2027-01-20');
  });
  it('situação', () => {
    expect(situacaoDas({ status: 'A_VENCER', paid_on: null, due_date: '2026-12-21' }, '2026-11-30')).toBe('A_VENCER');
    expect(situacaoDas({ status: 'A_VENCER', paid_on: null, due_date: '2026-11-20' }, '2026-11-30')).toBe('EM_ABERTO');
    expect(situacaoDas({ status: 'A_CONFIRMAR', paid_on: null, due_date: '2025-01-20' }, '2026-11-30')).toBe('A_CONFIRMAR');
    expect(situacaoDas({ status: 'A_VENCER', paid_on: '2026-02-20', due_date: '2026-02-20' }, '2026-11-30')).toBe('PAGO');
  });
  it('competências desde a abertura (jul/2024)', () => {
    const c = competencias('2026-12');
    expect(c[0]).toBe('2024-07');
    expect(c[c.length - 1]).toBe('2026-12');
    expect(c).toHaveLength(30);
  });
});

describe('limite do MEI', () => {
  it('3 faixas', () => {
    expect(faixaDe(81000).id).toBe('DENTRO');
    expect(faixaDe(81000.01).id).toBe('ATE_20');
    expect(faixaDe(97200).id).toBe('ATE_20');
    expect(faixaDe(97200.01).id).toBe('ACIMA_20');
  });
  it('projeção com o que falta receber até dezembro', () => {
    const p = projetarLimite(77646.13, 9643);
    expect(p.projetado).toBe(87289.13);
    expect(p.faixa.id).toBe('ATE_20');
    expect(p.folgaAteLimite).toBeCloseTo(-6289.13, 2);
    expect(p.folgaAte20).toBeCloseTo(9910.87, 2);
  });
});

describe('relatório mensal de receitas brutas', () => {
  it('serviço com e sem nota somam o total; comércio e indústria zerados', () => {
    expect(relatorioMensal('2026-11', 7900.2, 1000)).toEqual({ competencia: '2026-11', servicosComNota: 1000, servicosSemNota: 6900.2, totalServicos: 7900.2, totalGeral: 7900.2 });
    expect(relatorioMensal('2026-11', 100, 500).servicosComNota).toBe(100);
  });
});

describe('extrato bancário', () => {
  it('OFX: data, valor, descrição e FITID', () => {
    const ofx = `<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105000000[-3:BRT]<TRNAMT>-173.53<FITID>abc1<MEMO>Facebook Ads</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261106<TRNAMT>187.00<FITID>abc2<MEMO>Pix recebido</STMTTRN></BANKTRANLIST></OFX>`;
    const l = parseOfx(ofx);
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ ref: 'ofx:abc1', data: '2026-11-05', valor: -173.53, descricao: 'Facebook Ads' });
  });
  it('CSV do Nubank PJ e CSV com ponto e vírgula e vírgula decimal', () => {
    const nu = 'Data,Valor,Identificador,Descrição\n05/11/2026,-110.00,id-1,"Pagamento de boleto - Anthropic, PBC"\n06/11/2026,187.00,id-2,Transferência recebida';
    const a = parseCsv(nu);
    expect(a[0]).toMatchObject({ ref: 'csv:id-1', data: '2026-11-05', valor: -110, descricao: 'Pagamento de boleto - Anthropic, PBC' });
    const br = 'data;histórico;valor\n2026-11-10;DAS MEI;-86,05\n2026-11-11;Contador Silva;-1.200,50';
    const b = parseExtrato('extrato.csv', br);
    expect(b.map(x => x.valor)).toEqual([-86.05, -1200.5]);
  });
  it('só saídas, sem repetir, com conta sugerida', () => {
    const s = saidasDoExtrato([
      { ref: 'x1', data: '2026-11-05', descricao: 'Meta Ads', valor: -100 },
      { ref: 'x1', data: '2026-11-05', descricao: 'Meta Ads', valor: -100 },
      { ref: 'x2', data: '2026-11-06', descricao: 'Pix recebido', valor: 187 },
      { ref: 'x3', data: '2026-11-07', descricao: 'DAS Simples Nacional', valor: -86.05 },
    ]);
    expect(s.map(x => [x.ref, x.valor, x.conta])).toEqual([['x1', 100, '6.1.03'], ['x3', 86.05, '4.1.01']]);
    expect(sugerirConta('OpenAI LLC')).toBe('6.2.01');
    expect(sugerirConta('Hostinger VPS')).toBe('6.2.02');
    expect(sugerirConta('Padaria')).toBe('6.3.01');
  });
});

describe('extrato real do Nubank PJ (categorias fora do DRE)', () => {
  const profs = ['Mateus Ebenezer da Silva Santos', 'Lais Sampaio Conde', 'Flávio Henrique Dias Romão'];
  it('investimento, fatura, sócios, professor, pessoal e imposto', () => {
    const c = (d: string) => categorizarSaida(d, profs).categoria;
    expect(c('Aplicação RDB')).toBe('INVESTIMENTO');
    expect(c('Pagamento de fatura')).toBe('FATURA_CARTAO');
    expect(c('Transferência enviada pelo Pix - 55.806.029 Debora Alves Fernandes - 55.806.029/0001-57 - NU PAGAMENTOS')).toBe('SOCIOS');
    expect(c('Transferência enviada pelo Pix - VINICIUS SALDANHA ROSARIO - •••.000.000-•• - BANCO')).toBe('SOCIOS');
    expect(c('Transferência enviada pelo Pix - MATEUS EBENEZER DA S SANTOS - •••.000.000-•• - BANCO')).toBe('REPASSE_PROFESSOR');
    expect(c('Transferência enviada pelo Pix - FLAVIO HENRIQUE DIAS ROMAO - •••')).toBe('REPASSE_PROFESSOR');
    expect(c('Transferência enviada pelo Pix - IGREJA ASSEMBLEIA DE DEUS')).toBe('PESSOAL');
    expect(c('Pagamento de boleto efetuado - SAAE JACAREI')).toBe('PESSOAL');
    expect(c('Transferência enviada pelo Pix - EDP SP - 00.000.000/0001-00')).toBe('PESSOAL');
    expect(c('Pagamento de boleto efetuado - DAS-SIMPLES NACIONAL')).toBe('4.1.01');
    expect(c('Transferência enviada pelo Pix - RECEITA FEDERAL')).toBe('4.1.01');
    expect(c('Transferência enviada pelo Pix - FULANO DE TAL')).toBe('A_CLASSIFICAR');
  });
  it('fora do DRE não tem conta; resumo por categoria; conciliação com o fechamento', () => {
    const s = saidasDoExtrato([
      { ref: 'a', data: '2026-09-05', descricao: 'Transferência enviada pelo Pix - LAIS SAMPAIO CONDE - x', valor: -560 },
      { ref: 'b', data: '2026-09-06', descricao: 'Aplicação RDB', valor: -100 },
      { ref: 'c', data: '2026-09-07', descricao: 'Aplicação RDB', valor: -50 },
    ], profs);
    expect(s.find(x => x.ref === 'b')?.conta).toBe('');
    expect(resumoExtrato(s)).toEqual([{ categoria: 'REPASSE_PROFESSOR', qtd: 1, total: 560 }, { categoria: 'INVESTIMENTO', qtd: 2, total: 150 }]);
    const f = conciliarRepasse('Lais Sampaio Conde', 560, [{ teacher_name: 'Laís Sampaio Conde', month_year: '2026-08', total_amount: 560, paid: true }]);
    expect(f?.month_year).toBe('2026-08');
    expect(conciliarRepasse('Lais Sampaio Conde', 561, [{ teacher_name: 'Lais Sampaio Conde', month_year: '2026-08', total_amount: 560, paid: true }])).toBeNull();
    expect(CATEGORIAS_EXTRATO.PESSOAL.noDre).toBe(false);
    expect(LIMITES_FUTUROS[2027]).toBe(110000);
  });
});

describe('professor com grafia diferente no banco', () => {
  it('Gonçaves (cadastro) × Gonçalves (banco)', () => {
    expect(categorizarSaida('Transferência enviada pelo Pix - Maycon Guilherme Faria Gonçalves - x', ['Maycon Guilherme Faria Gonçaves']).categoria).toBe('REPASSE_PROFESSOR');
    expect(categorizarSaida('Transferência enviada pelo Pix - Maycon Souza - x', ['Maycon Guilherme Faria Gonçaves']).categoria).toBe('A_CLASSIFICAR');
  });
});
