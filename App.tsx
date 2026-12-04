import TeacherHistoryAccess from './components/TeacherHistoryAccess';
import LessonHistoryPanel from './components/LessonHistoryPanel';
import LessonTranscripts from './components/LessonTranscripts';
import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from './lib/supabase';
import { MOCK_TENANTS, MOCK_STUDENTS_LIST, PROFILE_SAFE_COLS } from './constants';
import { groupForTab, ALL_ADMIN_TAB_IDS } from './lib/adminNav';
import { fetchPendingLessons } from './lib/pendingLessons';
import { calculateDaysWithoutAbsence } from './lib/teacherManagement';
import ScreenTabs from './components/ScreenTabs';
import { TourRole } from './lib/tours';

const GuidedTour = lazy(() => import('./components/tour/GuidedTour'));
const TeacherGoogleConnectionGate = lazy(() => import('./components/TeacherGoogleConnectionGate'));
const TeacherStudentTermsGate = lazy(() => import('./components/TeacherStudentTermsGate'));
const TeacherContractGate = lazy(() => import('./components/TeacherContractGate'));
const NationalHolidayNotice = lazy(() => import('./components/NationalHolidayNotice'));
const FinanceNumberNotice = lazy(() => import('./components/FinanceNumberNotice'));
const PlatformNotice = lazy(() => import('./components/PlatformNotice'));
/** Papéis com roteiro de tour. Fora daqui, o botão nem aparece. */
const TOUR_ROLES: string[] = ['SCHOOL_ADMIN', 'TEACHER', 'STUDENT'];
import {
  UserRole,
  Tenant,
  TenantMembershipOption,
  User,
  Teacher,
  Reschedule,
} from './types';
import { Menu, X, Sun, Moon, Bell, Search, User as UserIcon, Shield, LogOut, Loader2, PanelLeft, PanelTop } from 'lucide-react';
import { resolveTenantFromHostname, getTenantPublicUrl, ResolvedTenant } from './lib/tenant-resolver';
import { loadAppUser } from './lib/auth-user';
import { applyTenantBranding, applyWhiteLabelAccent, resetTenantBranding } from './lib/tenant-branding';
import { brandText, setSchoolName, setTutorName } from './lib/tutorBrand';
import { isStaleClientError, reloadStaleClient } from './lib/staleClient';
import { studentBillingDestination } from './lib/studentBillingNavigation';
import { useStudentDossierLink } from './lib/studentDossierLink';
import { documentTitleFor, PLATFORM_NAME } from './lib/platformBrand';

// Lazy Load Components
const TeacherDashboard = lazy(() => import('./components/TeacherDashboard'));
const LessonLauncher = lazy(() => import('./components/LessonLauncher'));
const StudentsList = lazy(() => import('./components/StudentsList'));
const AvailabilityHeatmap = lazy(() => import('./components/AvailabilityHeatmap'));
const FinancialReport = lazy(() => import('./components/FinancialReport'));
const SuperAdminDashboard = lazy(() => import('./components/SuperAdminDashboard'));
const SuperAdminMetrics = lazy(() => import('./components/SuperAdminMetrics'));
const PendingLessons = lazy(() => import('./components/PendingLessons'));
const TeacherAvailabilityEditor = lazy(() => import('./components/TeacherAvailabilityEditor'));
const TeacherScheduleExplorer = lazy(() => import('./components/TeacherScheduleExplorer'));
const LessonAdvancesManager = lazy(() => import('./components/LessonAdvancesManager'));
const TemporaryAssignmentsPanel = lazy(() => import('./components/TemporaryAssignmentsPanel'));
const ManualLessonEntriesPanel = lazy(() => import('./components/ManualLessonEntriesPanel'));
const SchoolAdminDashboard = lazy(() => import('./components/SchoolAdminDashboard'));
const PedagogicalConfig = lazy(() => import('./components/PedagogicalConfig'));
const LearningPathsBuilder = lazy(() => import('./components/LearningPathsBuilder'));
const ClassSkillsDashboard = lazy(() => import('./components/ClassSkillsDashboard'));
const TeacherMessageSettings = lazy(() => import('./components/TeacherMessageSettings'));
const TenantSettings = lazy(() => import('./components/TenantSettings'));
const StudentBilling = lazy(() => import('./components/StudentBilling'));
const TeacherInvoices = lazy(() => import('./components/TeacherInvoices'));
const TeacherPayments = lazy(() => import('./components/TeacherPayments'));
const LessonPlannerAI = lazy(() => import('./components/LessonPlannerAI'));
const StudentDashboard = lazy(() => import('./components/StudentDashboard'));
const StudentPracticeHub = lazy(() => import('./components/StudentPracticeHub'));
const StudentSchedule = lazy(() => import('./components/StudentSchedule'));
const StudentLessonRecords = lazy(() => import('./components/StudentLessonRecords'));
const EvolutionView = lazy(() => import('./components/EvolutionView'));
const TeacherProfile = lazy(() => import('./components/TeacherProfile'));
const TeacherReschedules = lazy(() => import('./components/TeacherReschedules'));
const TeacherManagement = lazy(() => import('./components/TeacherManagement'));
const OralTestsPanel = lazy(() => import('./components/OralTestsPanel'));
const MeetingLinksView = lazy(() => import('./components/MeetingLinksView'));
const LiveLessonsBoard = lazy(() => import('./components/lessonLinks/LiveLessonsBoard'));
const LessonStartingSoon = lazy(() => import('./components/lessonLinks/LessonStartingSoon'));
const LessonPlanSuggestion = lazy(() => import('./components/lessonLinks/LessonPlanSuggestion'));
const TeacherFinancials = lazy(() => import('./components/TeacherFinancials'));
const AttendanceDisputes = lazy(() => import('./components/AttendanceDisputes'));
const TrialTrainingSettlement = lazy(() => import('./components/TrialTrainingSettlement'));
const TeacherStudentTerms = lazy(() => import('./components/TeacherStudentTerms'));
const ContractManagement = lazy(() => import('./components/ContractManagement'));
const AdminPaymentsList = lazy(() => import('./components/AdminPaymentsList'));
const StudentInsightsBoard = lazy(() => import('./components/StudentInsightsBoard'));
const TeacherInsightsBoard = lazy(() => import('./components/TeacherInsightsBoard'));
const VendorManagement = lazy(() => import('./components/VendorManagement'));
const ReferralAdmin = lazy(() => import('./components/ReferralAdmin'));
const CashflowPanel = lazy(() => import('./components/CashflowPanel'));
const PayrollReconciliationPanel = lazy(() => import('./components/PayrollReconciliationPanel'));
const DreGerencialPanel = lazy(() => import('./components/DreGerencialPanel'));
const BalanceteProfessores = lazy(() => import('./components/BalanceteProfessores'));
const FinancialReconciliation = lazy(() => import('./components/FinancialReconciliation'));
const DirectorMarginPanel = lazy(() => import('./components/DirectorMarginPanel'));
const CoveragePanel = lazy(() => import('./components/CoveragePanel'));
const AiCostPanel = lazy(() => import('./components/AiCostPanel'));
const UnitEconomicsPanel = lazy(() => import('./components/finance/UnitEconomicsPanel'));
const PricingPanel = lazy(() => import('./components/finance/PricingPanel'));
const CashflowProjectionPanel = lazy(() => import('./components/finance/CashflowProjectionPanel'));
const DreAnualPanel = lazy(() => import('./components/finance/DreAnualPanel'));
const ContasPanel = lazy(() => import('./components/finance/ContasPanel'));
const ValuationPanel = lazy(() => import('./components/finance/ValuationPanel'));
const MeiPanel = lazy(() => import('./components/finance/MeiPanel'));
const MeetingLinkVerifier = lazy(() => import('./components/MeetingLinkVerifier'));
const AutomationPanel = lazy(() => import('./components/AutomationPanel'));
const MaterialApprovals = lazy(() => import('./components/MaterialApprovals'));
const StudentMaterials = lazy(() => import('./components/StudentMaterials'));
const StudentPedagogicalView = lazy(() => import('./components/StudentPedagogicalView'));
const WhatsappConfig = lazy(() => import('./components/WhatsappConfig'));
const WhatsappInbox = lazy(() => import('./components/WhatsappInbox'));
const CRMPage = lazy(() => import('./components/CRMPage'));
// Central de vendedores (04/12/2026): equipe, agenda e produção do atendimento.
const DeskTeamPanel = lazy(() => import('./components/desk/DeskTeamPanel'));
const DeskAgenda = lazy(() => import('./components/desk/DeskAgenda'));
const DeskReport = lazy(() => import('./components/desk/DeskReport'));
const LandingPageBuilder = lazy(() => import('./components/LandingPageBuilder'));
const WiseWolfLanding = lazy(() => import('./components/landing/WiseWolfLanding'));
const StudentLandingTemplate = lazy(() => import('./components/landing/StudentLandingTemplate'));
const PublicRegistration = lazy(() => import('./components/PublicRegistration'));
const ConfirmAttendance = lazy(() => import('./components/ConfirmAttendance'));
const IzolveKids = lazy(() => import('./components/kids/IzolveKids'));
const LittleChef = lazy(() => import('./components/kids/LittleChef'));
const ShadowSneak = lazy(() => import('./components/kids/ShadowSneak'));
const RealmsGame = lazy(() => import('./components/realms/RealmsGame'));
const FamilyScheduleChangeConfirmation = lazy(() => import('./components/FamilyScheduleChangeConfirmation'));
const LessonQualityCenter = lazy(() => import('./components/LessonQualityCenter'));
const ScheduleChangeRequests = lazy(() => import('./components/ScheduleChangeRequests'));
const ContactQualityManager = lazy(() => import('./components/ContactQualityManager'));
const GoogleMeetSettings = lazy(() => import('./components/GoogleMeetSettings'));
const LessonSessionsPanel = lazy(() => import('./components/LessonSessionsPanel'));
const LessonRecordingConsentsPanel = lazy(() => import('./components/LessonRecordingConsentsPanel'));
const LessonRecordingConsentPage = lazy(() => import('./components/LessonRecordingConsentPage'));
const TeacherTransferAccept = lazy(() => import('./components/TeacherTransferAccept'));
const PlanChangeSign = lazy(() => import('./components/PlanChangeSign'));
const StudentTermSign = lazy(() => import('./components/StudentTermSign'));
const CourseRenewalSign = lazy(() => import('./components/CourseRenewalSign'));
const StudentContractSign = lazy(() => import('./components/StudentContractSign'));
const TeacherOnboarding = lazy(() => import('./components/TeacherOnboarding'));
const VendorOnboarding = lazy(() => import('./components/VendorOnboarding'));
const SchoolSignupPage = lazy(() => import('./components/SchoolSignupPage'));
const TeacherEntrepreneurSignup = lazy(() => import('./components/TeacherEntrepreneurSignup'));
const TeacherWorkflows = lazy(() => import('./components/TeacherWorkflows'));
const AdminWorkflowsPanel = lazy(() => import('./components/AdminWorkflowsPanel'));
const SuspensionPage = lazy(() => import('./components/SuspensionPage'));
const SmartFinder = lazy(() => import('./components/SmartFinder'));
const TeacherSupportCenter = lazy(() => import('./components/TeacherSupportCenter'));
const TeacherHandbook = lazy(() => import('./components/TeacherHandbook'));
const ClaimOpportunity = lazy(() => import('./components/ClaimOpportunity'));
const BookInterview = lazy(() => import('./components/BookInterview'));
const PublicTrialConfirmation = lazy(() => import('./components/PublicTrialConfirmation'));
const WolfieLab = lazy(() => import('./components/WolfieLab'));
const TeacherNudges = lazy(() => import('./components/TeacherNudges'));
const StudentOpportunitiesBoard = lazy(() => import('./components/StudentOpportunitiesBoard'));
const TeacherApplyLanding = lazy(() => import('./components/TeacherApplyLanding'));
const TrialsToContracts = lazy(() => import('./components/TrialsToContracts'));
const StudentAITutor = lazy(() => import('./src/pages/student/StudentAITutor'));
const HRModule = lazy(() => import('./components/HRModule'));
const TrainingAdmin = lazy(() => import('./components/training/TrainingAdmin'));
const TrainingView = lazy(() => import('./components/training/TrainingView'));
const ManualTrialScheduler = lazy(() => import('./components/ManualTrialScheduler'));
const AffiliatePanel = lazy(() => import('./components/AffiliatePanel'));
const TeacherInviteGenerator = lazy(() => import('./components/TeacherInviteGenerator'));
const VendorInviteGenerator = lazy(() => import('./components/VendorInviteGenerator'));
const PublicContractView = lazy(() => import('./components/PublicContractView'));
const VendorDashboard = lazy(() => import('./components/VendorDashboard'));
const AffiliateGuidePage = lazy(() => import('./components/affiliate/AffiliateGuidePage'));
const RegistrationLinkGenerator = lazy(() => import('./components/RegistrationLinkGenerator'));
const ReferralLanding = lazy(() => import('./components/ReferralLanding'));
const VendedorLanding = lazy(() => import('./components/VendedorLanding'));

