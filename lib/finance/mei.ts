// Contabilidade do MEI da Wise Wolf (pedido do Vinícius, 30/11/2026). Regra pura,
// testada em `mei.test.ts`. Nada aqui emite ou paga DAS; tudo que é regra legal vem com
// a fonte e o aviso "conferir com contador".

export const MEI = {
  cnpj: '55.806.029/0001-57',
  nome: '55.806.029 DEBORA ALVES FERNANDES',
  cnae: '8599-6/99',
  municipio: 'Santa Isabel/SP',
  aberturaMei: '2024-07-04',
  pgmeiUrl: 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao',
  dasnUrl: 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao',
} as const;

export const FONTES = {
  lc123: 'Lei Complementar 123/2006, art. 18-A (limite e desenquadramento do MEI) — planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm',
  portal: 'Portal do Empreendedor (gov.br/empresas-e-negocios/pt-br/empreendedor) — DAS, Relatório Mensal de Receitas Brutas e DASN-SIMEI',
} as const;

/** Salário mínimo nacional por ano (base do INSS do DAS). Conferir a cada janeiro. */
export const SALARIO_MINIMO: Record<number, number> = { 2024: 1412, 2025: 1518, 2026: 1621 };

/**
 * DAS do MEI de serviços = INSS (5% do salário mínimo) + ISS (R$ 5,00). Fonte: Portal do
 * Empreendedor. 2026: 5% × 1.621 + 5 = R$ 86,05, igual ao PGMEI conferido em 30/11/2026.
 */
export function dasValorEstimado(ano: number): number | null {
  const sm = SALARIO_MINIMO[ano];
  return sm ? Math.round((sm * 0.05 + 5) * 100) / 100 : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Vencimento: dia 20 do mês seguinte; sábado/domingo vai para a segunda (feriado não é tratado: conferir no PGMEI). */
export function vencimentoDas(competencia: string): string {
  const [y, m] = competencia.split('-').map(Number);
  const d = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 20));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export type DasStatus = 'PAGO' | 'A_VENCER' | 'EM_ABERTO' | 'A_CONFIRMAR';

export interface DasRow { competence_month: string; amount: number; due_date: string; status: DasStatus; paid_on: string | null }

/** Situação na tela: pago, a confirmar (2024–2025), a vencer ou em aberto (venceu sem baixa). */
export function situacaoDas(row: Pick<DasRow, 'status' | 'paid_on' | 'due_date'>, hoje: string): DasStatus {
  if (row.paid_on || row.status === 'PAGO') return 'PAGO';
  if (row.status === 'A_CONFIRMAR') return 'A_CONFIRMAR';
  return row.due_date >= hoje ? 'A_VENCER' : 'EM_ABERTO';
}

