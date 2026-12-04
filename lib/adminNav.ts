import type { ElementType } from 'react';
import {
  LayoutDashboard, CalendarClock, GraduationCap, Users, DollarSign, FileBarChart,
  ShieldAlert, Zap, CalendarOff, Mic, Book, Target, Brain, Globe, Gift, Settings,
  MessageCircle, Radio,
} from 'lucide-react';

/**
 * Navegação do diretor — FONTE ÚNICA do menu e das abas.
 *
 * O menu tinha 37 itens em 7 seções (o do MotoFix, referência do projeto, tem
 * 16 em 4). Pior: `verify-rooms` e `coverage` (seção Aulas) estavam no meio do
 * bloco Financeiro, e como o cabeçalho de seção só compara com o item ANTERIOR,
 * a tela mostrava "Financeiro", depois "Aulas", depois "Financeiro" de novo.
 * `ai-costs` não tinha seção nenhuma. Não era só sensação de bagunça — era isso.
 *
 * Aqui cada entrada do menu é um GRUPO com abas. Duas garantias:
 *   1. As telas operacionais continuam acessíveis; a configuração avançada
 *      duplicada foi incorporada à Central da Escola.
 *   2. Nenhum link direto quebra. `DirectorPendingCenter`, os "Ver todos" e a
 *      allowlist de abas navegam por id; o id continua valendo e agora abre a
 *      tela já com o grupo certo em volta.
 *
 * ⚠️ Ao adicionar tela nova: inclua o id AQUI (como grupo ou como aba) e em
 * `allowedAdminTabs` no App.tsx. Fora daqui, ela não aparece no menu.
 */

export interface NavTab {
  id: string;
  label: string;
  /** Chave em pendingCounts — mostra contador na aba e no item do menu. */
  badgeKey?: string;
}

export interface NavGroup {
  /** Id da aba que abre ao clicar no menu (é sempre a primeira aba). */
  id: string;
  label: string;
  icon: ElementType;
  section: string;
  /** Uso diário: ganha lugar na barra inferior do celular. */
  primary?: boolean;
  badgeKey?: string;
  /** Vazio = tela única, sem abas. */
  tabs: NavTab[];
}

