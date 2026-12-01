import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  Check,
  ChevronRight,
  Clock3,
  LayoutDashboard,
  Library,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
  Zap,
  GraduationCap,
  ListChecks,
  Wallet, Gift
} from 'lucide-react';
import MaterialsLibrary, { type CollectionItem, type MaterialItem } from '../MaterialsLibrary';
import ModernSidebar, { type SidebarMenuItem } from '../ModernSidebar';
import { applyTenantBranding } from '../../lib/tenant-branding';
import { hubAnnualSavings, hubInstallmentOptions } from '../../supabase/functions/_shared/hub-pricing';
import { HUB_PRICING_PREVIEW, hubInstallmentConfigFrom, withHubPricingPreview } from './hubPricingPreview';
import { TEACHER_OPS_ENABLED, useTeacherOps } from './teacher/store';
import { HUB_STUDIO } from './studio/flag';
import { hubStudioBrandStyle } from './studio/brandTokens';
import './studio/studio.css';
import HubStudioOverview, { type HubStudioTarget } from './studio/HubStudioOverview';
import { HubBookReader, HubShelves, type HubShelfItem } from './studio/HubShelf';
import type { HubCover } from './studio/covers';
const HubNextLesson = React.lazy(() => import('./studio/HubNextLesson'));
const HubStudentsBilling = React.lazy(() => import('./teacher/HubTeacherOps').then((m) => ({ default: m.HubStudentsBilling })));
const HubTeacherSetup = React.lazy(() => import('./teacher/HubTeacherOps').then((m) => ({ default: m.HubTeacherSetup })));

const SETUP_MENU_ID = 'guided-setup';
import { supabase } from '../../lib/supabase';
import HubReferrals, { useHubReferralSummary } from './HubReferrals';
import { UserRole, type Tenant, type TenantMembershipOption, type User as UserType } from '../../types';
import {
  getHubSubscriptionAccessState,
  hubSubscriptionHasCurrentAccess,
  isHubCatalogReady,
  isHubPlanAvailableToAudience,
  openHubContent,
  trackHubEvent,
} from './hubService';
import type {
  HubAccountSummary,
  HubBillingCycle,
  HubBootstrap,
  HubCheckoutIntent,
  HubContentItem,
  HubPlan,
  HubSettings,
} from './types';
import HubCheckoutDialog from './HubCheckoutDialog';
import HubLibraryFilters, { EMPTY_HUB_CATALOG_FILTERS, filterHubCatalog, type HubCatalogFilters } from './HubLibraryFilters';
import HubLibraryViewer, { HUB_VIEW_ONLY, openViewerSession, type ViewerSessionInfo } from './HubLibraryViewer';
import GuidedTour from '../tour/GuidedTour';
import { HUB_FASE2_TOUR_ID, HUB_FASE2_TOUR_STEPS, useHubFeatureTour } from './hubFeatureTour';
import HubPersonalization from './HubPersonalization';
import { hubDisplayTitle } from './hubDisplayTitle';
import { resolveSystemAppUrl } from './hubRoutes';

const HubEducatorPlanner = React.lazy(() => import('./HubEducatorPlanner'));
const HubMaterialGenerator = React.lazy(() => import('./HubMaterialGenerator'));
const HubToolsCatalog = React.lazy(() => import('./HubToolsCatalog'));
const HubCefrChecker = React.lazy(() => import('./HubCefrChecker'));
const HubAuthenticAdapter = React.lazy(() => import('./HubAuthenticAdapter'));
const HubLearnersPanel = React.lazy(() => import('./HubLearnersPanel'));
const HubStudentDesk = React.lazy(() => import('./HubStudentDesk'));
const HubWolfieStudio = React.lazy(() => import('./HubWolfieStudio'));

export type HubTab = 'overview' | 'library' | 'educator' | 'students' | 'wolfie' | 'saas' | 'plans' | 'desk' | 'referrals';

interface HubPortalProps {
  bootstrap: HubBootstrap;
  accounts?: HubAccountSummary[];
  plans: HubPlan[];
  settings: HubSettings;
  content: HubContentItem[];
  userId: string;
  userEmail: string;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
  onSwitchAccount?: (accountId?: string) => void | Promise<void>;
  initialPlanIntent?: HubCheckoutIntent | null;
  initialTab?: HubTab;
  onPlanIntentConsumed?: () => void;
}

const BRAND_LOGO = HUB_STUDIO ? '/assets/brand/wise-wolf-logo-light-20261130.webp' : 'https://wisewolflanguage.com.br/logo.png';

const NAV_ITEMS: Array<SidebarMenuItem & { id: HubTab }> = [
  { id: 'desk', label: 'Meus estudos', icon: GraduationCap, primary: true },
  { id: 'overview', label: 'Início', icon: LayoutDashboard, primary: true },
  { id: 'library', label: 'Biblioteca', icon: Library, primary: true },
  { id: 'educator', label: 'Educador IA', icon: Sparkles },
  { id: 'students', label: 'Alunos', icon: Wallet, primary: true },
  { id: 'wolfie', label: 'Wolfie', icon: Bot, primary: true },
  { id: 'saas', label: 'Para escolas', icon: Building2 },
  { id: 'plans', label: 'Planos', icon: BarChart3 },
  { id: 'referrals', label: 'Indicações', icon: Gift },
];

const usageLabel = (used = 0, limit?: number | null) =>
  limit == null ? `${used} usados · ilimitado` : `${used} de ${limit}`;

const entitlementRemaining = (bootstrap: HubBootstrap, key: string) => {
  const entitlement = bootstrap.entitlements[key];
  if (!entitlement) return 0;
  if (entitlement.limit == null) return null;
  return Math.max(entitlement.limit - (entitlement.used || 0), 0);
};

const friendlyAccessError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('USAGE_LIMIT_REACHED')) return 'Você chegou ao limite deste recurso. Escolha um plano para continuar.';
  if (message.includes('FEATURE_NOT_INCLUDED')) return 'Este recurso não está incluído no seu plano atual.';
  if (message.includes('SUBSCRIPTION_REQUIRED')) return 'Seu teste terminou. Escolha um plano para continuar.';
  if (message.includes('CONTENT_ASSET_UNAVAILABLE')) return 'Este arquivo ainda está sendo preparado pela curadoria.';
  if (message.includes('CONTENT_VIEW_ONLY')) return 'Este material abre só dentro do Hub. Atualize a página para usar o visualizador.';
  if (message.includes('VIEWER_RATE_LIMITED')) return 'Muitas páginas em pouco tempo. Aguarde um minuto e tente de novo.';
  return 'Não foi possível abrir este conteúdo agora.';
};

const HubModuleLoading = () => (
  <div role="status" className="flex min-h-80 items-center justify-center gap-3 rounded-[2.5rem] border border-brand-border bg-brand-surface text-sm font-bold text-brand-muted">
    <RefreshCw className="animate-spin text-tenant-primary" size={18} /> Preparando módulo nativo...
  </div>
);

const UsageCard: React.FC<{
  label: string;
  used?: number;
  limit?: number | null;
  icon: React.ElementType;
}> = ({ label, used = 0, limit, icon: Icon }) => {
  const percentage = limit == null ? 10 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className="rounded-3xl border border-brand-border bg-brand-surface p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <div className="grid size-10 place-items-center rounded-2xl bg-tenant-primary/10 text-tenant-primary"><Icon size={19} /></div>
        <span className="text-xs font-black text-brand-muted">{usageLabel(used, limit)}</span>
      </div>
      <p className="mt-4 font-black text-brand-text">{label}</p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-brand-surface-2"><div className="h-full rounded-full bg-tenant-primary" style={{ width: `${percentage}%` }} /></div>
    </div>
  );
};

