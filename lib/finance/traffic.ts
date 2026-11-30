// Tráfego pago (dado real, fora do sistema) e CAC por origem.
//
// Fonte: relatório do agente Tráfego & GMN de 30/11/2026 (Meta Ads 2329665797529549,
// Google Ads 8543842702: R$ 0), arquivo /data/OpenBot/Shared/wisewolf/trafego-valuation-2026-11-30.md.
// Aquisição de alunos e recrutamento de professores separados: recrutamento NÃO é CAC
// de aluno (é custo de RH). Novembro vai até 28/11. Quando os custos passarem a ser
// lançados no sistema (custo avulso, conta 6.1.03), esta tabela sai.

export interface TrafficMonth { mes: string; aquisicao: number; recrutamento: number; leadsAquisicao: number | null }

export const TRAFFIC_SOURCE = 'Meta Ads (relatório Tráfego & GMN, 30/11/2026); Google Ads R$ 0';

export const TRAFFIC_MONTHS: TrafficMonth[] = [
  { mes: '2026-06', aquisicao: 34.19, recrutamento: 0, leadsAquisicao: null },
  { mes: '2026-07', aquisicao: 298.53, recrutamento: 93.51, leadsAquisicao: 46 },
  { mes: '2026-08', aquisicao: 112.04, recrutamento: 0, leadsAquisicao: null },
  { mes: '2026-09', aquisicao: 454.3, recrutamento: 183.91, leadsAquisicao: 58 },
  { mes: '2026-10', aquisicao: 98.72, recrutamento: 208.47, leadsAquisicao: 17 },
  { mes: '2026-11', aquisicao: 0, recrutamento: 173.53, leadsAquisicao: null },
];

export const trafficOf = (mes: string): TrafficMonth | undefined => TRAFFIC_MONTHS.find(t => t.mes === mes);

/**
 * Tráfego que ainda está FORA do sistema num mês. Mês com tráfego lançado no
 * financeiro (contas 6.1.04/6.1.05, `finance_traffic_cost_upsert`) já tem o
 * valor nas despesas do DRE: a tabela fixa não soma de novo.
 */
export const trafficOutsideSystem = (mes: string, lancado: number): TrafficMonth | undefined =>
  lancado > 0 ? undefined : trafficOf(mes);

/**
 * Origens que recebem o tráfego pago (as campanhas do Meta apontam para a LP
 * Oportunidade e a LP Home). PREMISSA: o resto é orgânico/indicação.
 */
export const PAID_SOURCES = ['lp_oportunidade', 'institutional_site_home'];

export interface LeadContact { created_at: string; source: string | null; phone: string | null; email: string | null }
export interface StudentContact { id: string; phone: string | null; email: string | null; is_test_account: boolean | null }
export interface PaymentLite { student_id: string | null; status: string; payment_date: string | null; paid_at: string | null }

const tail8 = (s: string | null) => { const d = (s ?? '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-8) : ''; };
const mail = (s: string | null) => (s ?? '').trim().toLowerCase();
const RECEIVED = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

export interface CacResult {
  desde: string;
  pago: { leads: number; alunos: number; investimento: number; cac: number | null };
  organico: { leads: number; alunos: number };
  geral: { leads: number; alunos: number; cac: number | null };
}

/**
 * Lead que virou pagante: mesmo telefone (8 últimos dígitos) ou e-mail de um aluno cujo
 * 1º pagamento recebido é no máximo 3 dias antes do lead ou depois dele.
 */
export function cacBySource(leads: LeadContact[], students: StudentContact[], payments: PaymentLite[], desde = '2026-06-01'): CacResult {
  const firstPay = new Map<string, string>();
  payments.forEach(p => {
    if (!p.student_id || !RECEIVED.has(p.status)) return;
    const d = (p.payment_date ?? p.paid_at ?? '').slice(0, 10);
    if (!d) return;
    const cur = firstPay.get(p.student_id);
    if (!cur || d < cur) firstPay.set(p.student_id, d);
  });
  const byPhone = new Map<string, string>();
  const byMail = new Map<string, string>();
  students.filter(s => !s.is_test_account && firstPay.has(s.id)).forEach(s => {
    const ph = tail8(s.phone); const em = mail(s.email);
    if (ph) byPhone.set(ph, s.id);
    if (em) byMail.set(em, s.id);
  });
  const converted = new Set<string>();
  const acc = { pago: { leads: 0, alunos: 0 }, organico: { leads: 0, alunos: 0 } };
  leads.filter(l => l.created_at.slice(0, 10) >= desde).sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach(l => {
    const grupo = PAID_SOURCES.includes((l.source ?? '').trim()) ? 'pago' : 'organico';
    acc[grupo].leads += 1;
    const sid = byPhone.get(tail8(l.phone)) ?? byMail.get(mail(l.email));
    if (!sid || converted.has(sid)) return;
    const fp = firstPay.get(sid)!;
    const leadDay = l.created_at.slice(0, 10);
    const minus3 = new Date(new Date(`${leadDay}T12:00:00Z`).getTime() - 3 * 86400000).toISOString().slice(0, 10);
    if (fp < minus3) return; // já era aluno antes do lead
    converted.add(sid);
    acc[grupo].alunos += 1;
  });
  const investimento = Math.round(TRAFFIC_MONTHS.filter(t => `${t.mes}-01` >= desde.slice(0, 8) + '01').reduce((a, t) => a + t.aquisicao, 0) * 100) / 100;
  const cac = (inv: number, n: number) => (n > 0 ? Math.round((inv / n) * 100) / 100 : null);
  const total = acc.pago.alunos + acc.organico.alunos;
  return {
    desde,
    pago: { ...acc.pago, investimento, cac: cac(investimento, acc.pago.alunos) },
    organico: acc.organico,
    geral: { leads: acc.pago.leads + acc.organico.leads, alunos: total, cac: cac(investimento, total) },
  };
}