export const ADMIN_NAV: NavGroup[] = [
  // ── Dia a dia ─────────────────────────────────────────────────────────────
  { id: 'dashboard', label: 'Início', icon: LayoutDashboard, section: 'Dia a dia', primary: true, tabs: [] },
  { id: 'schedule_explorer', label: 'Mapa de Aulas', icon: CalendarClock, section: 'Dia a dia', primary: true, tabs: [] },
  // As aulas de hoje com o link de cada uma; a direção entra pela conta central.
  { id: 'live-lessons', label: 'Ao vivo', icon: Radio, section: 'Dia a dia', tabs: [] },
  {
    id: 'students', label: 'Alunos', icon: GraduationCap, section: 'Dia a dia', primary: true,
    tabs: [
      { id: 'students', label: 'Lista de alunos' },
      { id: 'student-insights', label: 'Painel de risco' },
    ],
  },
  {
    id: 'teachers', label: 'Professores', icon: Users, section: 'Dia a dia', badgeKey: 'acolhimento',
    tabs: [
      { id: 'teachers', label: 'Lista' },
      { id: 'teacher-insights', label: 'Scorecard' },
      { id: 'approvals', label: 'Acolhimento', badgeKey: 'acolhimento' },
      { id: 'recruiting', label: 'Recrutamento' },
      { id: 'hr', label: 'RH' },
    ],
  },

  // ── Financeiro ────────────────────────────────────────────────────────────
  // Eram 8 itens de menu. Oito entradas para uma coisa só é o que fazia a seção
  // parecer interminável — viraram duas, separadas pelo que se faz nelas:
  // movimentar dinheiro x entender o resultado.
  {
    id: 'student-payments', label: 'Dinheiro', icon: DollarSign, section: 'Financeiro', primary: true,
    tabs: [
      { id: 'student-payments', label: 'Mensalidades' },
      { id: 'payments', label: 'Repasse a profs' },
      { id: 'manual-lessons', label: 'Baixa manual de aulas' },
      { id: 'financial', label: 'Lançamentos' },
      { id: 'reconciliation', label: 'Reconciliação' },
    ],
  },
  {
    id: 'dre', label: 'Relatórios', icon: FileBarChart, section: 'Financeiro',
    tabs: [
      { id: 'dre', label: 'Resultado (DRE)' },
      { id: 'balancete', label: 'Balancete por prof' },
      { id: 'payroll-reconciliation', label: 'Caixinha × folha' },
      { id: 'cashflow', label: 'Fluxo de caixa' },
      { id: 'margin', label: 'Custo e margem' },
      { id: 'unit-economics', label: 'Margem por plano' },
      { id: 'pricing', label: 'Preços e equilíbrio' },
      { id: 'cashflow-projection', label: 'Caixa projetado' },
      { id: 'dre-12m', label: 'DRE 12 meses' },
      { id: 'finance-accounts', label: 'Contas a pagar e receber' },
      { id: 'valuation', label: 'Valor da empresa' },
      { id: 'mei-accounting', label: 'Contabilidade MEI' },
      { id: 'ai-costs', label: 'Custo de IA' },
    ],
  },

  // ── Aulas ─────────────────────────────────────────────────────────────────
  { id: 'lesson-quality', label: 'Qualidade das aulas', icon: ShieldAlert, section: 'Aulas', tabs: [
    { id: 'lesson-quality', label: 'Acompanhamento' },
    { id: 'lesson-history', label: 'Histórico de aulas' },
    { id: 'schedule-requests', label: 'Aceites de horário' },
    { id: 'quality-contacts', label: 'Contatos verificados' },
    { id: 'lesson-sessions', label: 'Salas e continuidade', badgeKey: 'resumos_para_revisar' },
    { id: 'recording-consents', label: 'Autorizações de registro' },
    { id: 'google-meet', label: 'Conta central Google' },
  ] },
  { id: 'attendance-disputes', label: 'Verificar Presença', icon: ShieldAlert, section: 'Aulas', badgeKey: 'presenca', tabs: [] },
  {
    id: 'trials', label: 'Experimentais e Treinos', icon: Zap, section: 'Aulas', badgeKey: 'trials',
    tabs: [
      { id: 'trials', label: 'Agendar' },
      { id: 'trial-settlement', label: 'Liquidar', badgeKey: 'trials' },
      { id: 'training', label: 'Treinamentos' },
    ],
  },
  {
    // Reposição entrou aqui porque o diretor não tinha NENHUMA porta para ela:
    // a aba 'reschedules' só existia no menu do professor, então o passivo de
    // 102 reposições sem data (a mais antiga de 04/03/2026) não tinha dono nem
    // contador. Sem esta entrada, o link da Central de Pendências cairia na
    // allowlist e voltaria para o dashboard.
    id: 'coverage', label: 'Cobertura e Reposições', icon: CalendarOff, section: 'Aulas', badgeKey: 'reposicoes',
    tabs: [
      { id: 'coverage', label: 'Cobertura de profs' },
      { id: 'reschedules', label: 'Reposições', badgeKey: 'reposicoes' },
      { id: 'temporary-assignments', label: 'Atribuição temporária' },
      { id: 'lesson-advances', label: 'Antecipações' },
      { id: 'verify-rooms', label: 'Verificar salas' },
    ],
  },
  { id: 'oral-tests', label: 'Testes Orais', icon: Mic, section: 'Aulas', tabs: [] },

  // ── Pedagógico ────────────────────────────────────────────────────────────
  {
    id: 'pedagogical', label: 'Biblioteca', icon: Book, section: 'Pedagógico', badgeKey: 'materiais',
    tabs: [
      { id: 'pedagogical', label: 'Materiais' },
      { id: 'material-approvals', label: 'Aprovar', badgeKey: 'materiais' },
    ],
  },
  {
    id: 'learning_paths_builder', label: 'Trilhas', icon: Target, section: 'Pedagógico',
    tabs: [
      { id: 'learning_paths_builder', label: 'Trilhas' },
      { id: 'class_skills', label: 'Skills da turma' },
    ],
  },
  { id: 'wolfie-lab', label: 'Wolfie Lab', icon: Brain, section: 'Pedagógico', tabs: [] },

  // ── Comunicação ──────────────────────────────────────────────────────────
  {
    id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, section: 'Comunicação', badgeKey: 'whatsapp_unread',
    tabs: [
      { id: 'whatsapp', label: 'Conversas', badgeKey: 'whatsapp_unread' },
      { id: 'desk-team', label: 'Equipe' },
      { id: 'desk-report', label: 'Produção' },
      { id: 'automation', label: 'Conexão' },
      { id: 'automations', label: 'Disparos' },
    ],
  },

  // ── Crescimento ───────────────────────────────────────────────────────────
  {
    id: 'crm', label: 'CRM & Funil', icon: Users, section: 'Crescimento',
    tabs: [
      { id: 'crm', label: 'Funil' },
      { id: 'desk-agenda', label: 'Agenda' },
    ],
  },
  { id: 'marketing', label: 'Site & Vendas', icon: Globe, section: 'Crescimento', tabs: [] },
  {
    id: 'referral-admin', label: 'Indicações', icon: Gift, section: 'Crescimento',
    tabs: [
      { id: 'referral-admin', label: 'Programa' },
      { id: 'vendors-mgmt', label: 'Afiliados' },
    ],
  },

  // ── Configurações ─────────────────────────────────────────────────────────
  {
    id: 'settings_school', label: 'Configurações', icon: Settings, section: 'Configurações', badgeKey: 'termos_para_assinar',
    tabs: [
      { id: 'settings_school', label: 'Central da escola' },
      { id: 'contracts', label: 'Contratos', badgeKey: 'termos_para_assinar' },
      { id: 'admin_workflows', label: 'Workflows' },
    ],
  },
];

/** Grupo a que um id pertence — usado para desenhar as abas em volta da tela. */
export const groupForTab = (tabId: string): NavGroup | undefined =>
  ADMIN_NAV.find(g => g.id === tabId || g.tabs.some(t => t.id === tabId));

/** Todo id navegável do diretor (grupos + abas), sem repetição. */
export const ALL_ADMIN_TAB_IDS: string[] = Array.from(new Set(
  ADMIN_NAV.flatMap(g => [g.id, ...g.tabs.map(t => t.id)]),
));
