import { supabase } from '../lib/supabase';
import { parseFunctionErrorAsync } from '../lib/functionInvokeErrors';
import {
  deskErrorMessage,
  type ActivityKind,
  type DeskBusinessHours,
  type DeskPriority,
  type DeskQueue,
  type DeskReport,
  type DeskTeam,
  type LeadActivity,
  type QuickReply,
} from '../lib/desk';

/**
 * Central de vendedores — chamadas ao banco (RPCs `desk_*`) e à IA
 * (`desk-assistant`). Quem pode o quê é decidido no banco; aqui só se traduz o
 * erro para uma frase de tela.
 */

type DeskClient = Pick<typeof supabase, 'rpc' | 'from' | 'functions'>;

export interface DeskSettingsInput {
  distributionMode: 'auto' | 'pull';
  queues: DeskQueue[];
  businessHours: DeskBusinessHours;
  autoResolveHours: number;
  teamQuickReplies: QuickReply[];
}

export interface ActivityInput {
  id?: string | null;
  leadId?: string | null;
  kind: ActivityKind;
  title: string;
  details?: string;
  dueAt?: string | null;
  durationMin?: number | null;
  link?: string | null;
  ownerId?: string | null;
}

export interface DeskQuickReplies {
  mine: QuickReply[];
  team: QuickReply[];
}

