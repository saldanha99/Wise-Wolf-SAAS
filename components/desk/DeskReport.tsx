import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, Sparkles } from 'lucide-react';
import {
  conversionPct,
  formatDuration,
  queueLabel,
  scoreTone,
  type DeskQueue,
  type DeskReport as DeskReportData,
} from '../../lib/desk';
import { deskService as defaultDesk, type DeskService } from '../../services/deskService';

/**
 * Produção da central (04/12/2026): por pessoa e por setor — atendimentos,
 * tempo até a primeira resposta, prazo cumprido, leads, experimentais,
 * matrículas e a nota de qualidade que a IA dá às conversas resolvidas.
 * Vendedor vê só a própria linha (o banco recorta).
 */

const PERIODS = [
  { key: '7', label: '7 dias' },
  { key: '30', label: '30 dias' },
  { key: 'month', label: 'Este mês' },
] as const;

type PeriodKey = typeof PERIODS[number]['key'];

function range(period: PeriodKey): { from: Date; to: Date } {
  const to = new Date();
  if (period === 'month') return { from: new Date(to.getFullYear(), to.getMonth(), 1), to };
  return { from: new Date(to.getTime() - Number(period) * 86_400_000), to };
}

const TONE_CLASS = {
  none: 'text-brand-muted',
  good: 'text-emerald-600',
  ok: 'text-amber-600',
  bad: 'text-red-600',
};

const pct = (value: number | null | undefined) => (value === null || value === undefined ? '—' : `${value}%`);

