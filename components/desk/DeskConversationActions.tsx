import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  Clock3,
  Flag,
  Hand,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import {
  DESK_STATUS_LABEL,
  PRIORITY_LABEL,
  queueLabel,
  slaCountdown,
  slaState,
  type DeskConversationFields,
  type DeskPriority,
  type DeskTeam,
} from '../../lib/desk';
import type { DeskService } from '../../services/deskService';

/**
 * Barra da central na conversa aberta: situação, setor, prazo e as ações
 * (assumir, transferir, adiar, resolver, reabrir, devolver à IA, prioridade).
 * Toda ação passa pelo banco, que confere se a pessoa pode agir.
 */

interface Props {
  tenantId: string;
  conversation: DeskConversationFields & { id: string; contact_kind: string | null; human_handoff_until: string | null };
  team: DeskTeam;
  desk: DeskService;
  onChanged: () => void;
  onError: (message: string) => void;
}

const SNOOZE_OPTIONS = [
  { label: '1 hora', minutes: 60 },
  { label: '3 horas', minutes: 180 },
  { label: 'Amanhã 9h', minutes: -1 },
  { label: '3 dias', minutes: 3 * 24 * 60 },
];

function tomorrowAtNine(): Date {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date;
}

const SLA_CLASS: Record<string, string> = {
  ok: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  soon: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  late: 'bg-red-500/15 text-red-600',
};

