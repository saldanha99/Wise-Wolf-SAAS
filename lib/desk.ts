/**
 * Central de vendedores (04/12/2026) — regras puras da tela.
 *
 * O banco decide quem vê e quem pode agir (RLS + RPCs `desk_*`). Aqui ficam só
 * rótulos, prazos, filtros e agrupamentos, sem rede, para serem testados.
 */

export type DeskStatus = 'IA' | 'ABERTA' | 'PENDENTE' | 'RESOLVIDA';
export type DeskPriority = 'BAIXA' | 'NORMAL' | 'ALTA' | 'URGENTE';
export type DeskActorKind = 'MANAGER' | 'SELLER';
export type DeskView = 'mine' | 'queue' | 'all';

export interface DeskQueue {
  key: string;
  label: string;
  sla_min: number;
}

export interface DeskBusinessHours {
  start: string;
  end: string;
  days: number[];
}

export interface DeskSettings {
  distributionMode: 'auto' | 'pull';
  queues: DeskQueue[];
  businessHours: DeskBusinessHours;
  autoResolveHours: number;
}

export interface DeskMember {
  userId: string;
  name: string;
  role: string | null;
  queues: string[];
  available: boolean;
  active: boolean;
  capacity: number;
  openCount: number;
  lastAssignedAt: string | null;
}

export interface DeskCandidate {
  userId: string;
  name: string;
  role: string;
}

export interface DeskTeam {
  me: { userId: string; kind: DeskActorKind };
  settings: DeskSettings;
  members: DeskMember[];
  candidates: DeskCandidate[];
}

export interface QuickReply {
  shortcut: string;
  title: string;
  text: string;
}

/** Campos da central numa conversa (colunas novas de whatsapp_conversations). */
export interface DeskConversationFields {
  assigned_to: string | null;
  desk_status?: DeskStatus | null;
  queue?: string | null;
  sla_due_at?: string | null;
  sla_breached?: boolean | null;
  snoozed_until?: string | null;
  priority?: DeskPriority | null;
  tags?: string[] | null;
  waiting_since?: string | null;
}

export type ActivityKind = 'NOTA' | 'TAREFA' | 'LIGACAO' | 'REUNIAO';

export interface LeadActivity {
  id: string;
  tenant_id: string;
  lead_id: string | null;
  kind: ActivityKind;
  title: string;
  details: string;
  owner_id: string;
  due_at: string | null;
  duration_min: number | null;
  link: string | null;
  done_at: string | null;
  created_at: string;
}

export interface DeskReportPerson {
  userId: string;
  name: string;
  assigned: number;
  replied: number;
  avgWaitSeconds: number | null;
  withinSlaPct: number | null;
  slaBreaches: number;
  resolved: number;
  openNow: number;
  leadsOwned: number;
  trials: number;
  won: number;
  reviewScore: number | null;
  reviews: number;
}

export interface DeskReportQueue {
  queue: string;
  queued: number;
  replied: number;
  avgWaitSeconds: number | null;
  withinSlaPct: number | null;
  waitingNow: number;
}

export interface DeskReport {
  from: string;
  to: string;
  scope: 'team' | 'me';
  people: DeskReportPerson[];
  queues: DeskReportQueue[];
  totals: {
    queued?: number;
    replied?: number;
    resolved?: number;
    returnedToAi?: number;
    slaBreaches?: number;
    avgWaitSeconds?: number | null;
    withinSlaPct?: number | null;
  };
}

export const DESK_STATUS_LABEL: Record<DeskStatus, string> = {
  IA: 'Com a IA',
  ABERTA: 'Aberta',
  PENDENTE: 'Aguardando cliente',
  RESOLVIDA: 'Resolvida',
};

export const PRIORITY_LABEL: Record<DeskPriority, string> = {
  BAIXA: 'Baixa',
  NORMAL: 'Normal',
  ALTA: 'Alta',
  URGENTE: 'Urgente',
};

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  NOTA: 'Nota',
  TAREFA: 'Tarefa',
  LIGACAO: 'Ligação',
  REUNIAO: 'Reunião',
};

const DEFAULT_QUEUE_LABEL: Record<string, string> = {
  VENDAS: 'Vendas',
  SUPORTE: 'Suporte',
  FINANCEIRO: 'Financeiro',
};

export function queueLabel(key: string | null | undefined, queues: DeskQueue[] = []): string {
  if (!key) return 'Sem setor';
  return queues.find((q) => q.key === key)?.label || DEFAULT_QUEUE_LABEL[key] || key;
}

export type SlaState = 'none' | 'ok' | 'soon' | 'late';

/**
 * Situação do prazo de resposta: "soon" nos últimos 20% do prazo (no mínimo
 * 2 minutos), "late" quando venceu ou o banco já marcou como estourado.
 */
