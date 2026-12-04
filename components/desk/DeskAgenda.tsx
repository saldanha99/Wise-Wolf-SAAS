import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Circle, ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  ACTIVITY_LABEL,
  groupAgenda,
  type ActivityKind,
  type DeskTeam,
  type LeadActivity,
} from '../../lib/desk';
import { deskService as defaultDesk, type DeskService } from '../../services/deskService';

/**
 * Agenda da central (04/12/2026): tarefas, ligações e reuniões do vendedor,
 * ligadas ou não a um lead. O vendedor vê e cria só as dele (o banco garante);
 * a gestão vê a de todos e pode agendar para alguém da equipe.
 */

interface LeadOption {
  id: string;
  name: string;
  phone: string | null;
}

const input = 'min-h-9 rounded-lg border border-brand-border bg-brand-surface-2 px-2 text-xs font-bold text-brand-text';
const KIND_CLASS: Record<ActivityKind, string> = {
  NOTA: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  TAREFA: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  LIGACAO: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  REUNIAO: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
};

function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const emptyForm = () => ({
  kind: 'TAREFA' as ActivityKind,
  title: '',
  details: '',
  due: toLocalInput(new Date(Date.now() + 60 * 60_000)),
  durationMin: 30,
  link: '',
  leadId: '',
  ownerId: '',
});