export function createDeskService(client: DeskClient = supabase) {
  const call = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error(deskErrorMessage(error));
    return data as T;
  };

  const invoke = async <T,>(fn: string, body: Record<string, unknown>, fallbackMessage: string): Promise<T> => {
    const { data, error } = await client.functions.invoke(fn, { body });
    if (error || (data && typeof data === 'object' && 'error' in data)) {
      const parsed = await parseFunctionErrorAsync({ error, data, fallbackMessage });
      throw new Error(parsed.message || fallbackMessage);
    }
    return data as T;
  };
  const invokeAssistant = <T,>(body: Record<string, unknown>) =>
    invoke<T>('desk-assistant', body, 'A IA da central não respondeu agora.');

  return {
    team: (tenantId: string) => call<DeskTeam>('desk_team', { p_tenant_id: tenantId }),

    take: (tenantId: string, conversationId: string) =>
      call('desk_take', { p_tenant_id: tenantId, p_conversation_id: conversationId }),

    pullNext: (tenantId: string) =>
      call<{ ok: boolean; conversation: { id: string } | null }>('desk_pull_next', { p_tenant_id: tenantId }),

    transfer: (tenantId: string, conversationId: string, targetUserId: string | null, queue: string | null) =>
      call('desk_transfer', {
        p_tenant_id: tenantId,
        p_conversation_id: conversationId,
        p_target_user_id: targetUserId,
        p_queue: queue,
      }),

    returnToAi: (tenantId: string, conversationId: string) =>
      call('desk_return_to_ai', { p_tenant_id: tenantId, p_conversation_id: conversationId }),

    resolve: (tenantId: string, conversationId: string) =>
      call('desk_resolve', { p_tenant_id: tenantId, p_conversation_id: conversationId }),

    reopen: (tenantId: string, conversationId: string) =>
      call('desk_reopen', { p_tenant_id: tenantId, p_conversation_id: conversationId }),

    snooze: (tenantId: string, conversationId: string, until: Date) =>
      call('desk_snooze', {
        p_tenant_id: tenantId,
        p_conversation_id: conversationId,
        p_until: until.toISOString(),
      }),

    setMeta: (tenantId: string, conversationId: string, priority: DeskPriority | null, tags: string[] | null) =>
      call('desk_set_meta', {
        p_tenant_id: tenantId,
        p_conversation_id: conversationId,
        p_priority: priority,
        p_tags: tags,
      }),

    saveMember: (
      tenantId: string,
      member: { userId: string; queues: string[]; available: boolean; active: boolean; capacity: number },
    ) => call<DeskTeam>('desk_save_member', {
      p_tenant_id: tenantId,
      p_user_id: member.userId,
      p_queues: member.queues,
      p_available: member.available,
      p_active: member.active,
      p_capacity: member.capacity,
    }),

    setMyAvailability: (tenantId: string, available: boolean) =>
      call<DeskTeam>('desk_set_my_availability', { p_tenant_id: tenantId, p_available: available }),

    saveSettings: (tenantId: string, input: DeskSettingsInput) =>
      call<DeskTeam>('desk_save_settings', {
        p_tenant_id: tenantId,
        p_distribution_mode: input.distributionMode,
        p_queues: input.queues,
        p_business_hours: input.businessHours,
        p_auto_resolve_hours: input.autoResolveHours,
        p_team_quick_replies: input.teamQuickReplies,
      }),

    quickReplies: (tenantId: string) =>
      call<DeskQuickReplies>('desk_quick_replies', { p_tenant_id: tenantId }),

    saveMyQuickReplies: (tenantId: string, items: QuickReply[]) =>
      call<DeskQuickReplies>('desk_save_my_quick_replies', { p_tenant_id: tenantId, p_items: items }),

    setLeadOwner: (tenantId: string, leadId: string, ownerId: string | null) =>
      call('desk_set_lead_owner', { p_tenant_id: tenantId, p_lead_id: leadId, p_owner_id: ownerId }),

    saveActivity: (tenantId: string, input: ActivityInput) =>
      call<LeadActivity>('desk_save_activity', {
        p_tenant_id: tenantId,
        p_id: input.id ?? null,
        p_lead_id: input.leadId ?? null,
        p_kind: input.kind,
        p_title: input.title,
        p_details: input.details ?? '',
        p_due_at: input.dueAt ?? null,
        p_duration_min: input.durationMin ?? null,
        p_link: input.link ?? null,
        p_owner_id: input.ownerId ?? null,
      }),

    setActivityDone: (tenantId: string, id: string, done: boolean) =>
      call('desk_set_activity_done', { p_tenant_id: tenantId, p_id: id, p_done: done }),

    deleteActivity: (tenantId: string, id: string) =>
      call('desk_delete_activity', { p_tenant_id: tenantId, p_id: id }),

    /** Agenda: o banco (RLS) já limita o vendedor às atividades dele. */
    async listActivities(tenantId: string, opts: { leadId?: string; ownerId?: string } = {}): Promise<LeadActivity[]> {
      let query = client
        .from('crm_lead_activities')
        .select('id,tenant_id,lead_id,kind,title,details,owner_id,due_at,duration_min,link,done_at,created_at')
        .eq('tenant_id', tenantId)
        .order('due_at', { ascending: true, nullsFirst: false })
        .limit(300);
      if (opts.leadId) query = query.eq('lead_id', opts.leadId);
      if (opts.ownerId) query = query.eq('owner_id', opts.ownerId);
      const { data, error } = await query;
      if (error) throw new Error(deskErrorMessage(error));
      return (data || []) as LeadActivity[];
    },

    report: (tenantId: string, from: Date, to: Date) =>
      call<DeskReport>('desk_report', {
        p_tenant_id: tenantId,
        p_from: from.toISOString(),
        p_to: to.toISOString(),
      }),

    suggest: (tenantId: string, conversationId: string) =>
      invokeAssistant<{ suggestion: string }>({ action: 'suggest', tenantId, conversationId }),

    review: (tenantId: string) =>
      invokeAssistant<{ reviewed: number; skipped: number }>({ action: 'review', tenantId }),

    /** Vendedor novo: cria a conta (papel COMMERCIAL) e já põe na equipe. */
    createSeller: (input: { tenantId: string; name: string; email: string; phone?: string; queues: string[] }) =>
      invoke<{ userId: string; deskMember: boolean; message: string }>(
        'create-commercial-account',
        input,
        'Não foi possível criar a conta do vendedor.',
      ),
  };
}

export type DeskService = ReturnType<typeof createDeskService>;
export const deskService = createDeskService();