export function slaState(
  conversation: Pick<DeskConversationFields, 'sla_due_at' | 'sla_breached' | 'waiting_since'>,
  now: number = Date.now(),
): SlaState {
  if (conversation.sla_breached) return 'late';
  if (!conversation.sla_due_at) return 'none';
  const due = Date.parse(conversation.sla_due_at);
  if (!Number.isFinite(due)) return 'none';
  if (due <= now) return 'late';
  const since = conversation.waiting_since ? Date.parse(conversation.waiting_since) : NaN;
  const total = Number.isFinite(since) && since < due ? due - since : 10 * 60_000;
  const margin = Math.max(2 * 60_000, total * 0.2);
  return due - now <= margin ? 'soon' : 'ok';
}

/** "12 min", "1 h 05", "2 d" — para prazos e esperas. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${String(minutes % 60).padStart(2, '0')}`;
  return `${Math.floor(hours / 24)} d`;
}

/** Tempo até o prazo (negativo = atrasado), em texto curto. */
export function slaCountdown(dueAt: string | null | undefined, now: number = Date.now()): string {
  if (!dueAt) return '';
  const diff = Math.round((Date.parse(dueAt) - now) / 1000);
  if (!Number.isFinite(diff)) return '';
  return diff >= 0 ? `vence em ${formatDuration(diff)}` : `atrasada ${formatDuration(-diff)}`;
}

/** Recorte da lista: minhas, fila sem dono ou todas (o banco já filtrou o que pode ver). */
export function matchesDeskView(
  conversation: DeskConversationFields,
  view: DeskView,
  myId: string,
): boolean {
  const status = conversation.desk_status || 'IA';
  if (view === 'mine') {
    return conversation.assigned_to === myId && (status === 'ABERTA' || status === 'PENDENTE');
  }
  if (view === 'queue') return status === 'ABERTA' && !conversation.assigned_to;
  return true;
}

const PRIORITY_RANK: Record<DeskPriority, number> = { URGENTE: 0, ALTA: 1, NORMAL: 2, BAIXA: 3 };

/** Ordem de atendimento: prioridade, depois o prazo que vence antes. */
export function compareDeskUrgency(a: DeskConversationFields, b: DeskConversationFields): number {
  const pa = PRIORITY_RANK[a.priority || 'NORMAL'];
  const pb = PRIORITY_RANK[b.priority || 'NORMAL'];
  if (pa !== pb) return pa - pb;
  const da = a.sla_due_at ? Date.parse(a.sla_due_at) : Infinity;
  const db = b.sla_due_at ? Date.parse(b.sla_due_at) : Infinity;
  return da - db;
}

/**
 * Atalho digitado no campo de mensagem ("/preco"). Devolve o termo depois da
 * barra, ou null se o texto não é um atalho.
 */
export function quickReplyQuery(text: string): string | null {
  const match = /^\/([a-z0-9_-]{0,30})$/i.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

/** Respostas da pessoa primeiro, depois as da equipe; sem atalho repetido. */
export function filterQuickReplies(mine: QuickReply[], team: QuickReply[], query: string): QuickReply[] {
  const seen = new Set<string>();
  const all = [...mine, ...team].filter((item) => {
    if (seen.has(item.shortcut)) return false;
    seen.add(item.shortcut);
    return true;
  });
  const q = query.trim().toLowerCase();
  if (!q) return all.slice(0, 8);
  const starts = all.filter((item) => item.shortcut.startsWith(q));
  const contains = all.filter((item) =>
    !item.shortcut.startsWith(q)
    && (item.shortcut.includes(q) || item.title.toLowerCase().includes(q)),
  );
  return [...starts, ...contains].slice(0, 8);
}

/** Troca {nome} pelo primeiro nome do contato (ou some com a variável). */
export function fillQuickReply(text: string, contactName: string | null | undefined): string {
  const first = (contactName || '').trim().split(/\s+/)[0] || '';
  return text.replace(/\{nome\}/gi, first).replace(/\s+([,.!?])/g, '$1').replace(/ {2,}/g, ' ').trim();
}

/** Mesma regra do banco (`desk_clean_quick_replies`), para avisar antes de salvar. */
export function validateQuickReplies(items: QuickReply[]): string | null {
  if (items.length > 50) return 'No máximo 50 respostas rápidas.';
  const seen = new Set<string>();
  for (const item of items) {
    const shortcut = item.shortcut.replace(/^\/+/, '').toLowerCase();
    if (!/^[a-z0-9_-]{1,30}$/.test(shortcut)) {
      return `Atalho "${item.shortcut || '(vazio)'}" inválido: use letras, números, - ou _ (até 30).`;
    }
    if (seen.has(shortcut)) return `O atalho /${shortcut} aparece duas vezes.`;
    seen.add(shortcut);
    if (!item.text.trim()) return `A resposta /${shortcut} está sem texto.`;
    if (item.text.length > 2000) return `A resposta /${shortcut} passa de 2000 caracteres.`;
    if (item.title.length > 60) return `O título de /${shortcut} passa de 60 caracteres.`;
  }
  return null;
}

export type AgendaBucket = 'late' | 'today' | 'tomorrow' | 'week' | 'later' | 'undated' | 'done';

export const AGENDA_BUCKET_LABEL: Record<AgendaBucket, string> = {
  late: 'Atrasadas',
  today: 'Hoje',
  tomorrow: 'Amanhã',
  week: 'Próximos 7 dias',
  later: 'Mais adiante',
  undated: 'Sem data',
  done: 'Concluídas',
};

const AGENDA_ORDER: AgendaBucket[] = ['late', 'today', 'tomorrow', 'week', 'later', 'undated', 'done'];

function dayKey(time: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(time));
}