// Static Components (Core UI)
import ModernSidebar from './components/ModernSidebar';
import { TopNav } from './components/shell/TopNav';
import { ShortcutRail } from './components/shell/ShortcutRail';
import { useNavLayout } from './components/shell/useNavLayout';
import { UserMenu } from './components/shell/UserMenu';
import { flattenTour } from './lib/tours';
import {
  asRecordingAuthorizationMode,
  flattenFeatureTour,
  latestFeatureTourFor,
  pendingFeatureTours,
  type FeatureTour,
  type RecordingAuthorizationMode,
} from './lib/featureTours';
import { activeMenuIdFor, buildMenuItems, commercialMenuItems } from './lib/navModel';
import { deskService } from './services/deskService';
import Login from './components/Login';
import ProtectedRoute from './components/ProtectedRoute';
import { StudentProvider } from './components/contexts/StudentContext';

interface NavigationSearchItem {
  tab: string;
  label: string;
  group: string;
  keywords?: string;
}

const ROLE_NAVIGATION_ITEMS: Record<UserRole, NavigationSearchItem[]> = {
  [UserRole.SUPER_ADMIN]: [
    { tab: 'dashboard', label: 'Visão Global', group: 'Administração' },
    { tab: 'tenants', label: 'Tenants', group: 'Administração' },
    { tab: 'billing', label: 'Faturamento', group: 'Administração' },
    { tab: 'settings', label: 'Infraestrutura', group: 'Administração' },
    { tab: 'automation', label: 'Smart', group: 'Administração' },
  ],
  [UserRole.SCHOOL_ADMIN]: [
    { tab: 'lesson-history', label: 'Histórico de aulas', group: 'Aulas', keywords: 'transparência rastreabilidade encerramento' },
    { tab: 'lesson-quality', label: 'Qualidade das aulas', group: 'Aulas', keywords: 'auditoria atraso reclamações' },
    { tab: 'schedule-requests', label: 'Aceites de horário', group: 'Aulas' },
    { tab: 'quality-contacts', label: 'Contatos verificados', group: 'Aulas' },
    { tab: 'lesson-sessions', label: 'Salas e continuidade', group: 'Aulas' },
    { tab: 'recording-consents', label: 'Autorizações de registro', group: 'Aulas', keywords: 'termo transcrição meet lgpd consentimento' },
    { tab: 'google-meet', label: 'Conta central Google', group: 'Configurações' },
    { tab: 'dashboard', label: 'Início', group: 'Visão geral', keywords: 'dashboard painel' },
    { tab: 'wolfie-lab', label: 'Wolfie Lab', group: 'Visão geral' },
    { tab: 'students', label: 'Alunos', group: 'Pessoas' },
    { tab: 'student-insights', label: 'Painel de Alunos', group: 'Pessoas' },
    { tab: 'teachers', label: 'Professores', group: 'Pessoas' },
    { tab: 'teacher-insights', label: 'Gestão de Professores', group: 'Pessoas' },
    { tab: 'approvals', label: 'Acolhimento (Docs)', group: 'Pessoas', keywords: 'documentos contratos alunos' },
    { tab: 'recruiting', label: 'Recrutamento', group: 'Pessoas' },
    { tab: 'hr', label: 'Recursos Humanos', group: 'Pessoas', keywords: 'rh' },
    { tab: 'schedule_explorer', label: 'Mapa de Aulas', group: 'Aulas', keywords: 'agenda horários' },
    { tab: 'live-lessons', label: 'Ao vivo', group: 'Aulas', keywords: 'link meet sala entrar agora' },
    { tab: 'lesson-advances', label: 'Antecipações', group: 'Aulas', keywords: 'adiantamento viagem competência' },
    { tab: 'temporary-assignments', label: 'Atribuição temporária', group: 'Aulas', keywords: 'reposição substituição outro professor redistribuir saldo' },
    { tab: 'attendance-disputes', label: 'Verificar Presença', group: 'Aulas' },
    { tab: 'trials', label: 'Agendar Experimental', group: 'Aulas' },
    { tab: 'trial-settlement', label: 'Pagar Experimental/Treino', group: 'Aulas' },
    { tab: 'oral-tests', label: 'Testes Orais', group: 'Aulas' },
    { tab: 'pedagogical', label: 'Biblioteca', group: 'Pedagógico' },
    { tab: 'material-approvals', label: 'Aprovar Materiais', group: 'Pedagógico' },
    { tab: 'learning_paths_builder', label: 'Trilhas', group: 'Pedagógico' },
    { tab: 'class_skills', label: 'Skills da Turma', group: 'Pedagógico' },
    { tab: 'training', label: 'Treinamentos', group: 'Pedagógico' },
    { tab: 'student-payments', label: 'Mensalidades dos Alunos', group: 'Financeiro' },
    { tab: 'payments', label: 'Repasse a Professores', group: 'Financeiro' },
    { tab: 'manual-lessons', label: 'Baixa manual de aulas', group: 'Financeiro', keywords: 'lançamento manual teste oral experimental reposição folha professor' },
    { tab: 'cashflow', label: 'Fluxo de Caixa', group: 'Financeiro' },
    { tab: 'dre', label: 'Resultado (DRE)', group: 'Financeiro' },
    { tab: 'balancete', label: 'Balancete por Professor', group: 'Financeiro' },
    { tab: 'payroll-reconciliation', label: 'Caixinha × Folha', group: 'Financeiro' },
    { tab: 'ai-costs', label: 'Custo de IA', group: 'Financeiro' },
    { tab: 'unit-economics', label: 'Margem por plano', group: 'Financeiro', keywords: 'lucro prejuízo margem aluno professor plano imposto asaas' },
    { tab: 'pricing', label: 'Preços e equilíbrio', group: 'Financeiro', keywords: 'precificação preço mínimo ponto de equilíbrio simular' },
    { tab: 'cashflow-projection', label: 'Caixa projetado', group: 'Financeiro', keywords: 'fluxo de caixa projeção previsão próximos meses' },
    { tab: 'dre-12m', label: 'DRE 12 meses', group: 'Financeiro', keywords: 'resultado anual demonstrativo asaas imposto ia' },
    { tab: 'finance-accounts', label: 'Contas a pagar e receber', group: 'Financeiro', keywords: 'contas pagar receber vencido custo avulso tráfego imposto' },
    { tab: 'valuation', label: 'Valor da empresa', group: 'Financeiro', keywords: 'valuation valor empresa ltv cac churn projeção leads' },
    { tab: 'mei-accounting', label: 'Contabilidade MEI', group: 'Financeiro', keywords: 'mei das pgmei dasn simei limite relatório mensal receitas brutas extrato nubank contador imposto' },
    { tab: 'verify-rooms', label: 'Verificar Salas', group: 'Aulas' },
    { tab: 'financial', label: 'Lançamentos do Caixa', group: 'Financeiro' },
    { tab: 'reconciliation', label: 'Reconciliação Financeira', group: 'Financeiro' },
    { tab: 'crm', label: 'CRM & Funil', group: 'Crescimento' },
    { tab: 'marketing', label: 'Site & Vendas', group: 'Crescimento' },
    { tab: 'referral-admin', label: 'Indicações', group: 'Crescimento' },
    { tab: 'vendors-mgmt', label: 'Afiliados', group: 'Crescimento' },
    { tab: 'contracts', label: 'Contratos', group: 'Configurações' },
    { tab: 'settings_school', label: 'Central da Escola', group: 'Configurações' },
    { tab: 'whatsapp', label: 'Conversas do WhatsApp', group: 'Comunicação', keywords: 'mensagens atendimento inbox' },
    { tab: 'desk-team', label: 'Equipe de atendimento', group: 'Comunicação', keywords: 'vendedores fila setor prazo sla distribuição respostas rápidas' },
    { tab: 'desk-report', label: 'Produção do atendimento', group: 'Comunicação', keywords: 'relatório vendedores tempo de resposta qualidade nota ia' },
    { tab: 'desk-agenda', label: 'Agenda de vendas', group: 'Crescimento', keywords: 'tarefas ligações reuniões retorno lead' },
    { tab: 'automation', label: 'WhatsApp (Conexão)', group: 'Comunicação' },
    { tab: 'automations', label: 'Disparos WhatsApp', group: 'Comunicação' },
    { tab: 'admin_workflows', label: 'Workflows', group: 'Configurações' },
    { tab: 'profile', label: 'Meu Perfil', group: 'Conta' },
  ],
  [UserRole.COORDINATOR]: [
    { tab: 'lesson-history', label: 'Histórico de aulas', group: 'Aulas', keywords: 'transparência rastreabilidade encerramento' },
    { tab: 'temporary-assignments', label: 'Atribuição temporária', group: 'Aulas', keywords: 'reposição substituição outro professor redistribuir saldo' },
    { tab: 'manual-lessons', label: 'Baixa manual de aulas', group: 'Aulas', keywords: 'lançamento manual teste oral experimental reposição folha professor' },
    { tab: 'lesson-quality', label: 'Qualidade das aulas', group: 'Qualidade' },
    { tab: 'schedule-requests', label: 'Aceites de horário', group: 'Qualidade' },
    { tab: 'quality-contacts', label: 'Contatos verificados', group: 'Qualidade' },
    { tab: 'lesson-sessions', label: 'Salas e continuidade', group: 'Qualidade' },
    { tab: 'recording-consents', label: 'Autorizações de registro', group: 'Qualidade' },
    { tab: 'profile', label: 'Meu perfil', group: 'Conta' },
  ],
  [UserRole.TEACHER]: [
    { tab: 'lesson-history', label: 'Histórico de aulas', group: 'Aulas', keywords: 'transparência rastreabilidade encerramento' },
    { tab: 'lesson-sessions', label: 'Salas e continuidade', group: 'Professor' },
    { tab: 'dashboard', label: 'Dashboard', group: 'Professor' },
    { tab: 'lessons', label: 'Lançar Aula', group: 'Professor' },
    { tab: 'pending', label: 'Pendentes', group: 'Professor' },
    { tab: 'meeting_links', label: 'Links de Aula', group: 'Professor' },
    { tab: 'students', label: 'Alunos', group: 'Professor' },
    { tab: 'lesson-transcripts', label: 'Transcrições', group: 'Professor', keywords: 'transcrição aula meet planejar próxima aula IA' },
    { tab: 'lesson-planner-ai', label: 'Planner IA', group: 'Professor' },
    { tab: 'wolfie-lab', label: 'Wolfie Lab', group: 'Professor' },
    { tab: 'class_skills', label: 'Skills da Turma', group: 'Professor' },
    { tab: 'msg_settings', label: 'Mensagens', group: 'Professor' },
    { tab: 'teacher_workflows', label: 'Saída / Ausência', group: 'Professor' },
    { tab: 'schedule', label: 'Agenda', group: 'Professor' },
    { tab: 'invoices', label: 'Notas Fiscais', group: 'Professor' },
    { tab: 'teacher-financials', label: 'Financeiro', group: 'Professor' },
    { tab: 'reschedules', label: 'Reposições', group: 'Professor' },
    { tab: 'pedagogical', label: 'Pedagógico', group: 'Professor' },
    { tab: 'teacher-handbook', label: 'Manual do Professor', group: 'Professor', keywords: 'treinamento obrigatório regras reposição feriado teacher exchange' },
    { tab: 'training', label: 'Treinamentos', group: 'Professor' },
    { tab: 'oral-tests', label: 'Testes Orais', group: 'Professor' },
    { tab: 'automation', label: 'Smart', group: 'Professor' },
    { tab: 'referral', label: 'Indicações', group: 'Professor' },
    { tab: 'contract_teacher', label: 'Meu Contrato', group: 'Professor' },
    { tab: 'profile', label: 'Meu Perfil', group: 'Conta' },
  ],
  [UserRole.STUDENT]: [
    { tab: 'dashboard', label: 'Meu Portal', group: 'Aluno', keywords: 'início dashboard' },
    { tab: 'ai-tutor', label: 'Praticar com o Wolfie', group: 'Aluno' },
    { tab: 'practice', label: 'Minhas Trilhas', group: 'Aluno' },
    { tab: 'schedule', label: 'Aulas', group: 'Aluno' },
    { tab: 'lesson-records', label: 'Minhas aulas registradas', group: 'Aluno', keywords: 'resumo registro transcrição termo exclusão' },
    { tab: 'meeting_links', label: 'Links', group: 'Aluno' },
    { tab: 'materials', label: 'Materiais', group: 'Aluno' },
    { tab: 'financial', label: 'Financeiro', group: 'Aluno' },
    { tab: 'evolution', label: 'Evolução', group: 'Aluno' },
    { tab: 'training', label: 'Treinamentos', group: 'Aluno' },
    { tab: 'referral', label: 'Indicações', group: 'Aluno' },
    { tab: 'profile', label: 'Meu Perfil', group: 'Conta' },
  ],
  // Vendedor da central: conversas dele e da fila do setor, funil, agenda e
  // produção. O banco recorta o que ele vê (RLS + desk_actor_can_work).
  [UserRole.COMMERCIAL]: [
    { tab: 'whatsapp', label: 'Conversas', group: 'Atendimento', keywords: 'whatsapp fila mensagens leads' },
    { tab: 'crm', label: 'Meus leads', group: 'Atendimento', keywords: 'funil crm carteira' },
    { tab: 'desk-agenda', label: 'Agenda', group: 'Atendimento', keywords: 'tarefas ligações reuniões retorno' },
    { tab: 'desk-report', label: 'Minha produção', group: 'Atendimento', keywords: 'relatório resultado' },
    { tab: 'desk-team', label: 'Respostas rápidas', group: 'Atendimento', keywords: 'atalhos mensagens prontas' },
    { tab: 'profile', label: 'Meu perfil', group: 'Conta' },
  ],
  [UserRole.SALESPERSON]: [
    { tab: 'vendor_dashboard', label: 'Painel do afiliado', group: 'Afiliado', keywords: 'cupom indicações comissões saque pix' },
    { tab: 'vendor_guide', label: 'Como funciona', group: 'Afiliado', keywords: 'regras liquidação comissão saque' },
    { tab: 'profile', label: 'Meu Perfil', group: 'Conta' },
  ],
  [UserRole.NON_STUDENT]: [
    { tab: 'hub', label: 'Wise Wolf Hub', group: 'Hub' },
  ],
};