export const DeskAgenda: React.FC<{ tenantId?: string; desk?: DeskService }> = ({ tenantId, desk = defaultDesk }) => {
  const [team, setTeam] = useState<DeskTeam | null>(null);
  const [items, setItems] = useState<LeadActivity[]>([]);
  const [leads, setLeads] = useState<LeadOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [ownerFilter, setOwnerFilter] = useState('');
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const loadedTeam = await desk.team(tenantId);
      setTeam(loadedTeam);
      const ownerId = loadedTeam.me.kind === 'SELLER' ? loadedTeam.me.userId : ownerFilter || undefined;
      const [activities, leadRows] = await Promise.all([
        desk.listActivities(tenantId, { ownerId }),
        supabase.from('crm_leads').select('id,name,phone').eq('tenant_id', tenantId)
          .order('created_at', { ascending: false }).limit(500),
      ]);
      setItems(activities);
      setLeads(((leadRows.data || []) as LeadOption[]));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar a agenda.');
    } finally {
      setLoading(false);
    }
  }, [desk, ownerFilter, tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(
    () => groupAgenda(showDone ? items : items.filter((item) => !item.done_at)),
    [items, showDone],
  );
  const leadName = useMemo(() => new Map(leads.map((lead) => [lead.id, lead.name])), [leads]);
  const memberName = useMemo(
    () => new Map((team?.members || []).map((member) => [member.userId, member.name])),
    [team],
  );

  const run = async (key: string, action: () => Promise<unknown>) => {
    if (!tenantId) return;
    setBusy(key);
    setError(null);
    try {
      await action();
      await load();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Não foi possível salvar.');
    } finally {
      setBusy(null);
    }
  };

  if (!tenantId) return null;
  const isManager = team?.me.kind === 'MANAGER';

  return (
    <div className="space-y-4" data-tour="desk-agenda">
      <header className="flex flex-wrap items-center gap-3 rounded-3xl border border-brand-border bg-brand-surface p-4 shadow-xs">
        <div className="grid size-11 shrink-0 place-content-center rounded-2xl bg-violet-500/15 text-violet-600">
          <CalendarClock size={22} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-black text-brand-text">Agenda de vendas</h2>
          <p className="text-xs text-brand-muted">Retornos, ligações e reuniões com leads. O que está atrasado aparece primeiro.</p>
        </div>
        {isManager && (
          <select value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)} className={input} aria-label="Agenda de quem">
            <option value="">Toda a equipe</option>
            {team?.members.map((member) => (
              <option key={member.userId} value={member.userId}>{member.name}</option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs font-bold text-brand-muted">
          <input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} />
          Mostrar concluídas
        </label>
      </header>

      {error && <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-bold text-red-600">{error}</p>}

      <form
        className="grid gap-2 rounded-3xl border border-brand-border bg-brand-surface p-4 shadow-xs md:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          void run('new', async () => {
            await desk.saveActivity(tenantId, {
              kind: form.kind,
              title: form.title,
              details: form.details,
              dueAt: form.kind === 'NOTA' || !form.due ? null : new Date(form.due).toISOString(),
              durationMin: form.kind === 'REUNIAO' ? form.durationMin : null,
              link: form.kind === 'REUNIAO' ? form.link || null : null,
              leadId: form.leadId || null,
              ownerId: isManager && form.ownerId ? form.ownerId : null,
            });
            setForm(emptyForm());
          });
        }}
      >
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ActivityKind })} className={input} aria-label="Tipo">
          {(Object.keys(ACTIVITY_LABEL) as ActivityKind[]).map((kind) => (
            <option key={kind} value={kind}>{ACTIVITY_LABEL[kind]}</option>
          ))}
        </select>
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value.slice(0, 200) })} placeholder="O que fazer (ex.: ligar para fechar o plano)" className={`${input} md:col-span-2`} aria-label="Título" />
        <select value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })} className={input} aria-label="Lead">
          <option value="">Sem lead</option>
          {leads.map((lead) => (
            <option key={lead.id} value={lead.id}>{lead.name}{lead.phone ? ` · ${lead.phone.slice(-4)}` : ''}</option>
          ))}
        </select>
        {form.kind !== 'NOTA' && (
          <input type="datetime-local" required={form.kind === 'REUNIAO'} value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} className={input} aria-label="Quando" />
        )}
        <button type="submit" disabled={busy !== null || !form.title.trim()} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-tenant-primary px-3 text-xs font-black text-white disabled:opacity-50">
          {busy === 'new' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
          Agendar
        </button>
        {form.kind === 'REUNIAO' && (
          <>
            <select value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })} className={input} aria-label="Duração">
              {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
            <input type="url" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} placeholder="Link da reunião (https://...)" className={`${input} md:col-span-2`} aria-label="Link da reunião" />
          </>
        )}
        {isManager && (
          <select value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })} className={input} aria-label="Para quem">
            <option value="">Para mim</option>
            {team?.members.filter((m) => m.active).map((member) => (
              <option key={member.userId} value={member.userId}>Para {member.name}</option>
            ))}
          </select>
        )}
        <input value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value.slice(0, 2000) })} placeholder="Detalhes (opcional)" className={`${input} md:col-span-2`} aria-label="Detalhes" />
      </form>

      {loading ? (
        <div className="grid min-h-40 place-content-center text-brand-muted"><Loader2 className="animate-spin" size={26} /></div>
      ) : groups.length === 0 ? (
        <p className="rounded-3xl border border-brand-border bg-brand-surface p-8 text-center text-sm font-bold text-brand-muted">Nada na agenda. Bom momento para puxar a fila.</p>
      ) : (
        groups.map((group) => (
          <section key={group.bucket} className="rounded-3xl border border-brand-border bg-brand-surface p-4 shadow-xs">
            <h3 className={`mb-2 text-sm font-black ${group.bucket === 'late' ? 'text-red-600' : 'text-brand-text'}`}>
              {group.label} <span className="text-brand-muted">({group.items.length})</span>
            </h3>
            <ul className="divide-y divide-brand-border">
              {group.items.map((item) => (
                <li key={item.id} className="flex items-start gap-3 py-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run(item.id, () => desk.setActivityDone(tenantId, item.id, !item.done_at))}
                    aria-label={item.done_at ? 'Marcar como pendente' : 'Marcar como feita'}
                    className="mt-0.5 text-brand-muted hover:text-emerald-600"
                  >
                    {item.done_at ? <CheckCircle2 size={18} className="text-emerald-600" /> : <Circle size={18} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm font-bold ${item.done_at ? 'text-brand-muted line-through' : 'text-brand-text'}`}>
                      <span className={`mr-2 rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase ${KIND_CLASS[item.kind]}`}>{ACTIVITY_LABEL[item.kind]}</span>
                      {item.title}
                    </p>
                    <p className="text-[11px] text-brand-muted">
                      {[
                        item.due_at && new Date(item.due_at).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
                        item.duration_min && `${item.duration_min} min`,
                        item.lead_id && (leadName.get(item.lead_id) || 'lead'),
                        isManager && memberName.get(item.owner_id),
                      ].filter(Boolean).join(' · ')}
                    </p>
                    {item.details && <p className="mt-0.5 text-xs text-brand-muted">{item.details}</p>}
                  </div>
                  {item.link && (
                    <a href={item.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-violet-500/15 px-2 py-1 text-[11px] font-black text-violet-700 dark:text-violet-300">
                      Entrar <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  )}
                  {!item.lead_id && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        if (window.confirm('Apagar esta atividade?')) void run(item.id, () => desk.deleteActivity(tenantId, item.id));
                      }}
                      aria-label="Apagar atividade"
                      className="rounded-lg p-1.5 text-brand-muted hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
};

export default DeskAgenda;