/** Agrupa a agenda por dia no fuso da escola (São Paulo por padrão). */
export function groupAgenda(
  items: LeadActivity[],
  now: number = Date.now(),
  timeZone = 'America/Sao_Paulo',
): { bucket: AgendaBucket; label: string; items: LeadActivity[] }[] {
  const today = dayKey(now, timeZone);
  const tomorrow = dayKey(now + 86_400_000, timeZone);
  const weekEnd = dayKey(now + 7 * 86_400_000, timeZone);
  const groups = new Map<AgendaBucket, LeadActivity[]>();
  for (const item of items) {
    let bucket: AgendaBucket;
    if (item.done_at) bucket = 'done';
    else if (!item.due_at) bucket = 'undated';
    else {
      const due = Date.parse(item.due_at);
      const key = dayKey(due, timeZone);
      if (due < now && key !== today) bucket = 'late';
      else if (due < now && item.kind !== 'REUNIAO') bucket = 'late';
      else if (key === today) bucket = 'today';
      else if (key === tomorrow) bucket = 'tomorrow';
      else if (key <= weekEnd) bucket = 'week';
      else bucket = 'later';
    }
    groups.set(bucket, [...(groups.get(bucket) || []), item]);
  }
  return AGENDA_ORDER.filter((bucket) => groups.has(bucket)).map((bucket) => ({
    bucket,
    label: AGENDA_BUCKET_LABEL[bucket],
    items: [...(groups.get(bucket) || [])].sort((a, b) => {
      if (bucket === 'done') return Date.parse(b.done_at || '') - Date.parse(a.done_at || '');
      return (a.due_at ? Date.parse(a.due_at) : Infinity) - (b.due_at ? Date.parse(b.due_at) : Infinity);
    }),
  }));
}

/** Nota média da IA (0–10) em faixa de cor. */
export function scoreTone(score: number | null | undefined): 'none' | 'good' | 'ok' | 'bad' {
  if (score === null || score === undefined || !Number.isFinite(score)) return 'none';
  if (score >= 8) return 'good';
  if (score >= 6) return 'ok';
  return 'bad';
}

/** Taxa de conversão em %, sem dividir por zero. */
export function conversionPct(won: number, total: number): number | null {
  if (!total) return null;
  return Math.round((100 * won) / total);
}

const DESK_ERRORS: Record<string, string> = {
  desk_forbidden: 'Você não pode agir nesta conversa.',
  desk_manager_only: 'Só a direção ou a coordenação pode fazer isso.',
  desk_contact_has_no_ai: 'Este contato não é lead: não há IA para devolver. Resolva ou transfira.',
  desk_target_not_in_team: 'Essa pessoa não está na equipe da central.',
  desk_queue_unknown: 'Setor desconhecido.',
  desk_snooze_out_of_range: 'Escolha um horário entre 5 minutos e 30 dias a partir de agora.',
  desk_priority_invalid: 'Prioridade inválida.',
  desk_too_many_tags: 'No máximo 10 etiquetas.',
  desk_member_not_eligible: 'Só vendedores, coordenação e direção ativos entram na equipe.',
  desk_capacity_invalid: 'A capacidade vai de 1 a 100 conversas.',
  desk_queues_need_vendas_suporte: 'Os setores Vendas e Suporte são obrigatórios.',
  desk_hours_invalid: 'Horário de atendimento inválido.',
  desk_auto_resolve_invalid: 'O encerramento automático vai de 1 a 720 horas.',
  desk_owner_change_forbidden: 'Você só pode pegar lead sem dono ou soltar um lead seu.',
  desk_activity_owner_forbidden: 'Você só agenda para você mesmo.',
  desk_meeting_needs_date: 'Reunião precisa de data e hora.',
  desk_activity_not_found: 'Atividade não encontrada.',
  desk_activity_linked_mark_done: 'Atividade de lead não se apaga: marque como concluída.',
  desk_report_range_invalid: 'Período inválido (até 400 dias).',
  desk_quick_replies_too_many: 'No máximo 50 respostas rápidas.',
  desk_mode_invalid: 'Modo de distribuição inválido.',
  desk_queues_invalid: 'Cadastre de 1 a 8 setores.',
  lead_not_found: 'Lead não encontrado.',
};

/** Traduz o código do banco ("desk_forbidden") em frase para a tela. */
export function deskErrorMessage(error: unknown): string {
  const raw = error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message || '')
    : String(error || '');
  for (const [code, text] of Object.entries(DESK_ERRORS)) {
    if (raw.includes(code)) return text;
  }
  if (raw.includes('desk_quick_reply_invalid') || raw.includes('desk_queue_invalid')) {
    return 'Há um item inválido na lista. Confira atalhos e setores.';
  }
  return raw || 'Não foi possível concluir. Tente de novo.';
}
