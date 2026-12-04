import React, { useCallback, useEffect, useState } from 'react';
import { Headset, Loader2, Save, UserPlus } from 'lucide-react';
import {
  validateQuickReplies,
  type DeskQueue,
  type DeskSettings,
  type DeskTeam,
  type QuickReply,
} from '../../lib/desk';
import { deskService as defaultDesk, type DeskService } from '../../services/deskService';
import QuickRepliesEditor from './QuickRepliesEditor';

/**
 * Equipe da central (04/12/2026).
 *
 * Direção/coordenação: quem atende, em que setor, quantas conversas por vez,
 * modo de distribuição, prazos por setor, horário e respostas da equipe.
 * Vendedor: só as respostas rápidas dele.
 */

const WEEKDAYS = [
  { value: 1, label: 'Seg' },
  { value: 2, label: 'Ter' },
  { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' },
  { value: 5, label: 'Sex' },
  { value: 6, label: 'Sáb' },
  { value: 7, label: 'Dom' },
];

const ROLE_LABEL: Record<string, string> = {
  COMMERCIAL: 'Vendedor',
  COORDINATOR: 'Coordenação',
  SCHOOL_ADMIN: 'Direção',
};

const input = 'min-h-9 rounded-lg border border-brand-border bg-brand-surface-2 px-2 text-xs font-bold text-brand-text';
const card = 'rounded-3xl border border-brand-border bg-brand-surface p-4 shadow-xs sm:p-5';

export const DeskTeamPanel: React.FC<{ tenantId?: string; desk?: DeskService }> = ({ tenantId, desk = defaultDesk }) => {
  const [team, setTeam] = useState<DeskTeam | null>(null);
  const [settings, setSettings] = useState<DeskSettings | null>(null);
  const [teamReplies, setTeamReplies] = useState<QuickReply[]>([]);
  const [myReplies, setMyReplies] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newSeller, setNewSeller] = useState({ name: '', email: '', phone: '', queues: ['VENDAS'] });
  const [addUserId, setAddUserId] = useState('');

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const [loaded, replies] = await Promise.all([desk.team(tenantId), desk.quickReplies(tenantId)]);
      setTeam(loaded);
      setSettings(loaded.settings);
      setTeamReplies(replies.team || []);
      setMyReplies(replies.mine || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar a equipe.');
    } finally {
      setLoading(false);
    }
  }, [desk, tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, action: () => Promise<void>, ok?: string) => {
    setSaving(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (ok) setNotice(ok);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Não foi possível salvar.');
    } finally {
      setSaving(null);
    }
  };

  if (!tenantId) return null;
  if (loading) {
    return (
      <div className="grid min-h-64 place-content-center gap-2 text-brand-muted">
        <Loader2 className="mx-auto animate-spin" size={28} />
        <span className="text-xs font-bold">Carregando a equipe...</span>
      </div>
    );
  }
  if (!team || !settings) {
    return <p role="alert" className="rounded-2xl bg-red-500/10 p-4 text-sm font-bold text-red-600">{error || 'Sem acesso à central.'}</p>;
  }

  const isManager = team.me.kind === 'MANAGER';
  const queues = settings.queues;
  const memberIds = new Set(team.members.map((m) => m.userId));
  const candidates = team.candidates.filter((c) => !memberIds.has(c.userId));

  const saveMember = (member: DeskTeam['members'][number], patch: Partial<DeskTeam['members'][number]>) =>
    act(`member:${member.userId}`, async () => {
      const next = { ...member, ...patch };
      setTeam(await desk.saveMember(tenantId, next));
    });

  const setQueue = (index: number, patch: Partial<DeskQueue>) =>
    setSettings({ ...settings, queues: queues.map((q, i) => (i === index ? { ...q, ...patch } : q)) });

  const feedback = (
    <>
      {error && <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-bold text-red-600">{error}</p>}
      {notice && <p role="status" className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-700 dark:text-emerald-300">{notice}</p>}
    </>
  );

  const myRepliesCard = (
    <section className={card}>
      <h3 className="text-base font-black text-brand-text">Minhas respostas rápidas</h3>
      <p className="mb-3 text-xs text-brand-muted">Na conversa, digite “/” e o atalho. As suas aparecem antes das da equipe.</p>
      <QuickRepliesEditor items={myReplies} onChange={setMyReplies} disabled={saving !== null} />
      <button
        type="button"
        disabled={saving !== null}
        onClick={() => {
          const invalid = validateQuickReplies(myReplies);
          if (invalid) {
            setError(invalid);
            return;
          }
          void act('mine', async () => {
            const saved = await desk.saveMyQuickReplies(tenantId, myReplies);
            setMyReplies(saved.mine || []);
          }, 'Suas respostas rápidas foram salvas.');
        }}
        className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-tenant-primary px-4 text-xs font-black text-white disabled:opacity-50"
      >
        {saving === 'mine' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
        Salvar minhas respostas
      </button>
    </section>
  );

  if (!isManager) {
    return <div className="space-y-4">{feedback}{myRepliesCard}</div>;
  }

  return (
    <div className="space-y-4" data-tour="desk-team">
      <header className={`${card} flex items-center gap-3`}>
        <div className="grid size-11 shrink-0 place-content-center rounded-2xl bg-tenant-primary/15 text-tenant-primary">
          <Headset size={22} aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-xl font-black text-brand-text">Equipe de atendimento</h2>
          <p className="text-xs text-brand-muted">
            Quem atende o WhatsApp, em que setor e quantas conversas por vez. A IA continua no primeiro contato do lead;
            quando ela passa para humano, a conversa cai aqui.
          </p>
        </div>
      </header>
      {feedback}

      <section className={card}>
        <h3 className="mb-3 text-base font-black text-brand-text">Quem atende</h3>
        {team.members.length === 0 && <p className="text-xs text-brand-muted">Ninguém na equipe ainda. Crie um vendedor ou adicione alguém abaixo.</p>}
        <div className="space-y-2">
          {team.members.map((member) => (
            <div key={member.userId} className={`grid gap-2 rounded-2xl border border-brand-border p-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] lg:items-center ${member.active ? '' : 'opacity-60'}`}>
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-brand-text">{member.name}</p>
                <p className="text-[11px] text-brand-muted">
                  {ROLE_LABEL[member.role || ''] || member.role || '—'} · {member.openCount} em aberto
                </p>
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label={`Setores de ${member.name}`}>
                {queues.map((q) => {
                  const on = member.queues.includes(q.key);
                  return (
                    <button
                      key={q.key}
                      type="button"
                      disabled={saving !== null}
                      aria-pressed={on}
                      onClick={() => void saveMember(member, {
                        queues: on ? member.queues.filter((k) => k !== q.key) : [...member.queues, q.key],
                      })}
                      className={`rounded-lg px-2 py-1 text-[11px] font-black ${on ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-brand-surface-2 text-brand-muted'}`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1 text-[11px] font-bold text-brand-muted">
                Até
                <input
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={member.capacity}
                  disabled={saving !== null}
                  onBlur={(event) => {
                    const value = Number(event.target.value);
                    if (value !== member.capacity && value >= 1 && value <= 100) void saveMember(member, { capacity: value });
                  }}
                  className={`${input} w-16`}
                  aria-label={`Capacidade de ${member.name}`}
                />
                por vez
              </label>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => void saveMember(member, { available: !member.available })}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-black ${member.available ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-brand-surface-2 text-brand-muted'}`}
              >
                {member.available ? 'Disponível' : 'Pausado'}
              </button>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => {
                  if (member.active && !window.confirm(`Tirar ${member.name} da equipe? As conversas abertas dele voltam para a fila.`)) return;
                  void saveMember(member, { active: !member.active });
                }}
                className="rounded-lg px-2 py-1.5 text-[11px] font-black text-brand-muted hover:bg-brand-surface-2"
              >
                {member.active ? 'Tirar da equipe' : 'Reativar'}
              </button>
            </div>
          ))}
        </div>

        {candidates.length > 0 && (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
              Adicionar alguém que já tem conta
              <select value={addUserId} onChange={(event) => setAddUserId(event.target.value)} className={`${input} mt-1 block normal-case tracking-normal`}>
                <option value="">Escolha...</option>
                {candidates.map((c) => (
                  <option key={c.userId} value={c.userId}>{c.name} ({ROLE_LABEL[c.role] || c.role})</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!addUserId || saving !== null}
              onClick={() => void act('add', async () => {
                setTeam(await desk.saveMember(tenantId, {
                  userId: addUserId, queues: ['VENDAS'], available: true, active: true, capacity: 8,
                }));
                setAddUserId('');
              })}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-brand-surface-2 px-3 text-xs font-black text-brand-text disabled:opacity-50"
            >
              Adicionar
            </button>
          </div>
        )}
      </section>

      <section className={card}>
        <h3 className="text-base font-black text-brand-text">Novo vendedor</h3>
        <p className="mb-3 text-xs text-brand-muted">
          Cria o acesso com papel de vendedor: ele vê só as conversas dele e a fila do setor, o funil e a agenda.
          Recebe por e-mail o link para criar a senha.
        </p>
        <form
          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            void act('seller', async () => {
              await desk.createSeller({ tenantId, ...newSeller });
              setNewSeller({ name: '', email: '', phone: '', queues: ['VENDAS'] });
              await load();
            }, 'Vendedor criado. O e-mail de ativação foi enviado.');
          }}
        >
          <input required value={newSeller.name} onChange={(e) => setNewSeller({ ...newSeller, name: e.target.value })} placeholder="Nome" className={input} aria-label="Nome do vendedor" />
          <input required type="email" value={newSeller.email} onChange={(e) => setNewSeller({ ...newSeller, email: e.target.value })} placeholder="E-mail" className={input} aria-label="E-mail do vendedor" />
          <input value={newSeller.phone} onChange={(e) => setNewSeller({ ...newSeller, phone: e.target.value })} placeholder="WhatsApp (opcional)" className={input} aria-label="Telefone do vendedor" />
          <button type="submit" disabled={saving !== null} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-tenant-primary px-4 text-xs font-black text-white disabled:opacity-50">
            {saving === 'seller' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
            Criar acesso
          </button>
        </form>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-base font-black text-brand-text">Regras da central</h3>
        <div className="grid gap-4 lg:grid-cols-2">
          <fieldset>
            <legend className="text-[10px] font-black uppercase tracking-wider text-brand-muted">Distribuição</legend>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-brand-surface-2 p-1">
              {([['auto', 'Automática'], ['pull', 'Cada um puxa']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={settings.distributionMode === value}
                  onClick={() => setSettings({ ...settings, distributionMode: value })}
                  className={`rounded-lg px-3 py-2 text-xs font-black ${settings.distributionMode === value ? 'bg-brand-surface text-brand-text shadow-xs' : 'text-brand-muted'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-brand-muted">
              {settings.distributionMode === 'auto'
                ? 'A conversa vai para quem está disponível e com menos conversas abertas; lead que já tem dono volta para o dono.'
                : 'As conversas ficam na fila; cada um clica em “Pegar próximo da fila”.'}
            </p>
          </fieldset>

          <fieldset>
            <legend className="text-[10px] font-black uppercase tracking-wider text-brand-muted">Horário de atendimento (o prazo só corre dentro dele)</legend>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input type="time" value={settings.businessHours.start} onChange={(e) => setSettings({ ...settings, businessHours: { ...settings.businessHours, start: e.target.value } })} className={input} aria-label="Início do atendimento" />
              <span className="text-xs text-brand-muted">até</span>
              <input type="time" value={settings.businessHours.end} onChange={(e) => setSettings({ ...settings, businessHours: { ...settings.businessHours, end: e.target.value } })} className={input} aria-label="Fim do atendimento" />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {WEEKDAYS.map((day) => {
                const on = settings.businessHours.days.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSettings({
                      ...settings,
                      businessHours: {
                        ...settings.businessHours,
                        days: on
                          ? settings.businessHours.days.filter((d) => d !== day.value)
                          : [...settings.businessHours.days, day.value].sort(),
                      },
                    })}
                    className={`rounded-lg px-2 py-1 text-[11px] font-black ${on ? 'bg-tenant-primary/15 text-tenant-primary' : 'bg-brand-surface-2 text-brand-muted'}`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="lg:col-span-2">
            <legend className="text-[10px] font-black uppercase tracking-wider text-brand-muted">Setores e prazo para a primeira resposta</legend>
            <div className="mt-1 space-y-1.5">
              {queues.map((q, index) => (
                <div key={index} className="flex flex-wrap items-center gap-2">
                  <input value={q.label} onChange={(e) => setQueue(index, { label: e.target.value.slice(0, 40) })} className={`${input} w-40`} aria-label={`Nome do setor ${q.key}`} />
                  <span className="text-[10px] font-bold text-brand-muted">{q.key}</span>
                  <input type="number" min={1} max={1440} value={q.sla_min} onChange={(e) => setQueue(index, { sla_min: Number(e.target.value) })} className={`${input} w-20`} aria-label={`Prazo do setor ${q.label}`} />
                  <span className="text-[11px] text-brand-muted">min</span>
                  {q.key !== 'VENDAS' && q.key !== 'SUPORTE' && (
                    <button type="button" onClick={() => setSettings({ ...settings, queues: queues.filter((_, i) => i !== index) })} className="text-[11px] font-black text-red-500">remover</button>
                  )}
                </div>
              ))}
              {queues.length < 8 && (
                <button
                  type="button"
                  onClick={() => {
                    const label = window.prompt('Nome do novo setor (ex.: Pós-venda)');
                    const key = (label || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]+/g, '_').replace(/^_|_$/g, '').slice(0, 20);
                    if (!label || key.length < 2 || queues.some((q) => q.key === key)) return;
                    setSettings({ ...settings, queues: [...queues, { key, label: label.trim().slice(0, 40), sla_min: 30 }] });
                  }}
                  className="text-xs font-black text-tenant-primary"
                >
                  + setor
                </button>
              )}
            </div>
          </fieldset>

          <label className="text-[10px] font-black uppercase tracking-wider text-brand-muted">
            Resolver sozinha depois de (horas sem o contato responder)
            <input type="number" min={1} max={720} value={settings.autoResolveHours} onChange={(e) => setSettings({ ...settings, autoResolveHours: Number(e.target.value) })} className={`${input} mt-1 block w-24`} />
          </label>
        </div>

        <h4 className="mt-5 text-sm font-black text-brand-text">Respostas rápidas da equipe</h4>
        <p className="mb-2 text-xs text-brand-muted">Todo mundo da central usa. Cada pessoa pode ter as suas também.</p>
        <QuickRepliesEditor items={teamReplies} onChange={setTeamReplies} disabled={saving !== null} />

        <button
          type="button"
          disabled={saving !== null}
          onClick={() => {
            const invalid = validateQuickReplies(teamReplies);
            if (invalid) {
              setError(invalid);
              return;
            }
            void act('settings', async () => {
              const saved = await desk.saveSettings(tenantId, {
                distributionMode: settings.distributionMode,
                queues: settings.queues,
                businessHours: settings.businessHours,
                autoResolveHours: settings.autoResolveHours,
                teamQuickReplies: teamReplies,
              });
              setTeam(saved);
              setSettings(saved.settings);
            }, 'Regras da central salvas.');
          }}
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-tenant-primary px-4 text-xs font-black text-white disabled:opacity-50"
        >
          {saving === 'settings' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          Salvar regras
        </button>
      </section>

      {myRepliesCard}
    </div>
  );
};

export default DeskTeamPanel;