const HubOverview: React.FC<{
  bootstrap: HubBootstrap;
  canUseEducator: boolean;
  onNavigate: (tab: HubTab) => void;
}> = ({ bootstrap, canUseEducator, onNavigate }) => {
  const accessState = getHubSubscriptionAccessState(bootstrap.subscription);
  const hasCurrentAccess = hubSubscriptionHasCurrentAccess(accessState);
  const trialEnd = bootstrap.subscription?.trial_ends_at;
  const daysLeft = accessState === 'ACTIVE_TRIAL' && trialEnd ? Math.max(1, Math.ceil((new Date(trialEnd).getTime() - Date.now()) / 86_400_000)) : null;
  const preview = bootstrap.entitlements['library.preview'];
  const ai = bootstrap.entitlements['educator_ai.generate'];
  const wolfie = bootstrap.entitlements['wolfie.turn'];
  const preferences = bootstrap.memberProfile || {};
  const displayName = bootstrap.memberProfile?.display_name || bootstrap.account.name;
  return (
    <div className="space-y-7">
      <section className="rounded-[2.25rem] border border-brand-border bg-brand-surface p-7 shadow-xs sm:p-10">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full bg-tenant-primary/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-tenant-primary">
            <Zap size={12} /> {hasCurrentAccess ? 'Plano' : 'Última experiência'} {bootstrap.plan?.name || 'Wise Wolf Hub'}
          </div>
          <h1 className="mt-5 text-3xl font-black tracking-tight text-brand-text sm:text-5xl">Olá, {displayName.split(' ')[0]}. Seu próximo avanço começa pelo contexto.</h1>
          <p className="mt-4 max-w-2xl leading-7 text-brand-muted">{preferences.goal || 'Explore materiais, prepare uma aula com IA ou pratique com o Wolfie. Cada experiência aprende com suas escolhas.'}</p>
          {preferences.role && <p className="mt-3 text-xs font-black uppercase tracking-[0.14em] text-tenant-primary">Experiência calibrada para: {preferences.role}</p>}
          <div className="mt-7 flex flex-wrap gap-3">
            {hasCurrentAccess ? (
              <>
                <button onClick={() => onNavigate('library')} className="rounded-2xl bg-tenant-primary px-5 py-3 text-sm font-black text-white">Explorar biblioteca</button>
                {canUseEducator && <button onClick={() => onNavigate('educator')} className="rounded-2xl border border-brand-border bg-brand-surface-2 px-5 py-3 text-sm font-black text-brand-text">Criar com IA</button>}
                <button onClick={() => onNavigate('wolfie')} className="rounded-2xl border border-brand-border bg-brand-surface-2 px-5 py-3 text-sm font-black text-brand-text">Praticar com o Wolfie</button>
              </>
            ) : (
              <button onClick={() => onNavigate('plans')} className="rounded-2xl bg-tenant-primary px-5 py-3 text-sm font-black text-white">Escolher plano e retomar</button>
            )}
          </div>
        </div>
      </section>

      {accessState === 'ACTIVE_TRIAL' && (
        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-2xl bg-amber-100 text-amber-700"><Clock3 size={20} /></div>
            <div><p className="font-black text-amber-950">Seu teste está ativo</p><p className="text-sm text-amber-800">{daysLeft} {daysLeft === 1 ? 'dia restante' : 'dias restantes'} para experimentar o Hub.</p></div>
          </div>
          <button onClick={() => onNavigate('plans')} className="rounded-xl bg-amber-900 px-4 py-2.5 text-xs font-black text-white">Ver planos</button>
        </div>
      )}

      {(accessState === 'EXPIRED' || accessState === 'NONE') && (
        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-rose-200 bg-rose-50 p-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-2xl bg-rose-100 text-rose-700"><Clock3 size={20} /></div>
            <div><p className="font-black text-rose-950">Seu acesso precisa de um plano</p><p className="text-sm text-rose-800">Escolha a experiência ideal para retomar materiais e inteligência imediatamente após a confirmação.</p></div>
          </div>
          <button onClick={() => onNavigate('plans')} className="rounded-xl bg-rose-900 px-4 py-2.5 text-xs font-black text-white">Escolher plano</button>
        </div>
      )}

      <div className={`grid gap-4 ${canUseEducator ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <UsageCard label="Acessos à biblioteca" used={preview?.used} limit={preview?.limit} icon={BookOpen} />
        {canUseEducator && <UsageCard label="Gerações com IA" used={ai?.used} limit={ai?.limit} icon={Sparkles} />}
        <UsageCard label="Interações Wolfie" used={wolfie?.used} limit={wolfie?.limit} icon={Bot} />
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        {[
          { tab: 'library' as HubTab, title: 'Encontre o material certo', text: 'Use nível e nicho para chegar mais rápido ao conteúdo.', icon: Library },
          { tab: 'educator' as HubTab, title: 'Prepare uma aula', text: 'Transforme um objetivo em uma sequência prática.', icon: Sparkles },
          { tab: 'wolfie' as HubTab, title: 'Viva uma situação real', text: 'Entre no universo recomendado para seu objetivo, profissão e nível.', icon: Bot },
        ].filter(({ tab }) => tab !== 'educator' || canUseEducator).map(({ tab, title, text, icon: Icon }) => (
          <button key={tab} onClick={() => onNavigate(tab)} className="rounded-3xl border border-brand-border bg-brand-surface p-6 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-lg">
            <Icon className="text-tenant-primary" />
            <h2 className="mt-5 text-xl font-black text-brand-text">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-brand-muted">{text}</p>
            <span className="mt-5 flex items-center gap-1 text-xs font-black text-tenant-primary">Começar <ChevronRight size={15} /></span>
          </button>
        ))}
      </section>
    </div>
  );
};

// Educador IA: ferramentas por habilidade, gerador, verificador CEFR, adaptação,
// planner e alunos. Cotas: `educator_ai.generate` (ferramentas, gerador e
// planner), `educator_ai.cefr_check` e `educator_ai.adapt`. Antes eram duas:
// o gerador de material por nicho × nível (sem aluno — é o produto de entrada)
// e o planner de aula (com perfil de aluno). Uma aba, um seletor.
// Fase 2 (23/11/2026): ferramentas por habilidade, verificador CEFR e adaptação
// de material autêntico entram como modos da mesma aba.
type HubEducatorMode = 'next' | 'tools' | 'materials' | 'cefr' | 'adapt' | 'planner' | 'learners';

const HubEducatorWorkspace: React.FC<{
  bootstrap: HubBootstrap;
  userId?: string;
  userEmail: string;
  onRefresh: () => Promise<void>;
  onUpgrade: () => void;
  studio?: boolean;
  initialMode?: HubEducatorMode;
}> = ({ bootstrap, userId, userEmail, onRefresh, onUpgrade, studio = false, initialMode }) => {
  const [mode, setMode] = useState<HubEducatorMode>(initialMode ?? (studio ? 'next' : 'tools'));
  useEffect(() => { if (initialMode) setMode(initialMode); }, [initialMode]);
  const tour = useHubFeatureTour(studio ? undefined : userId, HUB_FASE2_TOUR_ID);
  return (
    <div className="space-y-5">
      {tour.pending && (
        <GuidedTour
          steps={HUB_FASE2_TOUR_STEPS}
          activeTab={mode}
          setActiveTab={(value) => setMode(value as HubEducatorMode)}
          onFinish={tour.markSeen}
          onClose={tour.close}
        />
      )}
      <div role="tablist" aria-label="Ferramentas do Educador IA" data-tour="hub-educator-modes" className="flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-brand-border bg-brand-surface p-1 print:hidden sm:inline-flex">
        {((studio ? [
          ['next', 'Criar aula'],
          ['materials', 'Minhas aulas'],
          ['adapt', 'Adaptar link ou print'],
          ['cefr', 'Checar nível'],
        ] : [
          ['tools', 'Ferramentas'],
          ['materials', 'Gerar material'],
          ['cefr', 'Verificar nível'],
          ['adapt', 'Adaptar material'],
          ['planner', 'Planner de aula'],
          ['learners', 'Meus alunos'],
        ]) as Array<[HubEducatorMode, string]>).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => setMode(value)}
            className={`shrink-0 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-black transition ${mode === value ? 'bg-tenant-primary text-white' : 'text-brand-muted hover:text-brand-text'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <React.Suspense fallback={<HubModuleLoading />}>
        {mode === 'next'
          ? <HubNextLesson bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={onUpgrade} onOpenMaterials={() => setMode('materials')} onAdaptLink={() => setMode('adapt')} />
          : mode === 'tools'
          ? <HubToolsCatalog bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={onUpgrade} />
          : mode === 'cefr'
            ? <HubCefrChecker bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={onUpgrade} />
            : mode === 'adapt'
              ? <HubAuthenticAdapter bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={onUpgrade} />
              : mode === 'materials'
          ? <HubMaterialGenerator bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={onUpgrade} />
          : mode === 'learners'
            ? <HubLearnersPanel bootstrap={bootstrap} />
            : <HubEducatorPlanner bootstrap={bootstrap} userEmail={userEmail} onRefresh={onRefresh} onUpgrade={onUpgrade} />}
      </React.Suspense>
    </div>
  );
};

const HubLibrary: React.FC<{
  bootstrap: HubBootstrap;
  content: HubContentItem[];
  onRefresh: () => Promise<void>;
  onUpgrade: () => void;
  studio?: boolean;
}> = ({ bootstrap, content, onRefresh, onUpgrade, studio = false }) => {
  const [shelfGroup, setShelfGroup] = useState<'level' | 'skill'>('level');
  const [reading, setReading] = useState<{ item: HubShelfItem; cover: HubCover } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ contentId: string; title: string; asset: 'FULL' | 'PREVIEW'; info: ViewerSessionInfo } | null>(null);
  const [error, setError] = useState('');
  const openRequestEpochRef = useRef(0);
  const hasFullAccess = entitlementRemaining(bootstrap, 'library.full_access') === null;
  const remainingPreviews = entitlementRemaining(bootstrap, 'library.preview');

  useEffect(() => () => {
    openRequestEpochRef.current += 1;
  }, [bootstrap.account.id]);

  // O catálogo do Hub é o MESMO módulo da escola (`MaterialsLibrary`): busca,
  // agrupamento por pasta/nível/nicho e os cards vêm de lá, sem cópia de layout.
  // Só o que é específico do Hub fica aqui — franquia, prévia e a abertura
  // assinada. `file_url` de propósito NÃO é mapeado: no Hub o caminho do arquivo
  // nunca chega ao navegador.
  const [filters, setFilters] = useState<HubCatalogFilters>(EMPTY_HUB_CATALOG_FILTERS);
  const filtered = useMemo(() => filterHubCatalog(content, filters), [content, filters]);
  const materials = useMemo<MaterialItem[]>(() => filtered.map((item) => ({
    id: item.id,
    title: hubDisplayTitle(item.title),
    type: item.content_type,
    level_tag: item.level_tag || undefined,
    niche: item.niche,
    collection_id: item.collection_id ?? null,
    part_number: item.part_number ?? null,
  })), [filtered]);

  const collections = useMemo<CollectionItem[]>(() => {
    const seen = new Map<string, CollectionItem>();
    for (const item of filtered) {
      if (!item.collection_id || seen.has(item.collection_id)) continue;
      seen.set(item.collection_id, {
        id: item.collection_id,
        title: item.collection_name ? hubDisplayTitle(item.collection_name) : 'Coleção',
        niche: item.niche,
        level_tag: item.level_tag || undefined,
        cover_url: item.cover_url,
      });
    }
    return [...seen.values()];
  }, [filtered]);

  const openMaterial = async (material: MaterialItem) => {
    const item = content.find((candidate) => candidate.id === material.id);
    if (!item) return;
    const asset = hasFullAccess ? 'FULL' : 'PREVIEW';
    if (asset === 'PREVIEW' && !item.preview_enabled) {
      setError('Este material não possui amostra. Ele fica disponível nos planos com biblioteca completa.');
      return;
    }
    const requestEpoch = ++openRequestEpochRef.current;
    if (HUB_VIEW_ONLY) {
      // Só leitura: nenhuma aba nova nem link para o arquivo; as páginas abrem no visualizador do Hub.
      setOpeningId(item.id);
      setError('');
      try {
        const info = await openViewerSession(bootstrap.account.id, item.id, asset);
        if (requestEpoch !== openRequestEpochRef.current) return;
        setViewer({ contentId: item.id, title: hubDisplayTitle(item.title), asset, info });
        await onRefresh();
      } catch (caught) {
        if (requestEpoch !== openRequestEpochRef.current) return;
        setError(friendlyAccessError(caught));
      } finally {
        if (requestEpoch === openRequestEpochRef.current) setOpeningId(null);
      }
      return;
    }
    // A aba abre AQUI, ainda dentro do toque: o Safari do iPhone bloqueia
    // window.open feito depois de um await. Ela recebe o endereço quando a
    // URL assinada chega, ou é fechada se o pedido falhar ou ficar velho.
    const pendingTab = window.open('', '_blank');
    try {
      if (pendingTab) pendingTab.document.title = 'Abrindo material…';
    } catch {
      // aba de outra origem ou já fechada
    }
    const closePendingTab = () => {
      try {
        pendingTab?.close();
      } catch {
        // aba já fechada pelo usuário
      }
    };
    setOpeningId(item.id);
    setError('');
    try {
      const { signedUrl } = await openHubContent(bootstrap.account.id, item.id, asset);
      if (requestEpoch !== openRequestEpochRef.current) {
        closePendingTab();
        return;
      }
      if (!pendingTab) {
        // Pop-up do toque bloqueado: tenta do jeito de antes.
        window.open(signedUrl, '_blank', 'noopener,noreferrer');
      } else if (!pendingTab.closed) {
        pendingTab.opener = null;
        pendingTab.location.replace(signedUrl);
      }
      // Aba fechada pelo usuário durante a espera: não reabre.
      await onRefresh();
    } catch (caught) {
      closePendingTab();
      if (requestEpoch !== openRequestEpochRef.current) return;
      setError(friendlyAccessError(caught));
    } finally {
      if (requestEpoch === openRequestEpochRef.current) setOpeningId(null);
    }
  };

  if (studio) {
    const shelfItems: HubShelfItem[] = filtered.map((item) => ({ id: item.id, title: hubDisplayTitle(item.title), level_tag: item.level_tag, niche: item.niche, skills: Array.isArray(item.skills) ? item.skills : [] }));
    const readingMaterial = reading ? materials.find((m) => m.id === reading.item.id) : undefined;
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <span className="hs-kicker">Biblioteca Wise Wolf</span>
            <h1 style={{ fontSize: 'clamp(30px, 3.4vw, 46px)', fontWeight: 700, marginTop: 4 }}>Sua estante de aulas</h1>
            <p style={{ color: 'var(--hs-muted)', marginTop: 4 }}>{filtered.length} de {content.length} aulas · {hasFullAccess ? 'acervo completo no seu plano' : `${remainingPreviews ?? 0} prévias no seu teste`}</p>
          </div>
          <div role="group" aria-label="Organizar prateleiras" className="hs-chip" style={{ padding: 4, gap: 4 }}>
            {(['level', 'skill'] as const).map((g) => <button key={g} type="button" aria-pressed={shelfGroup === g} onClick={() => setShelfGroup(g)} className="hs-btn hs-btn--sm" style={shelfGroup === g ? { background: 'var(--hs-grad)', color: 'var(--hs-on-accent)', borderColor: 'transparent' } : { background: 'transparent', borderColor: 'transparent' }}>{g === 'level' ? 'Por nível' : 'Por habilidade'}</button>)}
          </div>
        </div>
        {!hasFullAccess && <button type="button" onClick={onUpgrade} className="hs-btn hs-btn--primary" style={{ marginTop: 14 }}>Liberar biblioteca completa</button>}
        {error && <p role="alert" className="hs-card" style={{ marginTop: 14, padding: 12, fontWeight: 700 }}>{error} <button type="button" onClick={onUpgrade} style={{ color: 'var(--hs-accent-text)' }}>Ver planos</button></p>}
        {content.some((item) => Array.isArray(item.skills)) && <div style={{ marginTop: 18 }}><HubLibraryFilters value={filters} onChange={setFilters} total={content.length} shown={filtered.length} /></div>}
        {shelfItems.length ? <HubShelves items={shelfItems} group={shelfGroup} onOpen={(item, cover) => setReading({ item, cover })} />
          : <p className="hs-card" style={{ marginTop: 20 }}>{content.length ? 'Nenhuma aula com esses filtros. Limpe um filtro ou crie uma aula no Educador IA.' : 'As aulas aparecem aqui depois da validação de autoria e licença.'}</p>}
        {viewer && <HubLibraryViewer title={viewer.title} accountId={bootstrap.account.id} contentId={viewer.contentId} asset={viewer.asset} initial={viewer.info} onClose={() => setViewer(null)} />}
        {reading && (
          <HubBookReader item={reading.item} cover={reading.cover} onClose={() => setReading(null)}>
            <p style={{ fontSize: 14, opacity: .85 }}>{HUB_VIEW_ONLY ? 'Aula pronta com leitura, prática e gabarito. Abra para usar dentro do Hub, página por página.' : 'Aula pronta com leitura, prática e gabarito. Abra o PDF para usar em aula ou imprimir.'}</p>
            <div style={{ marginTop: 'auto', display: 'grid', gap: 8 }}>
              <button type="button" className="hs-btn hs-btn--primary" disabled={!readingMaterial || openingId === reading.item.id} onClick={() => { if (readingMaterial) void openMaterial(readingMaterial); }}>{openingId === reading.item.id ? 'Abrindo…' : hasFullAccess ? 'Abrir aula' : 'Ver prévia'}</button>
            </div>
          </HubBookReader>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-tenant-primary">Acervo licenciado</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-brand-text sm:text-4xl">Biblioteca Wise Wolf</h1>
          <p className="mt-2 text-brand-muted">{hasFullAccess ? 'Seu plano libera o acervo completo.' : `${remainingPreviews ?? 0} ${(remainingPreviews ?? 0) === 1 ? 'prévia disponível' : 'prévias disponíveis'} no seu teste.`}</p>
        </div>
        {!hasFullAccess && <button onClick={onUpgrade} className="rounded-2xl bg-tenant-primary px-5 py-3 text-sm font-black text-white">Liberar biblioteca completa</button>}
      </div>
      {error && <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900"><span>{error}</span><button onClick={onUpgrade} className="shrink-0 text-tenant-primary">Ver planos</button></div>}
      {openingId && <p className="mt-4 text-sm font-bold text-brand-muted">Liberando acesso ao material...</p>}
      {content.some((item) => Array.isArray(item.skills)) && (
        <div className="mt-6">
          <HubLibraryFilters value={filters} onChange={setFilters} total={content.length} shown={filtered.length} />
        </div>
      )}
      {viewer && <HubLibraryViewer title={viewer.title} accountId={bootstrap.account.id} contentId={viewer.contentId} asset={viewer.asset} initial={viewer.info} onClose={() => setViewer(null)} />}
      <div className="mt-7">
        <MaterialsLibrary
          materials={materials}
          collections={collections.length > 0 ? collections : undefined}
          onOpenMaterial={openMaterial}
          emptyText={content.length > 0 && filtered.length === 0
            ? 'Nenhum material com esses filtros. Limpe um filtro ou gere um material sob medida no Educador IA.'
            : 'Os materiais só são publicados depois da validação de autoria e licença. O catálogo aparece aqui automaticamente.'}
        />
      </div>
    </div>
  );
};

const money = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const HubPlans: React.FC<{
  plans: HubPlan[];
  settings: HubSettings;
  accountId: string;
  accountAudience: HubBootstrap['account']['audience'];
  activePlan?: string;
  activeBillingCycle?: HubBillingCycle | null;
  isManager: boolean;
  accountName: string;
  email: string;
  initialPlanIntent?: HubCheckoutIntent | null;
  onPlanIntentConsumed?: () => void;
  catalogReady: boolean;
}> = ({ plans, settings, accountId, accountAudience, activePlan, activeBillingCycle, isManager, accountName, email, initialPlanIntent, onPlanIntentConsumed, catalogReady }) => {
  const paidPlans = useMemo(() => plans.filter((plan) => plan.code !== 'DISCOVERY' && isHubPlanAvailableToAudience(plan, accountAudience)).map((plan) => withHubPricingPreview(plan)), [accountAudience, plans]);
  const installmentConfig = useMemo(() => hubInstallmentConfigFrom(settings.metadata), [settings.metadata]);
  const [displayCycle, setDisplayCycle] = useState<HubBillingCycle>(activeBillingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY');
  const bestYearlySavingPct = useMemo(() => Math.max(0, ...paidPlans.map((plan) => {
    const monthly = Number(plan.price_monthly || 0);
    const yearly = Number(plan.price_yearly || 0);
    return monthly > 0 && yearly > 0 ? Math.round((hubAnnualSavings(monthly, yearly) / (monthly * 12)) * 100) : 0;
  })), [paidPlans]);
  const [checkoutSelection, setCheckoutSelection] = useState<{ plan: HubPlan; billingCycle?: HubBillingCycle } | null>(null);
  const processedIntentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialPlanIntent) return;
    const intentKey = `${initialPlanIntent.planCode}:${initialPlanIntent.billingCycle}:${initialPlanIntent.expiresAt}`;
    if (processedIntentRef.current === intentKey) return;
    const intendedPlan = paidPlans.find((plan) => plan.code === initialPlanIntent.planCode);
    if (!intendedPlan || intendedPlan.audience === 'INSTITUTION' || intendedPlan.metadata?.sales_assisted === true) {
      processedIntentRef.current = intentKey;
      onPlanIntentConsumed?.();
      return;
    }
    if (!isManager) return;
    processedIntentRef.current = intentKey;
    const intendedPrice = Number(initialPlanIntent.billingCycle === 'YEARLY' ? intendedPlan.price_yearly : intendedPlan.price_monthly);
    onPlanIntentConsumed?.();
    if (!catalogReady || intendedPrice <= 0 || (intendedPlan.code === activePlan && initialPlanIntent.billingCycle === activeBillingCycle)) return;
    void trackHubEvent('plan_interest', 'hub_marketing_intent', {
      planCode: intendedPlan.code,
      billingCycle: initialPlanIntent.billingCycle,
    }, accountId);
    setCheckoutSelection({ plan: intendedPlan, billingCycle: initialPlanIntent.billingCycle });
  }, [accountId, activeBillingCycle, activePlan, catalogReady, initialPlanIntent, isManager, onPlanIntentConsumed, paidPlans]);
  useEffect(() => {
    if (!catalogReady) setCheckoutSelection(null);
  }, [catalogReady]);
  const choose = async (plan: HubPlan) => {
    if (!isManager) return;
    const salesAssisted = plan.audience === 'INSTITUTION' || plan.metadata?.sales_assisted === true;
    if (!catalogReady && !salesAssisted) return;
    await trackHubEvent('plan_interest', 'hub_plans', { planCode: plan.code }, accountId);
    if (salesAssisted) {
      const fallbackPath = `/new-saas?hub_plan=${encodeURIComponent(plan.code)}`;
      if (settings.support_url) window.open(resolveSystemAppUrl(settings.support_url, fallbackPath), '_blank', 'noopener,noreferrer');
      else window.location.href = resolveSystemAppUrl(fallbackPath);
      return;
    }
    setCheckoutSelection({ plan, billingCycle: displayCycle });
  };
  return (
    <div>
      <div className="text-center">
        <p className="text-xs font-black uppercase tracking-[0.18em] text-tenant-primary">Planos</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight text-brand-text">Cresça no seu ritmo</h1>
        <p className="mx-auto mt-3 max-w-2xl text-brand-muted">Comece com uma ferramenta e evolua para a operação escolar completa sem trocar de ecossistema.</p>
      </div>
      {HUB_PRICING_PREVIEW && <p role="note" className="mx-auto mt-5 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-3 text-center text-xs font-bold leading-5 text-amber-900">Prévia de staging: preços novos e parcelamento de exemplo. Nenhuma cobrança é criada aqui.</p>}
      <div className="mt-7 flex justify-center">
        <div role="radiogroup" aria-label="Ciclo de cobrança" className="inline-flex rounded-full border border-brand-border bg-brand-surface-2 p-1">
          {(['MONTHLY', 'YEARLY'] as const).map((cycle) => (
            <button key={cycle} type="button" role="radio" aria-checked={displayCycle === cycle} onClick={() => setDisplayCycle(cycle)} className={`rounded-full px-5 py-2.5 text-sm font-black transition ${displayCycle === cycle ? 'bg-tenant-primary text-white shadow' : 'text-brand-muted'}`}>
              {cycle === 'MONTHLY' ? 'Mensal' : 'Anual'}
              {cycle === 'YEARLY' && bestYearlySavingPct > 0 && <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${displayCycle === cycle ? 'bg-white/20' : 'bg-emerald-100 text-emerald-700'}`}>-{bestYearlySavingPct}%</span>}
            </button>
          ))}
        </div>
      </div>
      {!isManager && <p className="mx-auto mt-6 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center text-sm font-bold leading-6 text-amber-900">Somente o responsável ou um administrador pode contratar ou trocar o plano. Fale com o responsável desta conta para continuar.</p>}
      {!catalogReady && <p role="status" className="mx-auto mt-6 max-w-2xl rounded-2xl border border-sky-200 bg-sky-50 p-4 text-center text-sm font-bold leading-6 text-sky-950 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100"><span className="block font-black">Catálogo em curadoria · abertura em breve</span>O teste gratuito e as assinaturas do Hub Core permanecem fechados até a publicação do acervo validado. Wolfie e School OS continuam disponíveis normalmente.</p>}
      <div className="mt-9 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {paidPlans.map((plan) => {
          const salesAssisted = plan.audience === 'INSTITUTION' || plan.metadata?.sales_assisted === true;
          const monthlyPrice = Number(plan.price_monthly || 0);
          const yearlyPrice = Number(plan.price_yearly || 0);
          const yearlySavings = hubAnnualSavings(monthlyPrice, yearlyPrice);
          const showYearly = displayCycle === 'YEARLY' && yearlyPrice > 0;
          const maxInstallment = installmentConfig.enabled ? hubInstallmentOptions(yearlyPrice, installmentConfig).at(-1) : undefined;
          const isCurrentPlan = plan.code === activePlan;
          const alternativeCycleAvailable = isCurrentPlan && (
            (activeBillingCycle === 'MONTHLY' && Number(plan.price_yearly || 0) > 0) ||
            (activeBillingCycle === 'YEARLY' && Number(plan.price_monthly || 0) > 0)
          );
          const checkoutUnavailable = (!catalogReady && !salesAssisted) || (isCurrentPlan && !alternativeCycleAvailable);
          return (
            <article key={plan.id} className={`rounded-4xl border bg-brand-surface p-6 text-brand-text ${isCurrentPlan ? 'border-emerald-500 ring-4 ring-emerald-500/10' : plan.metadata?.popular === true ? 'border-tenant-primary shadow-xl shadow-tenant-primary/10' : 'border-brand-border'}`}>
              <div className="flex items-center justify-between">
                <p className="font-black text-tenant-primary">{plan.name}</p>
                {isCurrentPlan && <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-black text-emerald-700">ATUAL</span>}
              </div>
              {salesAssisted ? <p className="mt-4 text-3xl font-black">Sob medida</p> : showYearly ? (
                <div className="mt-4" data-testid={`hub-plan-yearly-${plan.code}`}>
                  <p className="flex flex-wrap items-baseline gap-x-1"><span className="text-2xl font-black [overflow-wrap:anywhere]">R$ {money(yearlyPrice)}</span><span className="text-sm text-brand-muted">/ano</span></p>
                  <p className="mt-1 text-xs font-bold text-brand-muted">equivale a R$ {money(yearlyPrice / 12)}/mês · <s>R$ {money(monthlyPrice * 12)}</s></p>
                  {yearlySavings > 0 && <p className="mt-1 text-xs font-black text-emerald-700">Economia de R$ {money(yearlySavings)} no ano</p>}
                  {maxInstallment && maxInstallment.count > 1 && <p className="mt-1 text-xs font-bold text-brand-muted">ou até {maxInstallment.count}× de R$ {money(maxInstallment.installmentValue)} no cartão (total R$ {money(maxInstallment.total)}, com juros)</p>}
                  <p className="mt-1 text-xs text-brand-muted">Pix ou boleto à vista com o mesmo desconto.</p>
                </div>
              ) : (
                <div className="mt-4"><span className="whitespace-nowrap text-4xl font-black">R$ {money(monthlyPrice)}</span><span className="text-sm text-brand-muted">/mês</span>
                  {yearlyPrice > 0 && yearlySavings > 0 && <p className="mt-1 text-xs font-bold text-emerald-700">No anual: R$ {money(yearlyPrice)} · economia de R$ {money(yearlySavings)}</p>}
                </div>
              )}
              <p className="mt-3 min-h-12 text-sm leading-6 text-brand-muted">{plan.description}</p>
              <ul className="mt-5 space-y-3 text-sm">{(plan.features || []).map((feature) => <li key={feature} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
              <button onClick={() => choose(plan)} disabled={!isManager || checkoutUnavailable} className="mt-6 w-full rounded-2xl bg-tenant-primary px-4 py-3.5 text-sm font-black text-white disabled:cursor-not-allowed disabled:bg-brand-surface-2 disabled:text-brand-muted">
                {!isManager ? 'Fale com o responsável da conta' : !catalogReady && !salesAssisted ? 'Abertura em breve' : salesAssisted ? 'Falar com especialista' : isCurrentPlan ? alternativeCycleAvailable ? 'Alterar ciclo' : 'Plano atual' : activePlan ? 'Trocar para este plano' : 'Assinar este plano'}
              </button>
            </article>
          );
        })}
      </div>
      {checkoutSelection && (
        <HubCheckoutDialog
          plan={checkoutSelection.plan}
          accountId={accountId}
          accountName={accountName}
          email={email}
          isCurrentPlan={checkoutSelection.plan.code === activePlan}
          replacingSubscription={Boolean(activePlan)}
          currentBillingCycle={checkoutSelection.plan.code === activePlan ? activeBillingCycle : null}
          initialBillingCycle={checkoutSelection.billingCycle}
          installmentConfig={installmentConfig}
          onClose={() => setCheckoutSelection(null)}
        />
      )}
    </div>
  );
};

const HubSubscriptionCancellation: React.FC<{
  bootstrap: HubBootstrap;
  onRefresh: () => Promise<void>;
}> = ({ bootstrap, onRefresh }) => {
  const subscription = bootstrap.subscription;
  const subscriptionMetadata = subscription && typeof (subscription as { metadata?: unknown }).metadata === 'object'
    ? (subscription as { metadata?: Record<string, unknown> }).metadata || {}
    : {};
  const canManage = bootstrap.isManager === true
    && ['OWNER', 'ADMIN'].includes(bootstrap.membership.membership_role);
  const isHubCore = subscription?.product_family === 'HUB_CORE'
    || bootstrap.plan?.product_family === 'HUB_CORE';
  const hasPaidAccess = getHubSubscriptionAccessState(subscription) === 'ACTIVE_PAID';
  const [confirming, setConfirming] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [scheduledResult, setScheduledResult] = useState<{ accessEndsAt?: string | null } | null>(null);
  const scheduled = subscriptionMetadata.cancelAtPeriodEnd === true || scheduledResult != null;
  const accessEndsAt = scheduledResult?.accessEndsAt
    || (typeof subscriptionMetadata.accessEndsAt === 'string' ? subscriptionMetadata.accessEndsAt : null)
    || subscription?.current_period_ends_at
    || null;
  const formattedEnd = accessEndsAt
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(new Date(accessEndsAt))
    : 'o fim do período já pago';

  if (!canManage || !isHubCore || !hasPaidAccess) return null;

  const submitCancellation = async () => {
    if (confirmation.trim().toUpperCase() !== 'CANCELAR' || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('cancel-hub-subscription', {
        body: { accountId: bootstrap.account.id, confirmation: 'CANCELAR' },
      });
      const code = data?.code || data?.error || invokeError?.message;
      if (invokeError || data?.success !== true) throw new Error(code || 'HUB_CANCELLATION_FAILED');
      setScheduledResult({ accessEndsAt: data.accessEndsAt || subscription?.current_period_ends_at });
      setConfirming(false);
      setConfirmation('');
      try {
        await onRefresh();
      } catch {}
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (message.includes('HUB_MANAGER_REQUIRED')) setError('Somente o responsável ou um administrador pode cancelar a renovação.');
      else if (message.includes('RECONCILIATION') || message.includes('PROVIDER')) setError('A cobrança precisa de uma conferência segura antes do cancelamento. Nenhuma data de acesso foi alterada.');
      else setError('Não foi possível cancelar a renovação agora. Seu acesso e sua cobrança permanecem sem alteração.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mt-8 rounded-4xl border border-brand-border bg-brand-surface p-6 text-brand-text shadow-xs sm:p-8" aria-labelledby="hub-subscription-management-title">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-tenant-primary/10 text-tenant-primary"><ShieldCheck size={20} /></div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-tenant-primary">Gestão da assinatura</p>
            <h2 id="hub-subscription-management-title" className="mt-1 text-xl font-black">{scheduled ? 'Renovação cancelada' : 'Renovação automática ativa'}</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-brand-muted">{scheduled ? `Seu acesso continua normalmente até ${formattedEnd}. Depois disso, você poderá contratar uma nova assinatura.` : `Ao cancelar, nenhuma nova cobrança será agendada e seu acesso continuará até ${formattedEnd}.`}</p>
          </div>
        </div>
        {!scheduled && <button type="button" onClick={() => { setConfirming(true); setError(''); }} className="shrink-0 rounded-2xl border border-rose-300 px-5 py-3 text-sm font-black text-rose-700 transition hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40">Cancelar renovação</button>}
      </div>
      {error && <p role="alert" className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100">{error}</p>}
      {confirming && (
        <div role="dialog" aria-modal="true" aria-labelledby="hub-cancellation-title" className="fixed inset-0 z-110 grid place-items-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-4xl border border-brand-border bg-brand-surface p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-rose-600">Confirmação final</p><h2 id="hub-cancellation-title" className="mt-2 text-2xl font-black text-brand-text">Cancelar somente a renovação?</h2></div>
              <button type="button" onClick={() => { setConfirming(false); setConfirmation(''); }} className="grid size-10 place-items-center rounded-xl bg-brand-surface-2 text-brand-muted" aria-label="Fechar confirmação"><X size={18} /></button>
            </div>
            <p className="mt-4 text-sm leading-6 text-brand-muted">A recorrência no Asaas será encerrada primeiro. Seu acesso continuará até <strong className="text-brand-text">{formattedEnd}</strong>, sem apagar histórico ou materiais.</p>
            <label htmlFor="hub-cancellation-confirmation" className="mt-6 block text-sm font-black text-brand-text">Digite CANCELAR para confirmar</label>
            <input id="hub-cancellation-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" className="mt-2 w-full rounded-2xl border border-brand-border bg-brand-surface-2 px-4 py-3 font-bold uppercase text-brand-text outline-hidden focus:border-tenant-primary" />
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => { setConfirming(false); setConfirmation(''); }} className="rounded-2xl border border-brand-border px-5 py-3 text-sm font-black text-brand-text">Manter assinatura</button>
              <button type="button" onClick={() => void submitCancellation()} disabled={confirmation.trim().toUpperCase() !== 'CANCELAR' || submitting} className="rounded-2xl bg-rose-600 px-5 py-3 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-40">{submitting ? 'Cancelando com segurança...' : 'Confirmar cancelamento'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

const HubAccessRequired: React.FC<{ onChoosePlan: () => void }> = ({ onChoosePlan }) => (
  <section className="mx-auto max-w-2xl rounded-4xl border border-rose-200 bg-brand-surface p-8 text-center shadow-xs sm:p-12 dark:border-rose-900">
    <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-rose-100 text-rose-700"><Clock3 size={24} /></div>
    <p className="mt-5 text-xs font-black uppercase tracking-[0.18em] text-rose-600">Acesso pausado</p>
    <h1 className="mt-3 text-3xl font-black tracking-tight text-brand-text">Escolha um plano para continuar</h1>
    <p className="mx-auto mt-3 max-w-lg leading-7 text-brand-muted">Seu histórico e suas preferências permanecem preservados. Os recursos voltam assim que o pagamento for confirmado.</p>
    <button onClick={onChoosePlan} className="mt-7 rounded-2xl bg-tenant-primary px-6 py-3.5 text-sm font-black text-white">Ver planos disponíveis</button>
  </section>
);

const HubSchoolSystemAccess: React.FC<{
  bootstrap: HubBootstrap;
  settings: HubSettings;
}> = ({ bootstrap, settings }) => {
  const destination = resolveSystemAppUrl(
    settings.saas_cta_url,
    `/new-saas?hub_account=${encodeURIComponent(bootstrap.account.id)}`,
  );
  return (
    <section className="mx-auto max-w-4xl rounded-[2.5rem] border border-brand-border bg-brand-surface p-7 shadow-xl sm:p-10">
      <div className="grid gap-8 lg:grid-cols-[1fr_300px] lg:items-center">
        <div>
          <div className="grid size-14 place-items-center rounded-2xl bg-tenant-primary/10 text-tenant-primary"><Building2 size={26} /></div>
          <p className="mt-6 text-[10px] font-black uppercase tracking-[0.18em] text-tenant-primary">Wise Wolf School OS</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-brand-text sm:text-4xl">A operação escolar abre em um tenant próprio.</h1>
          <p className="mt-4 max-w-2xl leading-7 text-brand-muted">O Hub não simula telas administrativas. Quando uma escola é provisionada, ela recebe o mesmo sistema nativo com banco, equipe, credenciais, branding e políticas de acesso isolados.</p>
          <a
            href={destination}
            onClick={() => void trackHubEvent('saas_cta_click', 'hub_portal', {}, bootstrap.account.id)}
            className="mt-7 inline-flex rounded-2xl bg-tenant-primary px-6 py-3.5 text-sm font-black text-white"
          >
            Configurar ambiente escolar
          </a>
        </div>
        <div className="rounded-3xl border border-brand-border bg-brand-surface-2 p-6">
          <p className="text-xs font-black uppercase tracking-widest text-brand-muted">Separação garantida</p>
          <ul className="mt-5 space-y-4 text-sm font-bold text-brand-text">
            {['Dados da escola', 'Usuários e permissões', 'Credenciais e integrações', 'Identidade visual'].map((item) => (
              <li key={item} className="flex items-center gap-3"><Check size={17} className="shrink-0 text-emerald-500" />{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
};

const HubPortal: React.FC<HubPortalProps> = ({ bootstrap, accounts = [], plans, settings, content, userId, userEmail, onRefresh, onLogout, onSwitchAccount, initialPlanIntent, initialTab = 'overview', onPlanIntentConsumed }) => {
  const accessState = getHubSubscriptionAccessState(bootstrap.subscription);
  const hasCurrentAccess = hubSubscriptionHasCurrentAccess(accessState);
  const [tab, setTab] = useState<HubTab>(() => initialPlanIntent ? 'plans' : hasCurrentAccess ? initialTab : 'plans');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [educatorMode, setEducatorMode] = useState<HubEducatorMode | undefined>(undefined);
  const [studentsView, setStudentsView] = useState<'learners' | 'billing'>('learners');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (
    (HUB_STUDIO ? (localStorage.getItem('hub-studio-theme') as 'light' | 'dark') || 'dark' : null)
    || (localStorage.getItem('theme') as 'light' | 'dark')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  ));
  const [personalizing, setPersonalizing] = useState(
    hasCurrentAccess
    && !bootstrap.memberProfile?.onboarding_completed,
  );
  const mainScrollRef = useRef<HTMLElement>(null);
  const activePaidPlan = accessState === 'ACTIVE_PAID' ? bootstrap.plan?.code : undefined;
  const activeBillingCycle = accessState === 'ACTIVE_PAID'
    ? (bootstrap.subscription as (HubBootstrap['subscription'] & { billing_cycle?: HubBillingCycle | null }))?.billing_cycle
    : null;
  const canUseEducator = bootstrap.memberProfile?.subjectRole === 'EDUCATOR';
  const personalizationAudience = bootstrap.membership.membership_role === 'MEMBER'
    ? bootstrap.memberProfile?.subjectRole || 'LEARNER'
    : bootstrap.account.audience;
  // Aluno convidado = membro LEARNER numa conta que não é de aluno (a do professor).
  // Ele vê o que é dele (Meus estudos) e o Wolfie se o plano do professor tiver cota;
  // não vê a biblioteca licenciada ao professor, nem planos, nem Educador IA.
  const isInvitedLearner = bootstrap.memberProfile?.subjectRole === 'LEARNER' && bootstrap.account.audience !== 'LEARNER';
  const wolfieAvailable = (bootstrap.entitlements['wolfie.turn']?.limit ?? 0) !== 0;
  const referrals = useHubReferralSummary(bootstrap.account.id);
  const isPartner = referrals.summary?.is_partner === true;
  // Instalação guiada no servidor: a flag de build permite; o servidor liga por conta (parceiro e demo primeiro).
  const teacherOpsAllowed = TEACHER_OPS_ENABLED && canUseEducator && !isInvitedLearner;
  const [teacherOps, setTeacherOps, teacherOpsMeta] = useTeacherOps(teacherOpsAllowed, bootstrap.account.id, bootstrap.memberProfile?.display_name || bootstrap.account.name);
  const teacherOpsOn = teacherOpsAllowed && teacherOpsMeta.enabled;
  const visibleNavItems = useMemo(
    () => isInvitedLearner
      ? NAV_ITEMS.filter((item) => item.id === 'desk' || (item.id === 'wolfie' && wolfieAvailable))
      : NAV_ITEMS.filter((item) => item.id !== 'desk'
        && (item.id !== 'educator' || canUseEducator)
        && (item.id !== 'students' || ((teacherOpsOn || HUB_STUDIO) && canUseEducator))
        // Professor não vê "Para escolas" (o sistema escolar é venda para instituição).
        && (item.id !== 'saas' || bootstrap.account.audience === 'INSTITUTION')
        // Indicações só para parceiro da Wise Wolf.
        && (item.id !== 'referrals' || isPartner)),
    [bootstrap.account.audience, canUseEducator, isInvitedLearner, isPartner, teacherOpsOn, wolfieAvailable],
  );
  const [setupOpen, setSetupOpen] = useState(false);
  const setupAutoOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (setupAutoOpenedRef.current === bootstrap.account.id || teacherOpsMeta.loading || !teacherOpsOn) return;
    setupAutoOpenedRef.current = bootstrap.account.id;
    if (hasCurrentAccess && !teacherOps.steps.done && !teacherOps.setupDismissed) setSetupOpen(true);
  }, [bootstrap.account.id, hasCurrentAccess, teacherOps.setupDismissed, teacherOps.steps.done, teacherOpsMeta.loading, teacherOpsOn]);
  const menuItems = useMemo(() => teacherOpsOn
    ? [...visibleNavItems, { id: SETUP_MENU_ID, label: 'Configuração guiada', icon: ListChecks } as SidebarMenuItem & { id: string }]
    : visibleNavItems, [teacherOpsOn, visibleNavItems]);
  const hubTenant = useMemo<Tenant>(() => ({
    id: bootstrap.account.id,
    name: bootstrap.account.name,
    domain: 'hub.wisewolflanguage.com.br',
    branding: {
      logoUrl: BRAND_LOGO,
      faviconUrl: '',
      primaryColor: '#002366',
      secondaryColor: '#D32F2F',
    },
    studentLimit: 0,
    teacherLimit: 0,
  }), [bootstrap.account.id, bootstrap.account.name]);
  const hubUser = useMemo<UserType>(() => ({
    id: userId,
    tenantId: bootstrap.account.id,
    name: bootstrap.memberProfile?.display_name || bootstrap.account.name,
    email: userEmail,
    role: bootstrap.memberProfile?.subjectRole === 'LEARNER'
      ? UserRole.STUDENT
      : bootstrap.memberProfile?.subjectRole === 'EDUCATOR'
        ? UserRole.TEACHER
        : UserRole.NON_STUDENT,
  }), [bootstrap.account.id, bootstrap.account.name, bootstrap.memberProfile?.display_name, bootstrap.memberProfile?.subjectRole, userEmail, userId]);
  const hubTenantMemberships = useMemo<TenantMembershipOption[]>(() => accounts.map((account) => ({
    tenant_id: account.id,
    tenant_name: account.name,
    role: account.membership_role === 'MEMBER' ? UserRole.NON_STUDENT : UserRole.SCHOOL_ADMIN,
    is_primary: account.membership_role === 'OWNER',
    is_active: account.id === bootstrap.account.id,
  })), [accounts, bootstrap.account.id]);
  const navigate = (next: HubTab) => {
    setTab(next);
    setSidebarOpen(false);
    if (typeof mainScrollRef.current?.scrollTo === 'function') {
      mainScrollRef.current.scrollTo({ top: 0 });
    } else if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  };
  useEffect(() => {
    applyTenantBranding(hubTenant.branding.primaryColor, hubTenant.branding.secondaryColor);
  }, [hubTenant]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(HUB_STUDIO ? 'hub-studio-theme' : 'theme', theme);
  }, [theme]);
  useEffect(() => {
    if (initialPlanIntent) setTab('plans');
  }, [initialPlanIntent]);
  useEffect(() => {
    if (!initialPlanIntent && hasCurrentAccess) setTab(initialTab);
  }, [hasCurrentAccess, initialPlanIntent, initialTab]);
  useEffect(() => {
    if (tab === 'educator' && !canUseEducator) setTab('overview');
  }, [canUseEducator, tab]);
  useEffect(() => {
    if (isInvitedLearner && !visibleNavItems.some((item) => item.id === tab)) setTab('desk');
  }, [isInvitedLearner, tab, visibleNavItems]);
  const render = () => {
    if (tab === 'desk') return <React.Suspense fallback={<HubModuleLoading />}><HubStudentDesk bootstrap={bootstrap} /></React.Suspense>;
    if (!hasCurrentAccess && ['library', 'educator', 'wolfie'].includes(tab)) return <HubAccessRequired onChoosePlan={() => navigate('plans')} />;
    if (tab === 'educator' && !canUseEducator) return <HubAccessRequired onChoosePlan={() => navigate('overview')} />;
    if (tab === 'students' && HUB_STUDIO && canUseEducator) return (
      <div>
        <span className="hs-kicker">Alunos</span>
        <h1 style={{ fontSize: 'clamp(28px, 3vw, 40px)', fontWeight: 700, margin: '4px 0 12px' }}>Seus alunos</h1>
        {teacherOpsOn && <div role="tablist" className="hs-chip" style={{ padding: 4, gap: 4, marginBottom: 16 }}>{([['learners', 'Na plataforma'], ['billing', 'Cadastro e cobranças']] as const).map(([v, l]) => <button key={v} role="tab" aria-selected={studentsView === v} type="button" onClick={() => setStudentsView(v)} className="hs-btn hs-btn--sm" style={studentsView === v ? { background: 'var(--hs-grad)', color: 'var(--hs-on-accent)', borderColor: 'transparent' } : { background: 'transparent', borderColor: 'transparent' }}>{l}</button>)}</div>}
        <React.Suspense fallback={<HubModuleLoading />}>{teacherOpsOn && studentsView === 'billing' ? <HubStudentsBilling state={teacherOps} setState={setTeacherOps} onOpenSetup={() => setSetupOpen(true)} /> : <HubLearnersPanel bootstrap={bootstrap} />}</React.Suspense>
      </div>
    );
    if (tab === 'students' && teacherOpsOn) return <React.Suspense fallback={<HubModuleLoading />}><HubStudentsBilling state={teacherOps} setState={setTeacherOps} onOpenSetup={() => setSetupOpen(true)} /></React.Suspense>;
    if (tab === 'library') return <HubLibrary bootstrap={bootstrap} content={content} onRefresh={onRefresh} onUpgrade={() => navigate('plans')} studio={HUB_STUDIO} />;
    if (tab === 'educator') return <HubEducatorWorkspace bootstrap={bootstrap} userId={userId} userEmail={userEmail} onRefresh={onRefresh} onUpgrade={() => navigate('plans')} studio={HUB_STUDIO} initialMode={educatorMode} />;
    if (tab === 'wolfie') return <React.Suspense fallback={<HubModuleLoading />}><HubWolfieStudio bootstrap={bootstrap} onRefresh={onRefresh} onUpgrade={() => navigate('plans')} /></React.Suspense>;
    if (tab === 'referrals') return <HubReferrals summary={referrals.summary} loading={referrals.loading} onReload={() => void referrals.reload()} />;
    if (tab === 'saas') return <HubSchoolSystemAccess bootstrap={bootstrap} settings={settings} />;
    if (tab === 'plans') return <><HubPlans plans={plans} settings={settings} accountId={bootstrap.account.id} accountAudience={bootstrap.account.audience} activePlan={activePaidPlan} activeBillingCycle={activeBillingCycle} isManager={bootstrap.isManager === true} accountName={bootstrap.account.name} email={userEmail} initialPlanIntent={initialPlanIntent} onPlanIntentConsumed={onPlanIntentConsumed} catalogReady={isHubCatalogReady(settings, content)} /><HubSubscriptionCancellation bootstrap={bootstrap} onRefresh={onRefresh} /></>;
    if (HUB_STUDIO) {
      const trialEnd = bootstrap.subscription?.trial_ends_at;
      const trialDaysLeft = accessState === 'ACTIVE_TRIAL' && trialEnd ? Math.max(1, Math.ceil((new Date(trialEnd).getTime() - Date.now()) / 86_400_000)) : null;
      const go = (target: HubStudioTarget) => {
        const educator: Partial<Record<HubStudioTarget, HubEducatorMode>> = { 'next-lesson': 'next', adapt: 'adapt', cefr: 'cefr', materials: 'materials' };
        if (educator[target]) { setEducatorMode(educator[target]); navigate('educator'); return; }
        if (target === 'learners' || target === 'students') { setStudentsView('learners'); navigate('students'); return; }
        navigate(target as HubTab);
      };
      return <HubStudioOverview bootstrap={bootstrap} canUseEducator={canUseEducator} hasCurrentAccess={hasCurrentAccess} trialDaysLeft={trialDaysLeft} onGo={go} />;
    }
    return <HubOverview bootstrap={bootstrap} canUseEducator={canUseEducator} onNavigate={navigate} />;
  };
  return (
    <div style={HUB_STUDIO ? hubStudioBrandStyle(theme === 'light' ? 'light' : 'dark') as React.CSSProperties : undefined} className={`app-shell flex h-dvh max-h-dvh w-full overflow-hidden ${HUB_STUDIO ? `hub-studio ${theme === 'light' ? 'hub-studio--light' : 'dark'}` : theme === 'dark' ? 'dark' : ''}`}>
      <div className={`flex h-full min-h-0 w-full overflow-hidden font-sans ${HUB_STUDIO ? 'bg-transparent' : 'bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100'}`}>
        <ModernSidebar
          tenant={hubTenant}
          user={hubUser}
          activeTab={tab}
          setActiveTab={(next) => {
            if (next === 'profile') {
              setPersonalizing(true);
              setSidebarOpen(false);
              return;
            }
            if (next === SETUP_MENU_ID) {
              setSetupOpen(true);
              setSidebarOpen(false);
              return;
            }
            if (visibleNavItems.some((item) => item.id === next)) navigate(next as HubTab);
          }}
          pendingLessonsCount={0}
          onLogout={() => void onLogout()}
          isOpen={sidebarOpen}
          setIsOpen={setSidebarOpen}
          isCollapsed={sidebarCollapsed}
          setIsCollapsed={setSidebarCollapsed}
          theme={theme}
          toggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
          tenantMemberships={hubTenantMemberships}
          onTenantSwitch={onSwitchAccount ? async (accountId) => { await onSwitchAccount(accountId); } : undefined}
          menuItemsOverride={menuItems}
          contextLabel={bootstrap.plan?.name || 'Conta Hub'}
          mobilePrimaryNavigation
        />
        <main ref={mainScrollRef} tabIndex={-1} aria-label="Conteúdo principal" className="app-main-scroll flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-clip outline-hidden">
          <header className="sticky top-0 z-40 w-full border-b border-gray-200 bg-white/80 backdrop-blur-md dark:border-gray-800 dark:bg-slate-900/80">
            <div className="flex h-16 items-center justify-between px-3 sm:px-6">
          <div className="flex items-center gap-3">
                <button type="button" onClick={() => setSidebarOpen(true)} className="p-2 text-gray-600 dark:text-gray-400 lg:hidden" aria-label="Abrir menu" aria-controls="app-primary-navigation" aria-expanded={sidebarOpen}><Menu size={22} /></button>
                <div className="min-w-0"><p className="max-w-[48vw] truncate text-[10px] font-black uppercase tracking-[0.16em] text-tenant-primary sm:max-w-none">{bootstrap.account.name}</p><p className="text-sm font-black text-brand-text">{visibleNavItems.find((item) => item.id === tab)?.label}</p></div>
          </div>
          <div className="flex items-center gap-2">
                <button onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')} className="grid size-10 place-items-center rounded-xl bg-brand-surface-2 text-brand-muted" aria-label={theme === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}>{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button>
                <button onClick={() => void onRefresh()} className="grid size-10 place-items-center rounded-xl bg-brand-surface-2 text-brand-muted" aria-label="Atualizar"><RefreshCw size={16} /></button>
                {onSwitchAccount && <button onClick={() => void onSwitchAccount()} className="hidden rounded-xl border border-brand-border bg-brand-surface px-4 py-2.5 text-xs font-black text-brand-text sm:block">Trocar ambiente</button>}
                <a href={resolveSystemAppUrl('/')} className="hidden rounded-xl border border-brand-border bg-brand-surface px-4 py-2.5 text-xs font-black text-brand-text sm:block">Sistema escolar</a>
              </div>
            </div>
          </header>
          <div className="mx-auto w-full max-w-7xl p-4 pb-24 sm:p-7 lg:p-9 lg:pb-9">{render()}</div>
        </main>
      </div>
      {teacherOpsOn && teacherOpsMeta.error && <div role="alert" className="fixed inset-x-4 bottom-4 z-[111] mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center text-sm font-bold text-amber-900 shadow-xl">{teacherOpsMeta.error}</div>}
      {teacherOpsOn && setupOpen && !personalizing && <React.Suspense fallback={null}><HubTeacherSetup state={teacherOps} setState={setTeacherOps}
        onClose={() => { setTeacherOps((p) => ({ ...p, setupDismissed: true })); setSetupOpen(false); }}
        onFirstLesson={() => { setSetupOpen(false); navigate('educator'); }}
        onOpenStudents={() => { setSetupOpen(false); navigate('students'); }} /></React.Suspense>}
      {personalizing && <HubPersonalization accountId={bootstrap.account.id} accountName={bootstrap.memberProfile?.display_name || bootstrap.account.name} audience={personalizationAudience} initial={bootstrap.memberProfile} onClose={bootstrap.memberProfile?.onboarding_completed ? () => setPersonalizing(false) : undefined} onComplete={async () => { await onRefresh(); setPersonalizing(false); }} />}
    </div>
  );
};

export default HubPortal;