export const DeskConversationActions: React.FC<Props> = ({
  tenantId,
  conversation,
  team,
  desk,
  onChanged,
  onError,
}) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [panel, setPanel] = useState<'transfer' | 'snooze' | null>(null);
  const [targetUser, setTargetUser] = useState('');
  const [targetQueue, setTargetQueue] = useState(conversation.queue || '');

  const me = team.me.userId;
  const status = conversation.desk_status || 'IA';
  const handoffActive = Boolean(conversation.human_handoff_until && Date.parse(conversation.human_handoff_until) > Date.now());
  const isMine = conversation.assigned_to === me;
  const isLead = conversation.contact_kind === 'lead' || conversation.contact_kind === 'unknown';
  const sla = slaState(conversation);
  const assigneeName = useMemo(
    () => team.members.find((m) => m.userId === conversation.assigned_to)?.name,
    [team.members, conversation.assigned_to],
  );
  const transferTargets = team.members.filter((m) => m.active && m.userId !== conversation.assigned_to);

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await action();
      setPanel(null);
      onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Não foi possível concluir.');
    } finally {
      setBusy(null);
    }
  };

  const button = 'inline-flex min-h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-black disabled:opacity-50';
  const icon = (key: string, node: React.ReactNode) =>
    busy === key ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : node;

  return (
    <div className="shrink-0 space-y-2 border-b border-brand-border bg-brand-surface px-3 py-2 sm:px-4" data-tour="desk-actions">
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-black uppercase tracking-wider">
        <span className="rounded-lg bg-brand-surface-2 px-2 py-1 text-brand-text">{DESK_STATUS_LABEL[status]}</span>
        <span className="rounded-lg bg-sky-500/15 px-2 py-1 text-sky-700 dark:text-sky-300">
          {queueLabel(conversation.queue, team.settings.queues)}
        </span>
        <span className="rounded-lg bg-brand-surface-2 px-2 py-1 text-brand-muted normal-case tracking-normal">
          {assigneeName ? (isMine ? 'Com você' : `Com ${assigneeName.split(' ')[0]}`) : 'Sem responsável'}
        </span>
        {sla !== 'none' && (
          <span className={`rounded-lg px-2 py-1 normal-case tracking-normal ${SLA_CLASS[sla]}`}>
            {conversation.sla_breached && !conversation.sla_due_at ? 'Prazo estourado' : slaCountdown(conversation.sla_due_at)}
          </span>
        )}
        {conversation.snoozed_until && (
          <span className="rounded-lg bg-violet-500/15 px-2 py-1 normal-case tracking-normal text-violet-700 dark:text-violet-300">
            volta {new Date(conversation.snoozed_until).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
        <label className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal text-brand-muted">
          <Flag size={12} aria-hidden="true" />
          <span className="sr-only">Prioridade</span>
          <select
            value={conversation.priority || 'NORMAL'}
            disabled={busy !== null}
            onChange={(event) => void run('priority', () =>
              desk.setMeta(tenantId, conversation.id, event.target.value as DeskPriority, null))}
            className="rounded-lg border border-brand-border bg-brand-surface-2 px-1.5 py-1 text-[11px] font-bold text-brand-text"
          >
            {(Object.keys(PRIORITY_LABEL) as DeskPriority[]).map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(!isMine || !handoffActive) && status !== 'RESOLVIDA' && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run('take', () => desk.take(tenantId, conversation.id))}
            className={`${button} bg-tenant-primary text-white`}
          >
            {icon('take', <Hand size={14} aria-hidden="true" />)}
            {isMine ? 'Assumir e responder' : 'Assumir'}
          </button>
        )}
        {status !== 'RESOLVIDA' && (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setPanel(panel === 'transfer' ? null : 'transfer')}
              aria-expanded={panel === 'transfer'}
              className={`${button} bg-brand-surface-2 text-brand-text`}
            >
              <ArrowRightLeft size={14} aria-hidden="true" /> Transferir
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setPanel(panel === 'snooze' ? null : 'snooze')}
              aria-expanded={panel === 'snooze'}
              className={`${button} bg-brand-surface-2 text-brand-text`}
            >
              <Clock3 size={14} aria-hidden="true" /> Adiar
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void run('resolve', () => desk.resolve(tenantId, conversation.id))}
              className={`${button} bg-emerald-500/15 text-emerald-700 dark:text-emerald-300`}
            >
              {icon('resolve', <CheckCircle2 size={14} aria-hidden="true" />)} Resolver
            </button>
          </>
        )}
        {status === 'RESOLVIDA' && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run('reopen', () => desk.reopen(tenantId, conversation.id))}
            className={`${button} bg-brand-surface-2 text-brand-text`}
          >
            {icon('reopen', <RotateCcw size={14} aria-hidden="true" />)} Reabrir
          </button>
        )}
        {isLead && status !== 'IA' && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!window.confirm('Devolver este lead para a IA responder de novo?')) return;
              void run('ai', () => desk.returnToAi(tenantId, conversation.id));
            }}
            className={`${button} bg-violet-500/15 text-violet-700 dark:text-violet-300`}
          >
            {icon('ai', <Bot size={14} aria-hidden="true" />)} Devolver à IA
          </button>
        )}
      </div>

      {panel === 'transfer' && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-brand-surface-2 p-2">
          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Setor
            <select
              value={targetQueue}
              onChange={(event) => setTargetQueue(event.target.value)}
              className="mt-1 block min-h-9 rounded-lg border border-brand-border bg-brand-surface px-2 text-xs font-bold normal-case tracking-normal text-brand-text"
            >
              {team.settings.queues.map((q) => (
                <option key={q.key} value={q.key}>{q.label}</option>
              ))}
            </select>
          </label>
          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Pessoa
            <select
              value={targetUser}
              onChange={(event) => setTargetUser(event.target.value)}
              className="mt-1 block min-h-9 rounded-lg border border-brand-border bg-brand-surface px-2 text-xs font-bold normal-case tracking-normal text-brand-text"
            >
              <option value="">Próximo livre do setor</option>
              {transferTargets.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}{m.available ? '' : ' (ausente)'}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run('transfer', () =>
              desk.transfer(tenantId, conversation.id, targetUser || null, targetQueue || null))}
            className={`${button} bg-tenant-primary text-white`}
          >
            {icon('transfer', <ArrowRightLeft size={14} aria-hidden="true" />)} Confirmar
          </button>
        </div>
      )}

      {panel === 'snooze' && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-brand-surface-2 p-2">
          <span className="text-[11px] font-bold text-brand-muted">Aguardar o cliente até:</span>
          {SNOOZE_OPTIONS.map((option) => (
            <button
              key={option.label}
              type="button"
              disabled={busy !== null}
              onClick={() => void run('snooze', () => desk.snooze(
                tenantId,
                conversation.id,
                option.minutes < 0 ? tomorrowAtNine() : new Date(Date.now() + option.minutes * 60_000),
              ))}
              className={`${button} bg-brand-surface text-brand-text`}
            >
              {option.label}
            </button>
          ))}
          <span className="text-[10px] text-brand-muted">Se o cliente responder antes, volta na hora.</span>
        </div>
      )}
    </div>
  );
};

export default DeskConversationActions;
