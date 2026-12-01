import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Clock3, Gauge, Link2, Sparkles, Users, Library, Bot } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import type { HubBootstrap } from '../types';
import { HubBook } from './HubShelf';
import { hubShelfCovers } from './covers';

export type HubStudioTarget = 'next-lesson' | 'library' | 'adapt' | 'cefr' | 'students' | 'learners' | 'wolfie' | 'plans' | 'materials';

interface Seat { id: string; name: string; level: string | null; objective: string | null; assignments: Array<{ title: string; status: string; done_at: string | null; created_at: string; student_note: string }> }
interface Recent { id: string; title: string; level_tag: string | null; niche: string | null; kind: string }

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

function parseSeats(payload: unknown): Seat[] {
  return (Array.isArray(payload) ? payload : []).flatMap((row) => {
    if (!isRecord(row) || typeof row.id !== 'string') return [];
    const assignments = (Array.isArray(row.assignments) ? row.assignments : []).flatMap((a) => isRecord(a)
      ? [{ title: str(a.title), status: str(a.status), done_at: a.done_at ? str(a.done_at) : null, created_at: str(a.created_at), student_note: str(a.student_note) }] : []);
    return [{ id: row.id, name: str(row.display_name) || 'Aluno', level: row.level_tag ? str(row.level_tag) : null, objective: row.objective ? str(row.objective) : null, assignments }];
  });
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };

const Meter: React.FC<{ label: string; used?: number; limit?: number | null }> = ({ label, used = 0, limit }) => (
  <div>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}><span>{label}</span><span>{limit == null ? `${used} · ilimitado` : `${used} de ${limit.toLocaleString('pt-BR')}`}</span></div>
    <div className="hs-meter" style={{ marginTop: 7 }}><span style={{ width: `${limit ? Math.min(100, Math.max(2, (used / limit) * 100)) : 4}%` }} /></div>
  </div>
);