const NOTIFICATION_ITEMS: { key: string; label: string; tab: string }[] = [
  { key: 'acolhimento', label: 'Documentos de aluno para aprovar', tab: 'approvals' },
  { key: 'presenca', label: 'Conflitos de presença para resolver', tab: 'attendance-disputes' },
  { key: 'materiais', label: 'Materiais para aprovar', tab: 'material-approvals' },
  { key: 'trials', label: 'Experimentais/treinos para liquidar', tab: 'trial-settlement' },
  { key: 'termos_para_assinar', label: 'Termos por aluno para a escola assinar', tab: 'contracts' },
  { key: 'fechamentos', label: 'Fechamentos de professor pendentes', tab: 'payments' },
  { key: 'pagamentos_retidos', label: 'Pagamentos retidos por conflito', tab: 'attendance-disputes' },
];

const normalizeSearchText = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [currentTenant, setCurrentTenant] = useState<Tenant | null>(null);
  const [tenantMemberships, setTenantMemberships] = useState<TenantMembershipOption[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  // The URL is only a destination. The authenticated account determines the
  // payer; no token, user ID, role or tenant can be supplied by this link.
  useEffect(() => {
    const destination = studentBillingDestination(window.location, user);
    if (destination) setActiveTab(destination);
  }, [user?.id, user?.role]);
  // Link com login do dossiê (substituto e novo titular, pelo WhatsApp): também
  // só destino. Quem decide se a pessoa lê é o servidor (get_student_handover).
  // A URL volta para "/" (o dossiê abre só nesta visita), mas o foco fica até a
  // pessoa sair do dossiê — e os tours esperam por ela (holdsTours): o primeiro
  // passo de um tour troca de aba e a tirava do dossiê que o link acabou de abrir.
  const dossierLink = useStudentDossierLink(user, activeTab, setActiveTab);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false); // Mobile
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false); // Desktop
  // Menu lateral clássico x barra no topo + trilho de atalhos (preferência por usuário).
  const { navLayout, setNavLayout, canToggle: canToggleNavLayout } = useNavLayout(user);
  const [notifOpen, setNotifOpen] = useState(false); // Dropdown de notificações (pendências do diretor)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);
  const [notifPosition, setNotifPosition] = useState({ top: 72, left: 12, width: 320 });
  const mainScrollRef = useRef<HTMLElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifButtonRef = useRef<HTMLButtonElement>(null);
  const notifPanelRef = useRef<HTMLDivElement>(null);

  const [explorerInitialState, setExplorerInitialState] = useState<{ teacherName?: string, autoAllocate?: boolean } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') ||
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  });

  // Tenant resolvido pelo hostname (subdomínio ou domínio próprio) — pré-login
  const [hostnameTenant, setHostnameTenant] = useState<ResolvedTenant | null>(null);

  // State for Real Data
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [reschedules, setReschedules] = useState<Reschedule[]>([]);
  const [students, setStudents] = useState<any[]>([]); // Cache students for selection
  const [pendingLessonsCount, setPendingLessonsCount] = useState(0);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({}); // pendências do diretor (badges)
  const [tourOpen, setTourOpen] = useState(false);
  // Tour de novidade aberto (catálogo em lib/featureTours.ts). Nunca junto com
  // o de boas-vindas: quem está no primeiro acesso vê o produto inteiro como
  // novo, e dois balões ao mesmo tempo é o oposto de "levar pela mão".
  const [featureTour, setFeatureTour] = useState<FeatureTour | null>(null);
  // Como a escola autoriza o registro das aulas (migration 20260929100000):
  // decide entre os tours do termo e os do registro autorizado pela escola.
  // Nulo = desconhecido (nenhum tour que dependa do modo abre).
  const [recordingMode, setRecordingMode] = useState<RecordingAuthorizationMode | null>(null);
  const [hasLinkedAffiliate, setHasLinkedAffiliate] = useState(false);
  const [teacherGoogleRequired, setTeacherGoogleRequired] = useState(false);
  // Termo por aluno pendente do próprio professor: pop-up obrigatório.
  const [teacherStudentTermsActive, setTeacherTermsRequired] = useState(false);
  // Contrato geral obrigatório do professor novo (25/11/2026): segura os mesmos
  // avisos e tours que o pop-up do termo por aluno.
  const [teacherContractRequired, setTeacherContractRequired] = useState(false);
  const teacherTermsRequired = teacherStudentTermsActive || teacherContractRequired;
  // Pop-up do feriado nacional aberto: segura o tour de novidade até fechar.
  const [holidayNoticeActive, setHolidayNoticeActive] = useState(false);
  const [financeNoticeActive, setFinanceNoticeActive] = useState(false);
  const [lessonSoonActive, setLessonSoonActive] = useState(false);
  const [platformNoticeActive, setPlatformNoticeActive] = useState(false);
  const [planSuggestionActive, setPlanSuggestionActive] = useState(false);

  const handleWhatsappUnreadChange = React.useCallback((count: number) => {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    setPendingCounts((current) => current.whatsapp_unread === safeCount
      ? current
      : { ...current, whatsapp_unread: safeCount }
    );
  }, []);

  // Tour no primeiro acesso. `onboarded` nasce false, então quem nunca viu
  // recebe uma vez; concluir OU pular marca true e não volta sozinho — o botão
  // no rodapé do menu traz de volta quando a pessoa quiser.
  // Comparação estrita de propósito: `null` (perfil antigo, migrado) não dispara.
  //
  // Quem já passou pelo primeiro acesso recebe, em vez disso, o tour da
  // funcionalidade nova que ainda não viu (`feature_tour_views`). Erro na
  // leitura NÃO abre tour nenhum: incomodar por engano é pior do que deixar a
  // novidade para "Novidades" no menu do avatar.
  useEffect(() => {
    const uid = user?.id;
    const role = String(user?.role);
    if (!uid || (!TOUR_ROLES.includes(role) && role !== UserRole.SALESPERSON && role !== UserRole.COORDINATOR && role !== UserRole.COMMERCIAL)) return;
    let vivo = true;
    void (async () => {
      const { data } = await supabase.from('profiles').select('onboarded').eq('id', uid).maybeSingle();
      // Modo do registro das aulas da escola (também para "Novidades"). Falha
      // na leitura não derruba as outras novidades: só os tours que dependem
      // do modo ficam de fora.
      const { data: mode, error: modeError } = await supabase.rpc('my_lesson_recording_authorization_mode');
      let linkedAffiliate = false;
      if (role === UserRole.STUDENT) {
        const { data: affiliatePanel, error: affiliateError } = await supabase.rpc('get_my_affiliate_panel');
        linkedAffiliate = !affiliateError && (affiliatePanel as { ok?: boolean } | null)?.ok === true;
      }
      if (!vivo) return;
      const recording = modeError ? null : asRecordingAuthorizationMode(mode);
      setRecordingMode(recording);
      setHasLinkedAffiliate(linkedAffiliate);
      if (data?.onboarded === false && TOUR_ROLES.includes(role)) { setTourOpen(true); return; }
      const { data: seen, error } = await supabase.from('feature_tour_views').select('tour_id').eq('user_id', uid);
      if (!vivo || error) { if (error) console.warn('[tour] novidades indisponíveis', error.message); return; }
      const next = pendingFeatureTours(role, (seen ?? []).map(r => r.tour_id), { recordingMode: recording, linkedAffiliate })[0];
      if (next) setFeatureTour(next);
    })();
    return () => { vivo = false; };
  }, [user?.id, user?.role]);

  /** Grava "já vi" de um ou mais tours de novidade — chave (usuário, tour). */
  const markFeatureToursSeen = React.useCallback(async (tours: FeatureTour[]) => {
    if (!user?.id || tours.length === 0) return;
    const rows = tours.map(t => ({ user_id: user.id, tour_id: t.id }));
    const { error } = await supabase.from('feature_tour_views').upsert(rows, { onConflict: 'user_id,tour_id', ignoreDuplicates: true });
    if (error) console.warn('[tour] não foi possível registrar novidade vista', error.message);
  }, [user?.id]);

  // Loading State
  const [isLoading, setIsLoading] = useState(false);
  const [isRestoringSession, setIsRestoringSession] = useState(true);

  const navigationSearchItems = user ? ROLE_NAVIGATION_ITEMS[user.role] : [];
  const filteredSearchItems = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery.trim());
    const matches = normalizedQuery
      ? navigationSearchItems.filter((item) =>
        normalizeSearchText(`${item.label} ${item.group} ${item.keywords || ''}`).includes(normalizedQuery)
      )
      : navigationSearchItems;

    return matches.slice(0, 10);
  }, [navigationSearchItems, searchQuery]);

  const canSeeDirectorNotifications = user?.role === UserRole.SCHOOL_ADMIN || user?.role === UserRole.SUPER_ADMIN;
  const activeNotifications = canSeeDirectorNotifications
    ? NOTIFICATION_ITEMS.filter((item) => (pendingCounts[item.key] || 0) > 0)
    : [];
  const notificationTotal = activeNotifications.reduce(
    (sum, item) => sum + (pendingCounts[item.key] || 0),
    0
  );

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, left: 0 });
  }, [activeTab]);

  useEffect(() => {
    setSearchActiveIndex(0);
  }, [searchQuery, user?.role]);

  useEffect(() => {
    if (user?.tenantId === 'wolfie-direct') {
      window.location.replace('https://wolfie.wisewolflanguage.com.br/app/praticar');
      return;
    }
    if (user?.role === UserRole.NON_STUDENT) window.location.replace('/hub');
  }, [user?.role, user?.tenantId]);

  useEffect(() => {
    if (!user || isRestoringSession) return;
    const params = new URLSearchParams(window.location.search);
    const redirectTo = params.get('redirectTo');
    if (redirectTo && (window.location.pathname === '/' || window.location.pathname === '/login')) {
      if (redirectTo.startsWith('/') && !redirectTo.startsWith('//')) {
        window.location.replace(redirectTo);
      }
    }
  }, [user, isRestoringSession]);

  useEffect(() => {
    if (!searchOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!searchContainerRef.current?.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [searchOpen]);

  useEffect(() => {
    if (!notifOpen) return;

    const updatePosition = () => {
      const trigger = notifButtonRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const margin = window.innerWidth < 640 ? 12 : 16;
      const width = Math.min(320, window.innerWidth - (margin * 2));
      const left = Math.min(
        Math.max(margin, rect.right - width),
        window.innerWidth - margin - width
      );

      setNotifPosition({
        top: rect.bottom + 8,
        left,
        width,
      });
    };

    const closeAndRestoreFocus = () => {
      setNotifOpen(false);
      window.requestAnimationFrame(() => notifButtonRef.current?.focus());
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAndRestoreFocus();
        return;
      }

      if (event.key !== 'Tab' || !notifPanelRef.current) return;

      const focusable = Array.from(
        notifPanelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
      ) as HTMLElement[];

      if (focusable.length === 0) {
        event.preventDefault();
        notifPanelRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === notifPanelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    updatePosition();
    const focusFrame = window.requestAnimationFrame(() => notifPanelRef.current?.focus());
    window.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('resize', updatePosition);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  // Restaura a sessão persistida pelo Supabase depois de refresh/reabertura da aba.
  useEffect(() => {
    // O extrato próprio tem login independente e não restaura acesso operacional.
    if (window.location.pathname === '/historico-prestacao') { setIsRestoringSession(false); return; }
    let mounted = true;

    const restoreSession = async () => {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) return;

        const restoredUser = await loadAppUser(session.user.id);
        if (!restoredUser) {
          await supabase.auth.signOut();
          return;
        }

        if (mounted) setUser(restoredUser);
      } catch (error) {
        // Bundle antigo com sessão válida: o select do próprio perfil dá 42501
        // e o app cairia na tela de login, onde o mesmo erro viraria "conta
        // desativada". Recarregar traz a versão atual e a sessão continua.
        if (isStaleClientError(error) && reloadStaleClient()) return;
        console.error('Session restore error:', error);
      } finally {
        if (mounted) setIsRestoringSession(false);
      }
    };

    void restoreSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && mounted) {
        setUser(null);
        setCurrentTenant(null);
        setTenantMemberships([]);
        setPendingCounts({});
        setPendingLessonsCount(0);
        setTeachers([]);
        setStudents([]);
        setReschedules([]);
        setNotifOpen(false);
        setSearchOpen(false);
        setSearchQuery('');
        setActiveTab('dashboard');
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Resolve tenant pelo hostname ao inicializar (antes do login)
  useEffect(() => {
    resolveTenantFromHostname().then(tenant => {
      setHostnameTenant(tenant);
      setTutorName((tenant?.branding as { tutorName?: unknown } | null | undefined)?.tutorName);
      const hostWhiteLabel = Boolean(tenant && tenant.id !== 'school-wise-wolf' && (tenant.branding as { tutorName?: unknown } | null)?.tutorName);
      setSchoolName(hostWhiteLabel && tenant ? tenant.name : '');
      applyWhiteLabelAccent(hostWhiteLabel ? tenant?.branding?.primaryColor : null);
      if (tenant?.branding) {
        // Aplica branding do tenant na tela de login
        applyTenantBranding(tenant.branding.primaryColor, tenant.branding.secondaryColor);
        document.title = `${tenant.name} — Portal do Aluno`;
      }
    });
  }, []);

  // Fetch Initial Data on Login
  const loadAppData = async () => {
    if (!user || !user.tenantId) return;
    setIsLoading(true);
    try {
      const { data: membershipsData, error: membershipsError } = await supabase
        .rpc('get_my_tenant_memberships');
      if (membershipsError) throw membershipsError;
      setTenantMemberships(
        ((membershipsData || []) as any[]).map((membership) => ({
          tenant_id: membership.tenant_id,
          tenant_name: membership.tenant_name,
          domain: membership.domain,
          branding: membership.branding,
          role: membership.role as UserRole,
          is_primary: Boolean(membership.is_primary),
          is_active: Boolean(membership.is_active),
        })),
      );

      // 1. Setup Tenant Branding
      if (user.tenantId !== 'master') {
        const { data: tenantData } = await supabase
          .rpc('get_my_tenant_config')
          .maybeSingle();
        const resolvedTenantData = tenantData as any;
        if (resolvedTenantData) {
          const safeBranding = applyTenantBranding(
            resolvedTenantData.branding?.primaryColor,
            resolvedTenantData.branding?.secondaryColor,
          );
          setTutorName(resolvedTenantData.branding?.tutorName);
          const tenantWhiteLabel = resolvedTenantData.id !== 'school-wise-wolf' && Boolean(resolvedTenantData.branding?.tutorName);
          setSchoolName(tenantWhiteLabel ? resolvedTenantData.name : '');
          applyWhiteLabelAccent(tenantWhiteLabel ? resolvedTenantData.branding?.primaryColor : null);
          setCurrentTenant({
            id: resolvedTenantData.id,
            name: resolvedTenantData.name,
            domain: resolvedTenantData.domain,
            branding: { ...resolvedTenantData.branding, ...safeBranding },
            studentLimit: resolvedTenantData.student_limit,
            teacherLimit: resolvedTenantData.teacher_limit,
            whatsapp_enabled: resolvedTenantData.whatsapp_enabled,
            school_info: resolvedTenantData.school_info ?? null,
          });
          document.title = documentTitleFor(resolvedTenantData.name);
        } else {
          // Rede de segurança: se o tenant não vier (RPC indisponível, permissão nova,
          // rede), NUNCA deixe currentTenant nulo — o id do tenant é a chave que as telas
          // usam para gravar (class_logs, teacher_closings). Sem ele, o Lançamento de Aulas
          // ficava carregando para sempre e o Fechamento do professor quebrava em
          // "null value in column tenant_id". Perde-se só o branding, não a operação.
          const fallbackBranding = applyTenantBranding(undefined, undefined);
          setCurrentTenant(prev => prev ?? {
            id: user.tenantId,
            name: hostnameTenant?.name || '',
            domain: '',
            branding: { logoUrl: '', faviconUrl: '', ...fallbackBranding },
            studentLimit: 0,
            teacherLimit: 0,
          });
        }
      }

      // 2. Fetch Teachers (sem o trio financeiro — vem via get_tenant_teacher_pay p/ admin)
      const { data: teachersData, error: teachersError } = await supabase
        .from('profiles')
        .select(PROFILE_SAFE_COLS)
        .eq('role', 'TEACHER')
        .eq('tenant_id', user.tenantId);

      // Sessão viva num bundle antigo: este select (e o de alunos abaixo) é o
      // que falha em silêncio e faz "todos os alunos sumirem" da agenda.
      if (isStaleClientError(teachersError) && reloadStaleClient()) return;

      // 2b. Pay autoritativo (hourly_rate/pix) — RPC só retorna p/ admin/coordenador.
      const { data: payRows } = await supabase.rpc('get_tenant_teacher_pay');
      const payById = new Map<string, any>((payRows as any[] || []).map((p: any) => [p.id, p]));

      // 3. Fetch Students
      const { data: studentsData } = await supabase
        .from('profiles')
        .select(PROFILE_SAFE_COLS)
        .eq('role', 'STUDENT')
        .eq('tenant_id', user.tenantId);

      // 4. A direção precisa dos totais do tenant; o professor recebe somente
      // os próprios vínculos. A RLS também aplica esse limite, mas o filtro
      // explícito evita até solicitar o diretório inteiro.
      let bookingsQuery = supabase
        .from('bookings')
        .select('teacher_id, student_id')
        .eq('tenant_id', user.tenantId);
      if (user.role === UserRole.TEACHER) {
        bookingsQuery = bookingsQuery.eq('teacher_id', user.id);
      }
      const { data: allBookings } = await bookingsQuery;

      if (studentsData) {
        // O conjunto já vem autorizado pelo profiles_scoped_read_p1. Não faça
        // isolamento de aluno apenas no cliente.
        setStudents(studentsData.map(s => ({
          id: s.id,
          name: s.full_name,
          full_name: s.full_name,
          phone: s.phone,
          module: s.module || 'N/A',
          currentBookPart: s.current_book_part,
          evaluationUnlocked: s.evaluation_unlocked
        })));
      }

      if (teachersData) {
        const teacherIds = teachersData.map((teacher: any) => teacher.id);
        const latestAbsenceByTeacher = new Map<string, string>();
        const turboByTeacher = new Map<string, { active: boolean | null; blockedBy: string | null }>();
        const { data: { session: turboSession }, error: turboSessionError } = await supabase.auth.getSession();
        if (turboSessionError || !turboSession) {
          console.warn(
            '[Teachers] Sessão indisponível para consulta de turbo_status; seguindo sem indicador de turbo.',
            turboSessionError?.message,
          );
          teacherIds.forEach((teacherId) => {
            turboByTeacher.set(teacherId, { active: null, blockedBy: null });
          });
        } else {
          const turboAccessState = {
            canQuery: true,
            loggedPermissionIssue: false,
          };

          const isPermissionError = (turboError: any): boolean => {
            if (!turboError) return false;
            const message = `${turboError.message || ''}`.toLowerCase();
            return (
              turboError.code === '42501' ||
              message.includes('permission denied for function') ||
              message.includes('permission denied')
            );
          };

          const loadTurboStatusForTeacher = async (teacherId: string) => {
            if (!turboAccessState.canQuery) {
              return { teacherId, active: null, blockedBy: null };
            }

            const { data: turboData, error: turboError } = await supabase.rpc('teacher_turbo_status', {
              p_teacher: teacherId,
            });
            if (turboError) {
              if (isPermissionError(turboError)) {
                if (!turboAccessState.loggedPermissionIssue) {
                  console.error('[Teachers] teacher_turbo_status sem permissão: ', turboError.message);
                  turboAccessState.loggedPermissionIssue = true;
                }
                turboAccessState.canQuery = false;
                return { teacherId, active: null, blockedBy: null };
              }

              console.warn(`[Teachers] Turbo indisponível para ${teacherId}:`, turboError.message);
              return { teacherId, active: null, blockedBy: null };
            }
            return {
              teacherId,
              active: typeof turboData?.active === 'boolean' ? turboData.active : null,
              blockedBy: typeof turboData?.blocked_by === 'string' ? turboData.blocked_by : null,
            };
          };

          if (teacherIds.length > 0) {
            const [absenceResult, turboResults] = await Promise.all([
              supabase
                .from('class_logs')
                .select('teacher_id, class_date')
                .eq('tenant_id', user.tenantId)
                .in('teacher_id', teacherIds)
                .in('presence', ['TEACHER_ABSENCE', 'Falta do Professor'])
                .order('class_date', { ascending: false }),
              Promise.all(teacherIds.map(loadTurboStatusForTeacher)),
            ]);

            if (absenceResult.error) {
              console.warn('[Teachers] Não foi possível carregar a ofensiva sem faltas:', absenceResult.error.message);
            } else {
              (absenceResult.data || []).forEach((absence: any) => {
                if (!latestAbsenceByTeacher.has(absence.teacher_id)) {
                  latestAbsenceByTeacher.set(absence.teacher_id, absence.class_date);
                }
              });
            }
            turboResults.forEach(({ teacherId, active, blockedBy }) => {
              turboByTeacher.set(teacherId, { active, blockedBy });
            });
          }
        }

        const formattedTeachers: Teacher[] = teachersData.map((t: any) => {
          const teacherBookings = allBookings?.filter(b => b.teacher_id === t.id) || [];
          const uniqueStudents = new Set(teacherBookings.map(b => b.student_id));
          const lastTeacherAbsenceAt = latestAbsenceByTeacher.get(t.id) || null;
          const turbo = turboByTeacher.get(t.id);

          return {
            id: t.id,
            tenantId: t.tenant_id,
            name: t.full_name,
            email: t.email,
            role: UserRole.TEACHER,
            avatar: t.avatar_url || `https://ui-avatars.com/api/?name=${t.full_name}`,
            module: t.module || 'General',
            modules: [t.module || 'General'],
            specializations: t.specializations || [],
            hourlyRate: payById.get(t.id)?.hourly_rate ?? 8.00,
            pixKey: payById.get(t.id)?.pix_key ?? '',
            phone: t.phone || '',
            studentsCount: uniqueStudents.size,
            classesCount: teacherBookings.length,
            retention: '100%',
            tpi: 100,
            status: t.status === 'Inactive' ? 'Inativo' : 'Ativo',
            lifecycle_status: t.lifecycle_status || (t.status === 'Inactive' ? 'suspended' : 'active'),
            createdAt: t.created_at,
            lastTeacherAbsenceAt,
            daysWithoutAbsence: calculateDaysWithoutAbsence(t.created_at, lastTeacherAbsenceAt),
            turboActive: turbo?.active ?? null,
            turboBlockedBy: turbo?.blockedBy ?? null,
            occupancy: t.occupancy || 0
          };
        });
        setTeachers(formattedTeachers);
      }

      // 5. Fetch Reschedules
      // used_at nulo = ainda não dada. A linha consumida sobrevive ao lançamento
      // (preserva fault_type p/ folha); sem o filtro, a aba Reposições mostrava
      // reposição já lançada como pendente de agendamento.
      let reschedulesQuery = supabase
        .from('reschedules')
        .select(`
            id,
            date,
            time,
            original_booking_id,
            temporary_assignment_id,
            teacher:teacher_id(full_name),
            student:student_id(full_name),
            teacher_id,
            student_id
        `)
        .eq('tenant_id', user.tenantId)
        .is('used_at', null);

      if (user.role === UserRole.TEACHER) {
        reschedulesQuery = reschedulesQuery.eq('teacher_id', user.id);
      }

      const { data: reschedulesData } = await reschedulesQuery;

      if (reschedulesData) {
        const formattedReschedules: Reschedule[] = reschedulesData.map((r: any) => ({
          id: r.id,
          date: r.date,
          teacherName: r.teacher?.full_name || 'Desconhecido',
          studentName: r.student?.full_name || 'Desconhecido',
          repoId: r.original_booking_id ? 100 : 0, // Simplified indicator
          originalLessonId: 0,
          teacherId: r.teacher_id,
          studentId: r.student_id,
          time: r.time,
          isTemporaryAssignment: !!r.temporary_assignment_id
        }));
        // Sem `as any`: o cast escondia que `teacherId` estava tipado como number.
        // É ele que decide de quem é a reposição na grade do Explorador.
        setReschedules(formattedReschedules);
      }

      // Badge de "Pendentes": EXATAMENTE a mesma regra da tela (lib/pendingLessons.ts).
      // O contador que vivia aqui tinha regra própria e nunca zerava — mostrava 130
      // pendências para quem tinha zero. Motivos no cabeçalho do módulo.
      if (user.role === UserRole.TEACHER) {
        const pendentes = await fetchPendingLessons({
          teacherId: user.id,
          tenantId: user.tenantId,
        });
        setPendingLessonsCount(pendentes.length);
      }

    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user && user.tenantId && user.tenantId !== 'wolfie-direct') {
      loadAppData();
    }
  }, [user]);

  // Contadores de pendência do diretor (badges do menu + Central de Pendências)
  const refreshPendingCounts = React.useCallback(async () => {
    if (!user || (user.role !== UserRole.SCHOOL_ADMIN && user.role !== UserRole.SUPER_ADMIN)) {
      setPendingCounts({});
      return;
    }
    try {
      const { data } = await supabase.rpc('director_pending_counts');
      if (data && typeof data === 'object') setPendingCounts(data as Record<string, number>);
    } catch (e) { /* silencioso — badges são best-effort */ }
  }, [user]);

  useEffect(() => { refreshPendingCounts(); }, [refreshPendingCounts, activeTab]);

  // Handle Theme
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

  const navigateFromSearch = (item: NavigationSearchItem) => {
    setActiveTab(item.tab);
    setSearchQuery('');
    setSearchOpen(false);
    setSearchActiveIndex(0);
    setNotifOpen(false);
    setIsSidebarOpen(false);

    window.requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ top: 0, left: 0 });
      mainScrollRef.current?.focus({ preventScroll: true });
    });
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSearchOpen(true);
      setSearchActiveIndex((index) =>
        filteredSearchItems.length === 0 ? 0 : Math.min(index + 1, filteredSearchItems.length - 1)
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchOpen(true);
      setSearchActiveIndex((index) =>
        filteredSearchItems.length === 0 ? 0 : Math.max(index - 1, 0)
      );
    } else if (event.key === 'Enter' && filteredSearchItems[searchActiveIndex]) {
      event.preventDefault();
      navigateFromSearch(filteredSearchItems[searchActiveIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setSearchOpen(false);
      setSearchQuery('');
    }
  };

  const closeNotifications = (restoreFocus = true) => {
    setNotifOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => notifButtonRef.current?.focus());
    }
  };

  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error('Logout error:', error);
      // Mesmo sem rede, remove a sessão persistida deste navegador para que um
      // refresh não autentique novamente o usuário que acabou de sair.
      const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
      if (localError) console.error('Local logout error:', localError);
    } finally {
      setUser(null);
      setCurrentTenant(null);
      setPendingCounts({});
      setPendingLessonsCount(0);
      setTeachers([]);
      setStudents([]);
      setReschedules([]);
      setNotifOpen(false);
      setSearchOpen(false);
      setSearchQuery('');
      setActiveTab('dashboard');
      setIsSidebarOpen(false);
      setExplorerInitialState(null);
      resetTenantBranding();
    }
  };

  // --- ROUTING LOGIC (Simple Client-Side Router) ---
  const path = window.location.pathname;

  if (path === '/claim-opportunity') {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const generation = params.get('g') || params.get('generation') || '1';
    return <ClaimOpportunity opportunityId={id} generation={generation} />;
  }

  if (path === '/login') {
    if (user) {
      const params = new URLSearchParams(window.location.search);
      const redirectTo = params.get('redirectTo');
      if (redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')) {
        window.location.replace(redirectTo);
        return null;
      }
      window.location.replace('/');
      return null;
    }
    return <Login onLogin={setUser} />;
  }

  // Candidato a professor agenda a entrevista com o diretor (link enviado pela Michelle/RH)
  if (path === '/book-interview') {
    const params = new URLSearchParams(window.location.search);
    return <BookInterview token={params.get('t')} />;
  }

  if (path === '/experimental') {
    const params = new URLSearchParams(window.location.search);
    let legacyOpportunityId: string | null = null;
    const legacyData = params.get('data');
    if (legacyData) {
      try {
        const decoded = JSON.parse(decodeURIComponent(escape(atob(legacyData))));
        legacyOpportunityId = decoded?.opportunityId || null;
      } catch { /* o componente exibirá link inválido */ }
    }
    return <PublicTrialConfirmation token={params.get('token')} legacyOpportunityId={legacyOpportunityId} />;
  }

  if (path === '/new-saas') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <SchoolSignupPage />
    </Suspense>;
  }
  if (path === '/lp' || path === '/wisewolf' || path === '/assine') {
    return <WiseWolfLanding />;
  }

  if (path === '/new-student') {
    return <StudentLandingTemplate />;
  }

  if (path === '/matricula') {
    return <PublicRegistration />;
  }

  // Banco de talentos: candidatura pública de professores (tráfego pago)
  if (path === '/quero-ensinar') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-violet-400" size={32} /></div>}>
      <TeacherApplyLanding />
    </Suspense>;
  }

  // Wise Wolves — The Forgotten Realms: só aluno com link pessoal (?t=) ou professor logado (?mode=teacher).
  if (path === '/realms') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-pink-100"><Loader2 className="animate-spin text-pink-600" size={32} /></div>}>
      <RealmsGame />
    </Suspense>;
  }

  // Shadow Sneak (stealth do iZolve Kids) — público, sem login.
  if (path === '/kids/sneak') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-violet-300" size={32} /></div>}>
      <ShadowSneak />
    </Suspense>;
  }

  // Little Chef (pizzaria do iZolve Kids) — público, sem login.
  if (path === '/kids/chef') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-orange-100"><Loader2 className="animate-spin text-rose-600" size={32} /></div>}>
      <LittleChef />
    </Suspense>;
  }

  // iZolve Kids: jogo de inglês para crianças durante a aula no Meet — público, sem login.
  if (path === '/kids' || path.startsWith('/kids/') || path === '/izolve-kids') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-indigo-950"><Loader2 className="animate-spin text-teal-300" size={32} /></div>}>
      <IzolveKids />
    </Suspense>;
  }

  // Confirmação de presença pelo aluno (link 1-clique do WhatsApp) — público, sem login
  if (path === '/confirmar-alteracao') {
    return <Suspense fallback={<div className="p-8">Carregando…</div>}><FamilyScheduleChangeConfirmation /></Suspense>;
  }
  if (path === '/confirmar-presenca' || path.startsWith('/confirmar-presenca')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-emerald-400" size={32} /></div>}>
      <ConfirmAttendance />
    </Suspense>;
  }

  // Assinatura do aditivo de plano pelo ALUNO (link público, sem login).
  // A mensalidade só muda depois que esta página é assinada.
  if (path === '/mudar-plano' || path.startsWith('/mudar-plano')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-emerald-400" size={32} /></div>}>
      <PlanChangeSign />
    </Suspense>;
  }

  // Termo individual pelo link do WhatsApp (professor ou direção, sem login).
  if (path === '/aceitar-termo' || path.startsWith('/aceitar-termo')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-100"><Loader2 className="animate-spin text-[#002366]" size={32} /></div>}>
      <StudentTermSign />
    </Suspense>;
  }

  // Contrato completo de quem nunca assinou no sistema (aluno ou responsável, sem login).
  if (path === '/assinar-contrato' || path.startsWith('/assinar-contrato')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-100"><Loader2 className="animate-spin text-[#002366]" size={32} /></div>}>
      <StudentContractSign />
    </Suspense>;
  }

  if (path === '/renovar-curso' || path.startsWith('/renovar-curso')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <CourseRenewalSign />
    </Suspense>;
  }

  // Termo de registro das aulas: aluno ou responsável responde pelo link (público, sem login).
  if (path === '/registro-das-aulas' || path.startsWith('/registro-das-aulas')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <LessonRecordingConsentPage />
    </Suspense>;
  }

  // Aceite de transferência de aluno pelo novo professor (link público, sem login)
  if (path === '/transferencia' || path.startsWith('/transferencia')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-emerald-400" size={32} /></div>}>
      <TeacherTransferAccept />
    </Suspense>;
  }

  if (path === '/indicacao') {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-emerald-400" size={32} /></div>}>
        <ReferralLanding />
      </Suspense>
    );
  }

  if (path === '/vendedores' || path === '/seja-vendedor') {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950"><Loader2 className="animate-spin text-emerald-400" size={32} /></div>}>
        <VendedorLanding />
      </Suspense>
    );
  }

  if (path === '/historico-prestacao') return <TeacherHistoryAccess />;

  if (path === '/view-contract') {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <PublicContractView />
    </Suspense>;
  }

  // Esta verificação deve vir ANTES de qualquer <AuthProvider> ou verificação de sessão
  if (path === '/teacher-onboarding' || path.startsWith('/teacher-onboarding')) {
    return <TeacherOnboarding />;
  }
  if (path === '/vendor-onboarding' || path.startsWith('/vendor-onboarding')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <VendorOnboarding />
    </Suspense>;
  }
  if (path === '/comece' || path === '/signup' || path.startsWith('/comece')) {
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <SchoolSignupPage />
    </Suspense>;
  }
  // Signup do Professor Empreendedor — Wise Wolf For Teachers
  // Aceita ?ref=<tenantId> para rastrear escola mãe
  if (path === '/seja-professor' || path === '/teacher-signup') {
    const _tsParams = new URLSearchParams(window.location.search);
    const parentTenantId = _tsParams.get('ref') || undefined;
    const referrerTeacherId = _tsParams.get('ref_teacher') || undefined;
    return <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-slate-400" /></div>}>
      <TeacherEntrepreneurSignup parentTenantId={parentTenantId} referrerTeacherId={referrerTeacherId} />
    </Suspense>;
  }
  // --------------------------------------------------

  if (isRestoringSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200" role="status" aria-live="polite">
        <Loader2 className="animate-spin mr-3 text-blue-400" aria-hidden="true" />
        Restaurando sessão...
      </div>
    );
  }

  if (!user) {
    return <Login onLogin={setUser} />;
  }

  if (user.tenantId === 'wolfie-direct') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200" role="status">
        <Loader2 className="animate-spin mr-3 text-red-400" aria-hidden="true" />
        {brandText('Abrindo o Wolfie AI Tutor...')}
      </div>
    );
  }

  if (user.role === UserRole.NON_STUDENT) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200" role="status">
        <Loader2 className="animate-spin mr-3 text-violet-400" aria-hidden="true" />
        Abrindo o Wise Wolf Hub...
      </div>
    );
  }

  // --- FINANCIAL LOCK MOVED TO ProtectedRoute.tsx ---

  const handleUpdateTenant = (newBranding: any) => {
    if (currentTenant) {
      const safeBranding = applyTenantBranding(
        newBranding?.primaryColor,
        newBranding?.secondaryColor,
      );
      setCurrentTenant({
        ...currentTenant,
        branding: { ...newBranding, ...safeBranding },
      });
    }
  };

  const handleTenantSwitch = async (tenantId: string) => {
    if (!user || tenantId === user.tenantId) return;
    const { error } = await supabase.rpc('switch_my_tenant', {
      p_tenant_id: tenantId,
    });
    if (error) {
      console.error('Tenant switch failed:', { code: error.code });
      window.alert('Não foi possível trocar de instituição. Atualize a página e tente novamente.');
      return;
    }

    const switchedUser = await loadAppUser(user.id);
    if (!switchedUser) {
      await supabase.auth.signOut();
      return;
    }

    setActiveTab('dashboard');
    setCurrentTenant(null);
    setPendingCounts({});
    setPendingLessonsCount(0);
    setTeachers([]);
    setStudents([]);
    setReschedules([]);
    setUser(switchedUser);
  };

  const renderContent = () => {
    // SECURITY GUARD: Strict Vendor Access Check
    if (user.role === UserRole.SALESPERSON) {
      // Afiliado não gera link (a indicação é o cupom): só painel, guia e perfil.
      const allowedVendorTabs = ['vendor_dashboard', 'vendor_guide', 'profile'];
      if (!allowedVendorTabs.includes(activeTab)) {
        setActiveTab('vendor_dashboard');
        return null;
      }
    }

    // SECURITY GUARD: Strict Student Access Check
    if (user.role === UserRole.STUDENT) {
      const allowedStudentTabs = ['dashboard', 'ai-tutor', 'practice', 'schedule', 'lesson-records', 'meeting_links', 'materials', 'financial', 'evolution', 'profile', 'referral', 'training'];
      if (!allowedStudentTabs.includes(activeTab)) {
        return (
          <div className="flex flex-col items-center justify-center min-h-[500px] text-center bg-white dark:bg-slate-900 rounded-[3rem] border border-red-100 dark:border-red-900/30 shadow-xl overflow-hidden relative">
            <div className="absolute top-0 right-0 p-12 opacity-10 blur-xl">
              <Shield size={200} className="text-red-500" />
            </div>
            <div className="w-24 h-24 bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mb-6 shadow-2xl relative z-10 animate-bounce">
              <LogOut size={48} />
            </div>
            <h2 className="text-4xl font-black text-slate-800 dark:text-white uppercase tracking-tighter mb-4 relative z-10">Acesso Restrito</h2>
            <p className="text-slate-500 dark:text-slate-400 px-8 max-w-lg mb-8 relative z-10">
              Parece que você navegou para uma área não autorizada para alunos. Como medida de segurança, seu acesso a esta página foi bloqueado.
            </p>
            <button onClick={() => setActiveTab('dashboard')} className="px-8 py-4 bg-red-600 text-white font-black uppercase text-sm tracking-widest rounded-xl hover:bg-red-700 hover:scale-105 active:scale-95 transition-all relative z-10 shadow-[0_10px_20px_-10px_rgba(220,38,38,0.5)]">
              Voltar ao Meu Portal
            </button>
          </div>
        );
      }
    }

    // Vendedor da central só navega nas telas dele.
    if (user.role === UserRole.COMMERCIAL && !ROLE_NAVIGATION_ITEMS[UserRole.COMMERCIAL].some(item => item.tab === activeTab)) {
      setActiveTab('whatsapp');
      return null;
    }
    // SECURITY GUARD: Strict Teacher Access Check
    if (user.role === UserRole.COORDINATOR && !ROLE_NAVIGATION_ITEMS[UserRole.COORDINATOR].some(item => item.tab === activeTab)) {
      setActiveTab('lesson-quality');
      return null;
    }
    if (user.role === UserRole.TEACHER) {
      const allowedTeacherTabs = ROLE_NAVIGATION_ITEMS[UserRole.TEACHER].map((item) => item.tab);
      if (!allowedTeacherTabs.includes(activeTab)) {
        setActiveTab('dashboard');
        return null;
      }
    }

    // SECURITY GUARD: Strict School Admin Access Check
    // Mantém o diretor dentro do escopo dele (abas de aluno/professor/vendedor
    // não pertencem aqui). Redireciona silenciosamente ao Início.
    if (user.role === UserRole.SCHOOL_ADMIN) {
      // Deriva da navegação, em vez de repetir a lista à mão: era fácil criar
      // tela nova, pôr no menu e esquecer aqui — e ela caía no dashboard sem
      // explicação. 'profile' entra à parte porque é alcançado pelo avatar, não
      // pelo menu.
      const allowedAdminTabs = [...ALL_ADMIN_TAB_IDS, 'profile'];
      if (!allowedAdminTabs.includes(activeTab)) {
        setActiveTab('dashboard');
        return null;
      }
    }

    // Professores ATIVOS (lifecycle_status='active') — usado em tudo que é agenda,
    // agendamento e disparo. Professor suspenso/desligado (offboarded) NÃO deve
    // aparecer no mapa/explorador de agenda nem ser sugerido para novas aulas.
    // A lista COMPLETA (`teachers`) continua indo só para o CRUD de professores
    // (TeacherManagement), onde o diretor precisa ver e reativar os inativos.
    const activeTeachers = teachers.filter(t => ((t as any).lifecycle_status || 'active') === 'active');

    const contentMap: Record<string, React.ReactNode> = {
      'dashboard': user.role === UserRole.SUPER_ADMIN ? <SuperAdminDashboard /> :
        user.role === UserRole.SCHOOL_ADMIN ?
          <SchoolAdminDashboard
            teachers={activeTeachers}
            tenantId={currentTenant?.id}
            userRole={user.role}
            onNavigate={setActiveTab}
            onViewTeacherSchedule={(name) => {
              setExplorerInitialState({ teacherName: name, autoAllocate: false });
              setActiveTab('schedule_explorer');
            }}
          /> :
          user.role === UserRole.STUDENT ? <><TeacherStudentTerms compact /><StudentDashboard user={user} tenantId={currentTenant?.id} /></> :
          user.role === UserRole.SALESPERSON ? <VendorDashboard user={user} tenantId={currentTenant?.id} teachers={activeTeachers} onNavigate={setActiveTab} /> :
            <>
              {/* Funil pós-contratação: pop-up diário de responsabilidades do professor */}
              <TeacherNudges userId={user.id} pendingLessons={pendingLessonsCount} onNavigate={(tab) => { setActiveTab(tab); setIsSidebarOpen(false); }} />
              <StudentOpportunitiesBoard userId={user.id} />
              <TeacherDashboard user={user} tenantId={currentTenant?.id} onNavigate={(tab) => { setActiveTab(tab); setIsSidebarOpen(false); }} />
            </>,

      'approvals': <ContractManagement tenantId={currentTenant?.id} />,
      'payments': <TeacherPayments tenantId={currentTenant?.id} />,
      'pedagogical': <PedagogicalConfig user={user} tenantId={currentTenant?.id} />,
      'learning_paths_builder': <LearningPathsBuilder user={user} tenantId={currentTenant?.id} />,
      'class_skills': <ClassSkillsDashboard user={user} tenantId={currentTenant?.id} />,
      'msg_settings': <TeacherMessageSettings user={user} />,
      'contracts': <ContractManagement tenantId={currentTenant?.id} />,
      'student-payments': <AdminPaymentsList tenantId={currentTenant?.id} />,
      'lesson-history': <LessonHistoryPanel user={user} />,
      'teacher-handbook': <TeacherHandbook userId={user.id} onNavigate={setActiveTab} />,
      'teacher_workflows': <TeacherWorkflows user={user} />,
      'admin_workflows': <AdminWorkflowsPanel user={user} tenantId={currentTenant?.id} />,
      'student_billing': <StudentBilling user={user} />,

      'settings_school': <TenantSettings tenant={currentTenant!} onUpdate={handleUpdateTenant} />,
      'crm': <CRMPage tenantId={currentTenant?.id || ''} desk={deskService} />,
      'desk-team': <DeskTeamPanel tenantId={currentTenant?.id} />,
      'desk-agenda': <DeskAgenda tenantId={currentTenant?.id} />,
      'desk-report': <DeskReport tenantId={currentTenant?.id} />,
      'marketing': <LandingPageBuilder tenantId={currentTenant?.id || ''} />,
      'whatsapp': <WhatsappInbox
        user={user}
        tenantId={currentTenant?.id}
        onUnreadChange={handleWhatsappUnreadChange}
        onOpenConnection={user.role === UserRole.COMMERCIAL ? undefined : () => setActiveTab('automation')}
        desk={deskService}
      />,
      'automation': <WhatsappConfig user={user} tenantId={currentTenant?.id} />,
      'lessons': <LessonLauncher user={user} tenantId={currentTenant?.id} onRefresh={loadAppData} />,
      'pending': <PendingLessons user={user} tenantId={currentTenant?.id} onRegister={() => setActiveTab('lessons')} onRefresh={loadAppData} />,
      'students': <StudentsList tenantId={currentTenant?.id} user={user} teachers={teachers} />,
      'teachers': <TeacherManagement
        teachers={teachers}
        currentTenantId={currentTenant?.id}
        onAddTeacher={(t) => setTeachers([...teachers, t])}
        onEditTeacher={(updated) => setTeachers(teachers.map(t => t.id === updated.id ? updated : t))}
        onViewTeacherSchedule={(name) => {
          setExplorerInitialState({ teacherName: name, autoAllocate: false });
          setActiveTab('schedule_explorer');
        }}
      />,
      'oral-tests': <OralTestsPanel user={user} tenantId={currentTenant?.id} />,
      'schedule_explorer': <TeacherScheduleExplorer
        user={user}
        teachers={activeTeachers}
        initialTeacherName={explorerInitialState?.teacherName}
        autoAllocate={explorerInitialState?.autoAllocate}
        reschedules={reschedules}
        currentTenantId={currentTenant?.id}
        onRefresh={loadAppData}
      />,
      'lesson-advances': <LessonAdvancesManager tenantId={currentTenant?.id} />,
      'temporary-assignments': <TemporaryAssignmentsPanel />,
      'manual-lessons': <ManualLessonEntriesPanel />,
      'schedule': user.role === UserRole.STUDENT ?
        <StudentSchedule user={user} tenantId={currentTenant?.id} /> :
        <TeacherAvailabilityEditor teacherId={user.id} tenantId={currentTenant?.id} />,
      'invoices': <TeacherInvoices user={user} tenantId={currentTenant?.id} />,
      'lesson-planner-ai': <LessonPlannerAI user={user} tenantId={currentTenant?.id} />,
      'lesson-transcripts': <LessonTranscripts onNavigate={setActiveTab} />,
      'financial': user.role === UserRole.STUDENT ? <StudentBilling user={user} /> : <FinancialReport role={user.role} tenantId={currentTenant?.id} />,
      'billing': <SuperAdminDashboard />,
      'tenants': <SuperAdminDashboard />,
      'materials': user.role === UserRole.STUDENT ? <StudentPedagogicalView user={user} tenantId={currentTenant?.id} /> : <PedagogicalConfig user={user} tenantId={currentTenant?.id} />,
      'reschedules': <TeacherReschedules
        reschedules={reschedules}
        students={students}
        onAdd={async (data) => {
          if (!data.id) {
            alert('Selecione uma reposição existente para agendar.');
            return;
          }

          // A RPC aceita id, data, hora e motivo. Aluno, professor, tenant,
          // booking original e fault_type nunca saem do controle do banco.
          // Remarcar (já tinha data) exige motivo — o servidor recusa sem ele.
          const { data: saved, error } = await supabase.rpc('schedule_reschedule', {
            p_reschedule_id: String(data.id),
            p_date: data.date,
            p_time: data.time,
            p_reason: data.reason || null,
          });
          if (error) {
            console.error('Save Reschedule Error:', error);
            alert(error.message === 'motivo_obrigatorio'
              ? 'Remarcar exige um motivo — ele vai para a coordenação e para a família.'
              : `Erro ao salvar reposição: ${error.message}`);
          } else {
            // Coordenação e família recebem o aviso pela fila do servidor
            // (evento da reposição, idempotente) — nada sai do navegador.
            const event = (saved as any)?.event;
            if (event?.em_cima_da_hora) {
              alert('Registrado. Como foi em cima da hora, a coordenação recebe o aviso destacado.');
            }
            loadAppData();
          }
        }}
        onUnschedule={async (id, reason) => {
          const { error } = await supabase.rpc('unschedule_reschedule', { p_reschedule_id: id, p_reason: reason });
          if (error) {
            alert(error.message === 'motivo_obrigatorio' ? 'Desmarcar exige um motivo.' : `Erro ao desmarcar: ${error.message}`);
            return;
          }
          loadAppData();
        }}
      />,
      'evolution': <EvolutionView user={user} />,
      // Só o aluno: a RPC recusa outros papéis (eles têm o dossiê e "Sala e resumo").
      'lesson-records': user.role === UserRole.STUDENT ? <StudentLessonRecords /> : null,
      'profile': <TeacherProfile />,
      'meeting_links': <MeetingLinksView user={user} tenantId={currentTenant?.id} />,
      'live-lessons': <LiveLessonsBoard />,
      'teacher-financials': <TeacherFinancials user={user} tenantId={currentTenant?.id} />,
      'attendance-disputes': <AttendanceDisputes user={user} tenantId={currentTenant?.id} />,
      'lesson-quality': <LessonQualityCenter />,
      'schedule-requests': <ScheduleChangeRequests tenantId={currentTenant?.id} />,
      'quality-contacts': <ContactQualityManager manager />,
      'lesson-sessions': <LessonSessionsPanel tenantId={currentTenant?.id} manager={user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.COORDINATOR} canMarkDocumentation={user.role === UserRole.SCHOOL_ADMIN} focusStudentId={dossierLink.focusStudentId} onFocusClosed={dossierLink.release} />,
      'google-meet': <GoogleMeetSettings tenantId={currentTenant?.id} />,
      'recording-consents': <LessonRecordingConsentsPanel schoolName={currentTenant?.name} />,
      'trial-settlement': <TrialTrainingSettlement user={user} tenantId={currentTenant?.id} />,
      'student-insights': <StudentInsightsBoard user={user} tenantId={currentTenant?.id} />,
      'teacher-insights': <TeacherInsightsBoard user={user} tenantId={currentTenant?.id} />,
      'vendors-mgmt': <VendorManagement user={user} tenantId={currentTenant?.id} />,
      'referral-admin': <ReferralAdmin user={user} tenantId={currentTenant?.id} />,
      'cashflow': <CashflowPanel user={user} tenantId={currentTenant?.id} />,
      'payroll-reconciliation': <PayrollReconciliationPanel user={user} tenantId={currentTenant?.id} />,
      'dre': <DreGerencialPanel user={user} tenantId={currentTenant?.id} />,
      'balancete': <BalanceteProfessores user={user} tenantId={currentTenant?.id} />,
      'reconciliation': <FinancialReconciliation user={user} tenantId={currentTenant?.id} onNavigate={setActiveTab} />,
      'margin': <DirectorMarginPanel user={user} tenantId={currentTenant?.id} />,
      'unit-economics': <UnitEconomicsPanel user={user} />,
      'pricing': <PricingPanel user={user} />,
      'cashflow-projection': <CashflowProjectionPanel />,
      'dre-12m': <DreAnualPanel />,
      'finance-accounts': <ContasPanel />,
      'valuation': <ValuationPanel />,
      'mei-accounting': <MeiPanel tenantId={currentTenant?.id} />,
      'coverage': <CoveragePanel user={user} tenantId={currentTenant?.id} />,
      'ai-costs': <AiCostPanel />,
      'verify-rooms': <MeetingLinkVerifier />,
      'automations': <AutomationPanel user={user} tenantId={currentTenant?.id} />,
      'material-approvals': <MaterialApprovals user={user} tenantId={currentTenant?.id} />,
      'ai-tutor': <StudentAITutor user={user} />,
      'practice': <StudentPracticeHub userId={user.id} tenantId={currentTenant?.id} wolfieConfig={user.wolfieSettings} />,
      'wolfie-lab': <WolfieLab tenantId={currentTenant?.id} />,
      'trials': <TrialsToContracts tenantId={currentTenant?.id} user={user} />,
      'hr': <HRModule user={user} tenantId={currentTenant?.id} />,
      'training': user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.SUPER_ADMIN || (user as any).is_trainer
        ? <TrainingAdmin tenantId={currentTenant?.id || ''} currentUser={user} />
        : <TrainingView user={user} />,
      'referral': <AffiliatePanel user={user} linkedAffiliate={hasLinkedAffiliate} />,
      'recruiting': <div className="max-w-2xl mx-auto py-6 space-y-4">
        <TeacherInviteGenerator tenantId={currentTenant?.id || ''} />
        <VendorInviteGenerator tenantId={currentTenant?.id || ''} />
      </div>,
      'contract_teacher': <><TeacherStudentTerms /><PublicContractView id={user.id} /></>,

      // VENDEDOR tabs
      'vendor_dashboard': <VendorDashboard user={user} tenantId={currentTenant?.id} onNavigate={setActiveTab} />,
      'vendor_guide': <AffiliateGuidePage />,
    };

    const node = contentMap[activeTab] || contentMap['dashboard'];

    // Abas em volta da tela quando o id ativo pertence a um grupo do menu do
    // diretor. Fica AQUI, no fim, e não dentro de cada entrada do contentMap:
    // assim link direto (`onNavigate('dre')`) e clique no menu chegam ao mesmo
    // lugar, e nenhuma das 39 telas precisou ser tocada.
    if (user.role === UserRole.SCHOOL_ADMIN) {
      const grupo = groupForTab(activeTab);
      if (grupo) {
        return (
          <ScreenTabs group={grupo} activeTab={activeTab} onChange={setActiveTab} pendingCounts={pendingCounts}>
            {node}
          </ScreenTabs>
        );
      }
    }
    return node;
  };

  const currentBranding = currentTenant?.branding || {
    logoUrl: '',
    primaryColor: '#002366',
    secondaryColor: '#D32F2F',
    faviconUrl: ''
  };

  if (user.role === UserRole.SUPER_ADMIN) {
    return <SuperAdminDashboard onLogout={handleLogout} />;
  }

  // Layout de topo (copiado do MotoFix): categorias no header + trilho de atalhos
  // à esquerda. Só no desktop — no celular a gaveta e a barra inferior continuam.
  const isTopNav = navLayout === 'top';
  const menuItemsOverride = user.role === UserRole.COORDINATOR
    ? ROLE_NAVIGATION_ITEMS[UserRole.COORDINATOR].filter(item => item.tab !== 'profile').map(item => ({ id: item.tab, label: item.label, icon: Shield, section: 'Qualidade' }))
    : user.role === UserRole.COMMERCIAL
      ? commercialMenuItems
      : undefined;
  const navItems = menuItemsOverride ?? buildMenuItems(user.role, { pendingLessonsCount });
  const navActiveId = activeMenuIdFor(user.role, activeTab, !!menuItemsOverride);

  const appLayout = (
    <div className={`app-shell flex h-dvh max-h-dvh w-full overflow-hidden ${theme === 'dark' ? 'dark' : ''}`}>
      <div className="flex h-full min-h-0 w-full overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans">
        <ModernSidebar
          tenant={{ ...currentTenant, branding: currentBranding } as any}
          user={user}
          menuItemsOverride={menuItemsOverride}
          desktop={!isTopNav}
          activeTab={activeTab}
          setActiveTab={(tab) => {
            setActiveTab(tab);
          }}
          pendingLessonsCount={pendingLessonsCount}
          pendingCounts={pendingCounts}
          onOpenTour={TOUR_ROLES.includes(user.role as string) ? () => { dossierLink.release(); setTourOpen(true); } : undefined}
          onLogout={handleLogout}
          isOpen={isSidebarOpen}
          setIsOpen={setIsSidebarOpen}
          isCollapsed={isSidebarCollapsed}
          setIsCollapsed={setIsSidebarCollapsed}
          theme={theme}
          toggleTheme={toggleTheme}
          tenantMemberships={tenantMemberships}
          onTenantSwitch={handleTenantSwitch}
        />
        {isTopNav && (
          <ShortcutRail
            userId={user.id}
            role={user.role}
            items={navItems}
            currentView={navActiveId}
            onChangeView={setActiveTab}
            pendingCounts={pendingCounts}
          />
        )}

        <main
          ref={mainScrollRef}
          tabIndex={-1}
          aria-label="Conteúdo principal"
          className={`
          app-main-scroll ww-watermark flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-y-auto overflow-x-clip outline-hidden transition-all duration-300 ease-in-out
          ${isSidebarCollapsed ? 'lg:ml-0' : 'lg:ml-0'} 
        `}>
          {/* Top Header inside main */}
          <header className="sticky top-0 z-40 w-full bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800">
            <div className="flex h-16 items-center justify-between px-3 sm:px-6">

              {/* Mobile Toggle */}
              <div className="flex items-center gap-2 lg:hidden min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  className="p-2 -ml-1 shrink-0 text-gray-600 dark:text-gray-400"
                  aria-label="Abrir menu"
                  aria-controls="app-primary-navigation"
                  aria-expanded={isSidebarOpen}
                >
                  <Menu size={22} />
                </button>
                <span className="font-bold text-sm text-gray-800 dark:text-white truncate">
                  {currentTenant?.name || PLATFORM_NAME}
                </span>
              </div>

              {/* Left side: categorias do menu (layout de topo) ou título da página */}
              {isTopNav && (
                <TopNav
                  items={navItems}
                  currentView={navActiveId}
                  onChangeView={setActiveTab}
                  pendingCounts={pendingCounts}
                  className="hidden lg:flex"
                />
              )}
              <div className={isTopNav ? 'hidden' : 'hidden lg:block'}>
                <h2 className="text-lg font-bold text-gray-800 dark:text-gray-100 capitalize">
                  {(() => {
                    const titles: Record<string, string> = {
                      'dashboard': 'Dashboard',
                      'lessons': 'Lançar Aula',
                      'pending': 'Aulas Pendentes',
                      'meeting_links': 'Links de Reunião',
                      'students': 'Alunos',
                      'lesson-planner-ai': 'Planejador IA',
                      'lesson-transcripts': 'Transcrições das aulas',
                      'schedule': 'Agenda',
                      'invoices': 'Notas Fiscais',
                      'teacher-financials': 'Financeiro',
                      'reschedules': 'Reposições',
                      'pedagogical': 'Pedagógico',
                      'materials': 'Materiais',
                      'financial': 'Financeiro',
                      'ai-tutor': brandText('Praticar com o Wolfie'),
                      'practice': 'Minhas Trilhas',
                      'whatsapp': 'WhatsApp',
                      'automation': 'Conexão do WhatsApp',
                      'automations': 'Disparos do WhatsApp',
                      'evolution': 'Evolução',
                      'lesson-records': 'Minhas aulas registradas',
                      'teachers': 'Professores',
                      'oral-tests': 'Testes Orais',
                      'schedule_explorer': 'Explorador de Agenda',
                      'live-lessons': 'Ao vivo',
                      'approvals': 'Acolhimento (Docs)',
                      'payments': 'Pagamentos',
                      'margin': 'Custo e Margem',
                      'unit-economics': 'Margem por plano',
                      'pricing': 'Preços e equilíbrio',
                      'cashflow-projection': 'Caixa projetado',
                      'dre-12m': 'DRE 12 meses',
                      'finance-accounts': 'Contas a pagar e receber',
                      'valuation': 'Valor da empresa',
                      'mei-accounting': 'Contabilidade MEI',
                      'coverage': 'Cobertura de Professor',
                      'settings_school': 'Configurações da Escola',
                      'crm': user.role === UserRole.COMMERCIAL ? 'Meus leads' : 'CRM & Vendas',
                      'desk-team': user.role === UserRole.COMMERCIAL ? 'Respostas rápidas' : 'Equipe de atendimento',
                      'desk-agenda': 'Agenda de vendas',
                      'desk-report': user.role === UserRole.COMMERCIAL ? 'Minha produção' : 'Produção do atendimento',
                      'marketing': 'Páginas & Marketing',
                      'hr': 'Recursos Humanos',
                      'tenants': 'Tenants',
                      'billing': 'Faturamento',
                      'settings': 'Configurações',
                      'profile': 'Meu Perfil',
                      'referral': 'Indicações & Afiliação',
                      'recruiting': 'Recrutamento',
                      'vendors-mgmt': 'Afiliados',
                      'vendor_dashboard': 'Painel do afiliado',
                      'vendor_guide': 'Como funciona'
                    };
                    return titles[activeTab] || activeTab.replace('_', ' ');
                  })()}
                </h2>
              </div>

              {/* Right side actions */}
              <div className="flex items-center gap-1 sm:gap-4 shrink-0">
                <div ref={searchContainerRef} className="hidden md:block relative group">
                  <label htmlFor="app-header-search" className="sr-only">
                    Buscar uma tela do sistema
                  </label>
                  <Search
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 group-focus-within:text-blue-500 transition-colors"
                  />
                  <input
                    ref={searchInputRef}
                    id="app-header-search"
                    type="search"
                    value={searchQuery}
                    placeholder="Buscar uma tela..."
                    autoComplete="off"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-controls="app-header-search-results"
                    aria-expanded={searchOpen}
                    aria-activedescendant={
                      searchOpen && filteredSearchItems[searchActiveIndex]
                        ? `app-search-option-${filteredSearchItems[searchActiveIndex].tab}`
                        : undefined
                    }
                    onFocus={() => setSearchOpen(true)}
                    onChange={(event) => {
                      setSearchQuery(event.target.value);
                      setSearchOpen(true);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    className="pl-9 pr-9 py-2 bg-gray-100 dark:bg-slate-800 rounded-full text-sm border-none focus:ring-2 focus:ring-blue-500/50 w-64 transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchOpen(true);
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-1 top-1/2 -translate-y-1/2 grid size-8 place-content-center rounded-full text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-700 hover:text-gray-700 dark:hover:text-gray-100"
                      aria-label="Limpar busca"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}

                  {searchOpen && (
                    <div
                      id="app-header-search-results"
                      role="listbox"
                      aria-label="Telas disponíveis"
                      className="absolute left-0 right-0 top-full mt-2 max-h-80 overflow-y-auto rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-2xl z-60"
                    >
                      {filteredSearchItems.length === 0 ? (
                        <p role="status" className="px-3 py-5 text-center text-sm text-gray-500 dark:text-slate-400">
                          Nenhuma tela encontrada.
                        </p>
                      ) : (
                        filteredSearchItems.map((item, index) => (
                          <button
                            type="button"
                            id={`app-search-option-${item.tab}`}
                            key={item.tab}
                            role="option"
                            aria-selected={index === searchActiveIndex}
                            onMouseEnter={() => setSearchActiveIndex(index)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => navigateFromSearch(item)}
                            className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors ${
                              index === searchActiveIndex
                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                                : 'text-gray-700 hover:bg-gray-50 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="block text-sm font-bold">{item.label}</span>
                            <span className="block text-[10px] uppercase tracking-wider text-gray-400 dark:text-slate-500">
                              {item.group}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {canSeeDirectorNotifications && (<>
                <button
                  ref={notifButtonRef}
                  type="button"
                  onClick={() => {
                    if (notifOpen) closeNotifications(false);
                    else setNotifOpen(true);
                  }}
                  className="relative p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-400 transition-colors"
                  aria-label={
                    notificationTotal > 0
                      ? `Notificações, ${notificationTotal} ${notificationTotal === 1 ? 'pendência' : 'pendências'}`
                      : 'Notificações, nenhuma pendência'
                  }
                  aria-haspopup="dialog"
                  aria-expanded={notifOpen}
                  aria-controls="app-notifications-panel"
                >
                  <Bell className="w-5 h-5" aria-hidden="true" />
                  {notificationTotal > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center bg-red-500 text-white text-[10px] font-black rounded-full border-2 border-white dark:border-slate-900"
                    >
                      {notificationTotal > 99 ? '99+' : notificationTotal}
                    </span>
                  )}
                </button>

                {notifOpen && createPortal(
                  <>
                    <button
                      type="button"
                      className="fixed inset-0 z-110 cursor-default bg-black/10 sm:bg-transparent"
                      aria-label="Fechar notificações"
                      tabIndex={-1}
                      onClick={() => closeNotifications()}
                    />
                    <div
                      ref={notifPanelRef}
                      id="app-notifications-panel"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="app-notifications-title"
                      tabIndex={-1}
                      style={{
                        top: notifPosition.top,
                        left: notifPosition.left,
                        width: notifPosition.width,
                        maxHeight: `calc(100dvh - ${notifPosition.top + 12}px)`,
                      }}
                      className="fixed z-120 flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl outline-hidden dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 dark:border-slate-800">
                        <div className="min-w-0">
                          <h2 id="app-notifications-title" className="font-black text-sm text-gray-800 dark:text-slate-100">
                            Pendências
                          </h2>
                          {notificationTotal > 0 && (
                            <p className="text-[10px] font-bold text-red-500">
                              {notificationTotal} aguardando ação
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => closeNotifications()}
                          className="grid size-9 shrink-0 place-content-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          aria-label="Fechar notificações"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      </div>
                      {activeNotifications.length === 0 ? (
                        <div className="overflow-y-auto px-4 py-8 text-center text-sm text-gray-400">
                          🎉 Tudo em dia! Nenhuma pendência.
                        </div>
                      ) : (
                        <div className="min-h-0 overflow-y-auto overscroll-contain">
                          {activeNotifications.map((item) => (
                            <button
                              type="button"
                              key={item.key}
                              onClick={() => {
                                setActiveTab(item.tab);
                                setIsSidebarOpen(false);
                                closeNotifications(false);
                                window.requestAnimationFrame(() => mainScrollRef.current?.focus({ preventScroll: true }));
                              }}
                              className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-slate-800 text-left transition-colors border-b border-gray-50 dark:border-slate-800/50 last:border-0"
                            >
                              <span className="text-sm text-gray-700 dark:text-slate-200">{item.label}</span>
                              <span
                                aria-label={`${pendingCounts[item.key]} pendências`}
                                className="shrink-0 min-w-[22px] h-[22px] px-1.5 flex items-center justify-center bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-300 text-xs font-black rounded-full"
                              >
                                {pendingCounts[item.key]}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>,
                  document.body
                )}
                </>)}

                {canToggleNavLayout && (
                  <button
                    type="button"
                    onClick={() => setNavLayout(isTopNav ? 'side' : 'top')}
                    className="hidden lg:inline-flex p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-400 transition-colors"
                    aria-label={isTopNav ? 'Menu na lateral' : 'Menu no topo com atalhos'}
                    title={isTopNav ? 'Menu na lateral' : 'Menu no topo com atalhos'}
                    aria-pressed={isTopNav}
                    data-tour="nav-layout-toggle"
                  >
                    {isTopNav
                      ? <PanelLeft className="w-5 h-5" aria-hidden="true" />
                      : <PanelTop className="w-5 h-5" aria-hidden="true" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleTheme}
                  className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-400 transition-colors"
                  aria-label={theme === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}
                  title={theme === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}
                >
                  {theme === 'light'
                    ? <Moon className="w-5 h-5" aria-hidden="true" />
                    : <Sun className="w-5 h-5" aria-hidden="true" />}
                </button>

                <div className="hidden sm:block h-8 w-px bg-gray-200 dark:bg-gray-700 mx-2" />

                <UserMenu
                  name={user.name}
                  roleLabel={({ SUPER_ADMIN: 'Super Admin', SCHOOL_ADMIN: 'Diretor', TEACHER: 'Professor', STUDENT: 'Aluno' } as Record<string, string>)[user.role] || user.role}
                  avatarUrl={user.avatar}
                  onProfile={() => setActiveTab('profile')}
                  onLogout={handleLogout}
                  onOpenTour={TOUR_ROLES.includes(user.role as string) ? () => { dossierLink.release(); setTourOpen(true); } : undefined}
                  onOpenNews={latestFeatureTourFor(user.role, { recordingMode, linkedAffiliate: hasLinkedAffiliate }) ? () => { const t = latestFeatureTourFor(user.role, { recordingMode, linkedAffiliate: hasLinkedAffiliate }); if (t) { dossierLink.release(); setFeatureTour(t); } } : undefined}
                />
              </div>
            </div>
          </header>

          {/* pb extra no celular: a barra inferior do diretor e do professor é fixa e
              cobriria o fim da tela (o último lançamento, o botão de salvar). */}
          <div className={`p-4 md:p-6 lg:p-8 flex-1 min-h-0 overflow-x-clip ${
            user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.TEACHER ? 'pb-24 lg:pb-8' : ''
          }`}>
            <div className={`mx-auto w-full animate-in fade-in slide-in-from-bottom-4 duration-500 ${['schedule_explorer', 'schedule', 'reschedules', 'whatsapp'].includes(activeTab) ? 'max-w-full px-2' : 'max-w-7xl'}`}>
              <Suspense fallback={
                <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 w-full">
                  <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                  <p className="text-gray-500 font-medium animate-pulse">Carregando módulo...</p>
                </div>
              }>
                {renderContent()}
              </Suspense>
            </div>
          </div>

        </main>
      </div>
      {(user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.SUPER_ADMIN) && <SmartFinder user={user} />}
      {/* Central de Ajuda do professor: sempre à mão, em qualquer tela. */}
      {user.role === UserRole.TEACHER && (
        <Suspense fallback={null}>
          <TeacherSupportCenter onNavigate={(tab) => { setActiveTab(tab); setIsSidebarOpen(false); }} />
        </Suspense>
      )}
      {user.role === UserRole.TEACHER && recordingMode === 'SCHOOL_DEFAULT' && (
        <Suspense fallback={null}>
          <TeacherGoogleConnectionGate key={user.id} onActiveChange={setTeacherGoogleRequired} onLogout={handleLogout} />
        </Suspense>
      )}
      {user.role === UserRole.TEACHER && (
        <Suspense fallback={null}>
          <TeacherContractGate key={user.id} userId={user.id} blocked={teacherGoogleRequired} onActiveChange={setTeacherContractRequired} onLogout={handleLogout} />
        </Suspense>
      )}
      {user.role === UserRole.TEACHER && (
        <Suspense fallback={null}>
          <TeacherStudentTermsGate key={user.id} blocked={teacherGoogleRequired || teacherContractRequired} onActiveChange={setTeacherTermsRequired} onLogout={handleLogout} />
        </Suspense>
      )}
      {tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !dossierLink.holdsTours && TOUR_ROLES.includes(user.role as string) && (
        <Suspense fallback={null}>
          <GuidedTour
            steps={flattenTour(user.role as TourRole)}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            onFinish={async () => {
              // Quem acabou de conhecer o produto viu tudo como novo: as
              // novidades já lançadas não voltam como tour separado.
              await supabase.from('profiles').update({ onboarded: true }).eq('id', user.id);
              await markFeatureToursSeen(pendingFeatureTours(user.role, [], { recordingMode, linkedAffiliate: hasLinkedAffiliate }));
            }}
            onClose={() => setTourOpen(false)}
          />
        </Suspense>
      )}
      {!tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !dossierLink.holdsTours && (
        <Suspense fallback={null}>
          <NationalHolidayNotice key={user.id} userId={user.id} onActiveChange={setHolidayNoticeActive} />
        </Suspense>
      )}
      {/* Número só do financeiro (22/11/2026): aviso único para o aluno. */}
      {user.role === UserRole.STUDENT && !tourOpen && !holidayNoticeActive && !lessonSoonActive && !dossierLink.holdsTours && (
        <Suspense fallback={null}>
          <FinanceNumberNotice key={user.id} userId={user.id} onActiveChange={setFinanceNoticeActive} />
        </Suspense>
      )}
      {/* Aviso da escola (pop-up com "Entendi" gravado no servidor), depois do feriado e da aula começando. */}
      {(user.role === UserRole.STUDENT || user.role === UserRole.TEACHER) && !tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !holidayNoticeActive && !financeNoticeActive && !lessonSoonActive && !dossierLink.holdsTours && (
        <Suspense fallback={null}>
          <PlatformNotice key={user.id} userId={user.id} onActiveChange={setPlatformNoticeActive} />
        </Suspense>
      )}
      {/* Aula começando: aviso 10 min antes, com o link da aula (aluno e professor). */}
      {(user.role === UserRole.STUDENT || user.role === UserRole.TEACHER) && !tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !holidayNoticeActive && (
        <Suspense fallback={null}>
          <LessonStartingSoon key={user.id} userId={user.id} role={user.role === UserRole.STUDENT ? 'STUDENT' : 'TEACHER'} onActiveChange={setLessonSoonActive} />
        </Suspense>
      )}
      {/* Sugestão de plano: 60 a 10 min antes de cada aula, o professor abre o plano da IA. */}
      {user.role === UserRole.TEACHER && !tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !holidayNoticeActive && !lessonSoonActive && !featureTour && !dossierLink.holdsTours && (
        <Suspense fallback={null}>
          <LessonPlanSuggestion key={user.id} userId={user.id} onOpenPlanner={() => setActiveTab('lesson-planner-ai')} onActiveChange={setPlanSuggestionActive} />
        </Suspense>
      )}
      {featureTour && !tourOpen && !teacherGoogleRequired && !teacherTermsRequired && !holidayNoticeActive && !dossierLink.holdsTours && !financeNoticeActive && !lessonSoonActive && !planSuggestionActive && !platformNoticeActive && (
        <Suspense fallback={null}>
          <GuidedTour
            key={featureTour.id}
            steps={flattenFeatureTour(featureTour)}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            onFinish={() => markFeatureToursSeen([featureTour])}
            onClose={() => setFeatureTour(null)}
          />
        </Suspense>
      )}
    </div>
  );

  if (user.role === UserRole.STUDENT) {
    return (
      <ProtectedRoute user={user} onLogout={handleLogout}>
        <StudentProvider userId={user.id} tenantId={user.tenantId} onLogout={handleLogout}>
          {appLayout}
        </StudentProvider>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute user={user} onLogout={handleLogout}>
      {appLayout}
    </ProtectedRoute>
  );
};

export default App;