export const DeskReport: React.FC<{ tenantId?: string; desk?: DeskService }> = ({ tenantId, desk = defaultDesk }) => {
  const [period, setPeriod] = useState<PeriodKey>('30');
  const [report, setReport] = useState<DeskReportData | null>(null);
  const [queues, setQueues] = useState<DeskQueue[]>([]);
  const [isManager, setIsManager] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const { from, to } = range(period);
      const [data, team] = await Promise.all([desk.report(tenantId, from, to), desk.team(tenantId)]);
      setReport(data);
      setQueues(team.settings.queues);
      setIsManager(team.me.kind === 'MANAGER');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar o relatório.');
    } finally {
      setLoading(false);
    }
  }, [desk, period, tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async () => {
    if (!tenantId) return;
    setReviewing(true);
    setError(null);
    setNotice(null);
    try {
      const result = await desk.review(tenantId);
      setNotice(result.reviewed > 0
        ? `${result.reviewed} conversa(s) avaliada(s) pela IA.`
        : 'Nenhuma conversa nova para avaliar (só entram as resolvidas com pelo menos duas falas da equipe).');
      await load();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'A IA não avaliou agora.');
    } finally {
      setReviewing(false);
    }
  };

  if (!tenantId) return null;
  const totals = report?.totals || {};

  return (
    <div className="space-y-4" data-tour="desk-report">
      <header className="flex flex-wrap items-center gap-3 rounded-3xl border border-brand-border bg-brand-surface p-4 shadow-xs">
        <div className="grid size-11 shrink-0 place-content-center rounded-2xl bg-sky-500/15 text-sky-600">
          <BarChart3 size={22} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-black text-brand-text">{report?.scope === 'me' ? 'Minha produção' : 'Produção do atendimento'}</h2>
          <p className="text-xs text-brand-muted">Contado a partir do momento em que a conversa chega para um humano.</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-brand-surface-2 p-1" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={period === p.key}
              onClick={() => setPeriod(p.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-black ${period === p.key ? 'bg-brand-surface text-brand-text shadow-xs' : 'text-brand-muted'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {isManager && (
          <button
            type="button"
            onClick={() => void handleReview()}
            disabled={reviewing}
            title="A IA lê as conversas resolvidas dos últimos 30 dias que ainda não têm nota (até 10 por vez)"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-xs font-black text-white disabled:opacity-50"
          >
            {reviewing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            Avaliar conversas agora
          </button>
        )}
      </header>

      {error && <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-bold text-red-600">{error}</p>}
      {notice && <p role="status" className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-700 dark:text-emerald-300">{notice}</p>}

      {loading || !report ? (
        <div className="grid min-h-40 place-content-center text-brand-muted"><Loader2 className="animate-spin" size={26} /></div>
      ) : (
        <>
          {report.scope === 'team' && (
            <section className="grid grid-cols-2 gap-2 md:grid-cols-5">
              {[
                ['Chegaram para humano', totals.queued ?? 0],
                ['Respondidas', totals.replied ?? 0],
                ['1ª resposta (média)', formatDuration(totals.avgWaitSeconds)],
                ['No prazo', pct(totals.withinSlaPct)],
                ['Devolvidas à IA', totals.returnedToAi ?? 0],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border border-brand-border bg-brand-surface p-3">
                  <p className="text-[10px] font-black uppercase tracking-wider text-brand-muted">{label}</p>
                  <p className="mt-1 text-2xl font-black text-brand-text">{value}</p>
                </div>
              ))}
            </section>
          )}

          <section className="overflow-x-auto rounded-3xl border border-brand-border bg-brand-surface shadow-xs">
            <table className="w-full min-w-[56rem] text-left text-xs">
              <thead className="border-b border-brand-border text-[10px] font-black uppercase tracking-wider text-brand-muted">
                <tr>
                  <th className="p-3">Pessoa</th>
                  <th className="p-3 text-right">Recebidas</th>
                  <th className="p-3 text-right">Respondidas</th>
                  <th className="p-3 text-right">1ª resposta</th>
                  <th className="p-3 text-right">No prazo</th>
                  <th className="p-3 text-right">Resolvidas</th>
                  <th className="p-3 text-right">Abertas agora</th>
                  <th className="p-3 text-right">Leads novos</th>
                  <th className="p-3 text-right">Experimentais</th>
                  <th className="p-3 text-right">Matrículas</th>
                  <th className="p-3 text-right" title="Média da nota da IA (cordialidade, clareza, resolução e tom)">Qualidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {report.people.length === 0 && (
                  <tr><td colSpan={11} className="p-6 text-center text-brand-muted">Sem atendimento no período.</td></tr>
                )}
                {report.people.map((person) => {
                  const tone = scoreTone(person.reviewScore);
                  const conversion = conversionPct(person.won, person.leadsOwned);
                  return (
                    <tr key={person.userId}>
                      <td className="p-3 font-black text-brand-text">{person.name}</td>
                      <td className="p-3 text-right">{person.assigned}</td>
                      <td className="p-3 text-right">{person.replied}</td>
                      <td className="p-3 text-right">{formatDuration(person.avgWaitSeconds)}</td>
                      <td className={`p-3 text-right ${person.slaBreaches > 0 ? 'text-red-600' : ''}`}>
                        {pct(person.withinSlaPct)}{person.slaBreaches > 0 ? ` · ${person.slaBreaches} estouro(s)` : ''}
                      </td>
                      <td className="p-3 text-right">{person.resolved}</td>
                      <td className="p-3 text-right">{person.openNow}</td>
                      <td className="p-3 text-right">{person.leadsOwned}</td>
                      <td className="p-3 text-right">{person.trials}</td>
                      <td className="p-3 text-right">
                        {person.won}{conversion !== null ? <span className="text-brand-muted"> ({conversion}%)</span> : null}
                      </td>
                      <td className={`p-3 text-right font-black ${TONE_CLASS[tone]}`}>
                        {person.reviewScore ?? '—'}
                        {person.reviews > 0 && <span className="font-bold text-brand-muted"> · {person.reviews}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {report.scope === 'team' && report.queues.length > 0 && (
            <section className="grid gap-2 md:grid-cols-3">
              {report.queues.map((q) => (
                <div key={q.queue} className="rounded-2xl border border-brand-border bg-brand-surface p-4">
                  <p className="text-sm font-black text-brand-text">{queueLabel(q.queue, queues)}</p>
                  <p className="mt-1 text-xs text-brand-muted">
                    {q.queued} chegaram · {q.replied} respondidas · 1ª resposta {formatDuration(q.avgWaitSeconds)} · {pct(q.withinSlaPct)} no prazo
                  </p>
                  <p className={`mt-2 text-xs font-black ${q.waitingNow > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {q.waitingNow > 0 ? `${q.waitingNow} esperando na fila agora` : 'Fila vazia agora'}
                  </p>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default DeskReport;