const HubStudioOverview: React.FC<{
  bootstrap: HubBootstrap;
  canUseEducator: boolean;
  hasCurrentAccess: boolean;
  trialDaysLeft: number | null;
  onGo: (target: HubStudioTarget) => void;
  extraTodos?: Array<{ title: string; detail: string; action: string; target: HubStudioTarget }>;
}> = ({ bootstrap, canUseEducator, hasCurrentAccess, trialDaysLeft, onGo, extraTodos = [] }) => {
  const [seats, setSeats] = useState<Seat[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const name = (bootstrap.memberProfile?.display_name || bootstrap.account.name).split(' ')[0];
  const e = bootstrap.entitlements;

  useEffect(() => {
    let alive = true;
    if (!canUseEducator) return;
    void supabase.rpc('hub_list_learner_seats', { p_account_id: bootstrap.account.id }).then(({ data }) => { if (alive) setSeats(parseSeats(data)); });
    void supabase.from('hub_educator_materials').select('id,title,level_tag,niche,kind').eq('account_id', bootstrap.account.id).order('created_at', { ascending: false }).limit(4)
      .then(({ data }) => { if (alive) setRecent(((data || []) as unknown[]).flatMap((r) => isRecord(r) && typeof r.id === 'string' ? [{ id: r.id, title: str(r.title) || 'Aula', level_tag: r.level_tag ? str(r.level_tag) : null, niche: r.niche ? str(r.niche) : null, kind: str(r.kind) }] : [])); });
    return () => { alive = false; };
  }, [bootstrap.account.id, canUseEducator]);

  const todos = useMemo(() => {
    const out: Array<{ icon: React.ReactNode; title: string; detail: string; action: string; target: HubStudioTarget; primary?: boolean }> = [];
    const done = seats.flatMap((s) => s.assignments.filter((a) => a.status === 'DONE').map((a) => ({ s, a }))).sort((x, y) => (y.a.done_at || '').localeCompare(x.a.done_at || ''));
    if (done[0]) out.push({ icon: <Check size={18} />, title: `${done[0].s.name} concluiu "${done[0].a.title}"`, detail: done[0].a.student_note ? `“${done[0].a.student_note.slice(0, 80)}”` : 'Veja como foi e mande a próxima.', action: 'Ver alunos', target: 'learners' });
    const pending = seats.flatMap((s) => s.assignments.filter((a) => a.status !== 'DONE').map((a) => ({ s, a })));
    if (pending.length) out.push({ icon: <Clock3 size={18} />, title: `${pending.length} ${pending.length === 1 ? 'tarefa ainda não feita' : 'tarefas ainda não feitas'}`, detail: pending.slice(0, 2).map(({ s, a }) => `${s.name}: ${a.title}`).join(' · '), action: 'Lembrar', target: 'learners' });
    for (const t of extraTodos) out.push({ icon: <Users size={18} />, ...t });
    const next = seats[0];
    out.push({ icon: <Sparkles size={18} />, title: next ? `Prepare a próxima aula de ${next.name}` : 'Prepare sua próxima aula', detail: next ? [next.level, next.objective].filter(Boolean).join(' · ') : 'Aluno, tema e pronto — em menos de um minuto.', action: 'Preparar', target: 'next-lesson', primary: true });
    return out.slice(0, 4);
  }, [extraTodos, seats]);

  return (
    <div>
      <section>
        <span className="hs-kicker">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <h1 style={{ fontSize: 'clamp(30px, 3.4vw, 46px)', fontWeight: 700, marginTop: 6 }}>{greeting()}, {name}.</h1>
        <p style={{ color: 'var(--hs-muted)', marginTop: 6 }}>{hasCurrentAccess ? `${todos.length} ${todos.length === 1 ? 'coisa pede' : 'coisas pedem'} você hoje.` : 'Seu acesso precisa de um plano para continuar.'}</p>
      </section>

      {trialDaysLeft != null && <div className="hs-card" style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><span><b>Seu teste está ativo.</b> <span style={{ color: 'var(--hs-muted)' }}>{trialDaysLeft} {trialDaysLeft === 1 ? 'dia restante' : 'dias restantes'}.</span></span><button type="button" className="hs-btn hs-btn--sm" onClick={() => onGo('plans')}>Ver planos</button></div>}
      {!hasCurrentAccess && <div className="hs-card" style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><b>Escolha um plano para retomar materiais e IA.</b><button type="button" className="hs-btn hs-btn--primary hs-btn--sm" onClick={() => onGo('plans')}>Escolher plano</button></div>}

      <div className="hs-dash">
        <section className="hs-card hs-dash__today" aria-labelledby="hs-today">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}><h2 id="hs-today" style={{ fontSize: 19, fontWeight: 700 }}>O que fazer hoje</h2><span style={{ color: 'var(--hs-muted)', fontSize: 13 }}>{todos.length} {todos.length === 1 ? 'item' : 'itens'}</span></div>
          <div style={{ display: 'grid', gap: 10 }}>
            {todos.map((t) => (
              <div key={t.title} className="hs-todo">
                <span className="hs-todo__icon">{t.icon}</span>
                <div style={{ minWidth: 0 }}><b style={{ display: 'block' }}>{t.title}</b><small style={{ color: 'var(--hs-muted)' }}>{t.detail}</small></div>
                <button type="button" className={`hs-btn hs-btn--sm ${t.primary ? 'hs-btn--primary' : ''}`} onClick={() => onGo(t.target)}>{t.action}</button>
              </div>
            ))}
          </div>
        </section>
        <section className="hs-card hs-dash__usage" aria-labelledby="hs-usage">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}><h2 id="hs-usage" style={{ fontSize: 19, fontWeight: 700 }}>Seu plano este mês</h2><span className="hs-chip">{bootstrap.plan?.name || 'Hub'}</span></div>
          <div style={{ display: 'grid', gap: 14 }}>
            {canUseEducator && <Meter label="Aulas criadas com IA" used={e['educator_ai.generate']?.used} limit={e['educator_ai.generate']?.limit} />}
            {canUseEducator && e['educator_ai.correct'] && <Meter label="Correções pela IA" used={e['educator_ai.correct']?.used} limit={e['educator_ai.correct']?.limit} />}
            {e['team.seats'] && <Meter label="Alunos no Hub" used={e['team.seats']?.used} limit={e['team.seats']?.limit} />}
            {e['wolfie.turn'] && <Meter label="Conversas com o Wolfie" used={e['wolfie.turn']?.used} limit={e['wolfie.turn']?.limit} />}
          </div>
        </section>
        <section className="hs-card hs-dash__recent" aria-labelledby="hs-recent">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><h2 id="hs-recent" style={{ fontSize: 19, fontWeight: 700 }}>Últimas aulas</h2><button type="button" className="hs-btn hs-btn--sm" onClick={() => onGo('materials')}>Minhas aulas</button></div>
          {recent.length ? <div style={{ display: 'flex', gap: 14, overflow: 'hidden', padding: '14px 4px 6px', ['--hs-book-w' as string]: '84px', perspective: 1200 } as React.CSSProperties}>
            {hubShelfCovers(recent.slice(0, 3)).map(({ item, cover }) => <HubBook key={item.id} item={item} cover={cover} usePhoto onOpen={() => onGo('materials')} />)}
          </div> : <p style={{ color: 'var(--hs-muted)', fontSize: 14, marginTop: 10 }}>Sua primeira aula aparece aqui.</p>}
        </section>
        <section className="hs-card" aria-labelledby="hs-next">
          <h2 id="hs-next" style={{ fontSize: 19, fontWeight: 700, marginBottom: 14 }}>O que você precisa para a próxima aula?</h2>
          <div className="hs-quick">
            {([
              ['next-lesson', 'Criar aula', 'Aluno, tema e pronto', Sparkles, canUseEducator],
              ['library', 'Biblioteca', 'Aulas prontas na estante', Library, true],
              ['adapt', 'Adaptar um texto', 'Texto, link ou print', Link2, canUseEducator],
              ['cefr', 'Checar nível', 'CEFR em segundos', Gauge, canUseEducator],
              ['wolfie', 'Praticar com o Wolfie', 'Conversa guiada', Bot, !canUseEducator],
            ] as Array<[HubStudioTarget, string, string, typeof Sparkles, boolean]>).filter((x) => x[4]).map(([target, title, sub, Icon]) => (
              <button key={target} type="button" className="hs-tool" onClick={() => onGo(target)}><span className="hs-tool__icon"><Icon size={19} /></span><b>{title}</b><small style={{ color: 'var(--hs-muted)' }}>{sub}</small></button>
            ))}
          </div>
        </section>
        {canUseEducator && (
          <section className="hs-card" aria-labelledby="hs-students">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}><h2 id="hs-students" style={{ fontSize: 19, fontWeight: 700 }}>Seus alunos</h2><button type="button" className="hs-btn hs-btn--sm" onClick={() => onGo('learners')}>Ver todos</button></div>
            {seats.length ? <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
              {seats.slice(0, 6).map((s) => {
                const done = s.assignments.filter((a) => a.status === 'DONE').length;
                const total = s.assignments.length;
                return (
                  <div key={s.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 12, borderRadius: 18, border: '1px solid var(--hs-line)', background: 'var(--hs-surface-2)' }}>
                    <span className="hs-tool__icon" style={{ borderRadius: '50%' }}>{s.name[0]}</span>
                    <div style={{ minWidth: 0, flex: 1 }}><b style={{ display: 'block' }}>{s.name}</b><small style={{ color: 'var(--hs-muted)' }}>{[s.level, s.objective].filter(Boolean).join(' · ') || 'Sem objetivo'}</small>
                      <div className="hs-meter" style={{ marginTop: 6 }} aria-label={`${done} de ${total} tarefas feitas`}><span style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div></div>
                  </div>
                );
              })}
            </div> : <p style={{ color: 'var(--hs-muted)', fontSize: 14 }}><BookOpen size={15} style={{ display: 'inline' }} /> Cadastre seu primeiro aluno para acompanhar o progresso aqui.</p>}
          </section>
        )}
      </div>
    </div>
  );
};

export default HubStudioOverview;