/** Competências desde a abertura do MEI até `ate` (AAAA-MM). */
export function competencias(ate: string, desde = MEI.aberturaMei.slice(0, 7)): string[] {
  const out: string[] = [];
  let [y, m] = desde.split('-').map(Number);
  while (`${y}-${pad(m)}` <= ate) { out.push(`${y}-${pad(m)}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}

// --- limite anual --------------------------------------------------------------

export const LIMITE_MEI = 81000;

export interface FaixaLimite { id: 'DENTRO' | 'ATE_20' | 'ACIMA_20'; titulo: string; consequencia: string; fonte: string }

export const FAIXAS: FaixaLimite[] = [
  { id: 'DENTRO', titulo: `Até R$ 81.000,00 no ano`, fonte: 'LC 123/2006, art. 18-A, §1º',
    consequencia: 'Continua MEI. Segue o DAS mensal fixo e a DASN-SIMEI até 31 de maio do ano seguinte.' },
  { id: 'ATE_20', titulo: 'Acima de R$ 81.000,00 e até 20% a mais (R$ 97.200,00)', fonte: 'LC 123/2006, art. 18-A, §7º, III',
    consequencia: 'Sai do MEI a partir de 1º de janeiro do ano seguinte e passa a ser microempresa no Simples Nacional. O valor que passou do limite é tributado em DAS complementar (informado na DASN-SIMEI). Conferir com contador.' },
  { id: 'ACIMA_20', titulo: 'Mais de 20% acima (acima de R$ 97.200,00)', fonte: 'LC 123/2006, art. 18-A, §7º, IV',
    consequencia: 'Desenquadramento retroativo a 1º de janeiro do ano em que passou do limite: o ano inteiro é recalculado como microempresa no Simples Nacional, com os tributos sobre toda a receita. Conferir com contador.' },
];

export function faixaDe(receitaAno: number): FaixaLimite {
  if (receitaAno <= LIMITE_MEI) return FAIXAS[0];
  if (receitaAno <= LIMITE_MEI * 1.2) return FAIXAS[1];
  return FAIXAS[2];
}

export interface ProjecaoLimite { acumulado: number; aReceber: number; projetado: number; pctLimite: number; faixa: FaixaLimite; folgaAteLimite: number; folgaAte20: number }

export function projetarLimite(acumulado: number, aReceberAteDezembro: number): ProjecaoLimite {
  const projetado = Math.round((acumulado + aReceberAteDezembro) * 100) / 100;
  return {
    acumulado, aReceber: aReceberAteDezembro, projetado,
    pctLimite: Math.round((projetado / LIMITE_MEI) * 1000) / 10,
    faixa: faixaDe(projetado),
    folgaAteLimite: Math.round((LIMITE_MEI - projetado) * 100) / 100,
    folgaAte20: Math.round((LIMITE_MEI * 1.2 - projetado) * 100) / 100,
  };
}

// --- Relatório Mensal de Receitas Brutas (modelo do Portal do Empreendedor) ----

export interface RelatorioMensal {
  competencia: string;
  servicosComNota: number;
  servicosSemNota: number;
  totalServicos: number;
  totalGeral: number;
}

/** Escola presta serviço: comércio e indústria ficam zerados. Quanto teve nota fiscal é informado pela direção. */
export function relatorioMensal(competencia: string, receita: number, comNota = 0): RelatorioMensal {
  const r = Math.round(receita * 100) / 100;
  const com = Math.min(Math.max(0, Math.round(comNota * 100) / 100), r);
  return { competencia, servicosComNota: com, servicosSemNota: Math.round((r - com) * 100) / 100, totalServicos: r, totalGeral: r };
}

// --- extrato bancário (OFX / CSV do Nubank PJ) ----------------------------------

export interface LinhaExtrato { ref: string; data: string; descricao: string; valor: number }

function hash(s: string): string { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

export function parseOfx(text: string): LinhaExtrato[] {
  const out: LinhaExtrato[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const tag = (b: string, t: string) => (b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1] ?? '').trim();
  blocks.forEach(b => {
    const dt = tag(b, 'DTPOSTED');
    const valor = Number(tag(b, 'TRNAMT').replace(',', '.'));
    if (!dt || !Number.isFinite(valor)) return;
    const data = `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`;
    const descricao = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).join(' — ') || 'Lançamento';
    const fitid = tag(b, 'FITID');
    out.push({ ref: `ofx:${fitid || hash(`${data}|${valor}|${descricao}`)}`, data, descricao, valor });
  });
  return out;
}

function splitCsv(line: string, sep: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

const toIsoDate = (s: string) => {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const toNumber = (s: string) => {
  const t = s.replace(/[R$\s]/g, '');
  const n = t.includes(',') && t.lastIndexOf(',') > t.lastIndexOf('.') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t.replace(/,/g, ''));
  return n;
};

/** CSV do Nubank PJ (Data, Valor, Identificador, Descrição) ou parecido: acha as colunas pelo cabeçalho. */
export function parseCsv(text: string): LinhaExtrato[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const head = splitCsv(lines[0], sep).map(h => h.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const col = (...names: string[]) => head.findIndex(h => names.some(n => h.includes(n)));
  const iData = col('data', 'date'); const iValor = col('valor', 'amount', 'quantia'); const iId = col('identificador', 'id');
  const iDesc = col('descricao', 'description', 'historico', 'title');
  if (iData < 0 || iValor < 0) return [];
  return lines.slice(1).map(l => splitCsv(l, sep)).map(c => {
    const data = toIsoDate(c[iData] ?? ''); const valor = toNumber(c[iValor] ?? '');
    const descricao = (iDesc >= 0 ? c[iDesc] : '') || 'Lançamento';
    const id = iId >= 0 ? c[iId] : '';
    return { ref: `csv:${id || hash(`${data}|${valor}|${descricao}`)}`, data, descricao, valor };
  }).filter(l => l.data && Number.isFinite(l.valor));
}

export function parseExtrato(nome: string, text: string): LinhaExtrato[] {
  return /<OFX>|<STMTTRN>/i.test(text) || /\.ofx$/i.test(nome) ? parseOfx(text) : parseCsv(text);
}

/** Conta do DRE sugerida pela descrição (a direção confirma linha a linha). */
const REGRAS: [RegExp, string][] = [
  [/\b(das|pgmei|simples nacional|receita federal|darf|iss\b|inss)/i, '4.1.01'],
  [/(facebook|meta ?ads|meta platforms|google ?ads|instagram|tiktok|linkedin ads)/i, '6.1.03'],
  [/(openai|anthropic|claude|chatgpt|gamma|resend|github|notion|canva|zoom|google ?(workspace|cloud|gsuite)|microsoft|adobe|figma|supabase|vercel|cloudflare|elevenlabs|deepgram|groq)/i, '6.2.01'],
  [/(hostinger|contabo|hetzner|digitalocean|aws|amazon web|vps|servidor|vivo|claro|tim\b|oi\b|internet|registro\.br|dominio)/i, '6.2.02'],
  [/(contador|contabil|contabilidade|tarifa|anuidade|cartorio|honorario)/i, '6.3.01'],
];

export function sugerirConta(descricao: string): string {
  for (const [re, conta] of REGRAS) if (re.test(descricao)) return conta;
  return '6.3.01';
}

/** Só as saídas entram como custo; o sinal vem do banco (negativo = saída). */
export function saidasDoExtrato(linhas: LinhaExtrato[]): (LinhaExtrato & { conta: string })[] {
  const vistos = new Set<string>();
  return linhas.filter(l => l.valor < 0 && !vistos.has(l.ref) && (vistos.add(l.ref), true))
    .map(l => ({ ...l, valor: Math.abs(l.valor), conta: sugerirConta(l.descricao) }));
}
