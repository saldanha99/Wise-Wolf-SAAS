import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, ClipboardCopy, FileText, RefreshCw, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { takeTranscriptIntent } from '../lib/transcriptIntent';
import { setPlannerIntent } from '../lib/plannerIntent';
import { buildPlanningPack, type PlanningSummary } from '../lib/lessonPlanningPack';

// Transcrições das aulas (professor da aula, coordenação e direção).
// Cada aula tem o título "Teacher X · Aluno · dia dd/mm/aaaa às hh:mm".
// O texto fica aqui (90 dias); para a IA do professor sai só o pacote sem
// dado pessoal (lib/lessonPlanningPack).

interface TranscriptItem {
  session_id: string;
  title: string;
  class_date: string;
  start_at: string | null;
  teacher_name: string | null;
  student_id: string;
  student_name: string | null;
  has_transcript: boolean;
  has_notes: boolean;
  summary_status: string | null;
  expires_at: string | null;
}

interface TranscriptDetail extends Omit<TranscriptItem, 'has_transcript' | 'has_notes' | 'summary_status'> {
  student_level: string | null;
  transcript: string | null;
  notes: string | null;
  summary: { status: string; content: PlanningSummary & Record<string, unknown> } | null;
  material: { title?: string | null; part_number?: number | null; reference?: string | null } | null;
}

interface Props {
  onNavigate?: (tab: string) => void;
}

const dateBr = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
const fold = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []).filter(Boolean);

const SUMMARY_FIELDS: { key: keyof PlanningSummary; label: string }[] = [
  { key: 'lesson_objective', label: 'Objetivo' },
  { key: 'content_practiced', label: 'O que foi praticado' },
  { key: 'recurring_errors', label: 'Erros recorrentes' },
  { key: 'strengths_observed', label: 'Pontos fortes' },
  { key: 'recommended_next_step', label: 'Próximo passo' },
  { key: 'homework_assigned', label: 'Tarefa' },
];

export default function LessonTranscripts({ onNavigate }: Props) {
  const [items, setItems] = useState<TranscriptItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [student, setStudent] = useState('');
  const [detail, setDetail] = useState<TranscriptDetail | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [tab, setTab] = useState<'summary' | 'transcript' | 'notes'>('summary');
  const [copied, setCopied] = useState(false);

  const openDetail = async (sessionId: string) => {
    setOpening(sessionId);
    setCopied(false);
    const { data, error: err } = await supabase.rpc('get_lesson_transcript', { p_session_id: sessionId });
    setOpening(null);
    if (err || !data) {
      setError('Não foi possível abrir esta aula. Ela pode ter saído do prazo de 90 dias ou não ser sua.');
      return;
    }
    const d = data as TranscriptDetail;
    setDetail(d);
    setTab(d.summary ? 'summary' : 'transcript');
  };

  const load = async (intentStudent?: string, openLatest?: boolean) => {
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase.rpc('my_lesson_transcripts', { p_student_id: null, p_limit: 200 });
    setLoading(false);
    if (err) {
      setError('Não foi possível carregar as transcrições agora. Tente de novo em instantes.');
      return;
    }
    const rows = (Array.isArray(data) ? data : []) as TranscriptItem[];
    setItems(rows);
    if (intentStudent && openLatest) {
      const latest = rows.find(r => r.student_id === intentStudent);
      if (latest) void openDetail(latest.session_id);
    }
  };

  useEffect(() => {
    const intent = takeTranscriptIntent();
    if (intent) setStudent(intent.studentId);
    void load(intent?.studentId, intent?.openLatest);
  }, []);

  const students = useMemo(() => {
    const map = new Map<string, string>();
    items.forEach(i => map.set(i.student_id, i.student_name || 'Aluno'));
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [items]);

  const visible = useMemo(() => {
    const q = fold(search.trim());
    return items.filter(i => (!student || i.student_id === student) && (!q || fold(i.title).includes(q)));
  }, [items, search, student]);

  const pack = useMemo(() => {
    if (!detail) return '';
    return buildPlanningPack({
      studentName: detail.student_name,
      teacherName: detail.teacher_name,
      level: detail.student_level,
      classDateLabel: detail.title.split(' · ').slice(2).join(' · '),
      summary: detail.summary?.content || null,
      summaryApproved: detail.summary?.status === 'VERIFIED',
      material: detail.material,
      transcript: detail.transcript || detail.notes,
    });
  }, [detail]);

  const copyPack = async () => {
    try {
      await navigator.clipboard.writeText(pack);
      setCopied(true);
    } catch {
      setCopied(false);
      alert('Não foi possível copiar automaticamente. Selecione o texto do pacote e copie.');
    }
  };

  const prepareLesson = () => {
    if (!detail) return;
    const next = list(detail.summary?.content?.recommended_next_step)[0];
    setPlannerIntent({
      studentId: detail.student_id,
      studentName: detail.student_name || undefined,
      request: `Próxima aula com ${detail.student_name || 'o aluno'}. Continue de onde a aula de ${detail.title.split(' · ').slice(2).join(' · ')} parou${next ? `: ${next}` : ''}. Retome os erros recorrentes e traga um roteiro de 30 minutos.`,
      autoGenerate: true,
    });
    setDetail(null);
    onNavigate?.('lesson-planner-ai');
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-brand-border bg-brand-surface p-5 sm:p-6">
        <h2 className="text-2xl font-black text-brand-text">Transcrições das aulas</h2>
        <p className="mt-1 text-sm text-brand-muted">
          Cada aula registrada no Meet aparece aqui com o professor, o aluno, o dia e o horário. Use para planejar a próxima aula.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,260px)_auto]">
          <label className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-muted" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por aluno ou data (ex.: 25/11)" aria-label="Buscar transcrição"
              className="h-10 w-full rounded-xl border border-brand-border bg-brand-surface pl-9 pr-3 text-sm text-brand-text placeholder:text-brand-muted focus:outline-hidden focus:ring-2 focus:ring-brand-accent/30" />
          </label>
          <select value={student} onChange={e => setStudent(e.target.value)} aria-label="Aluno"
            className="h-10 min-w-0 rounded-xl border border-brand-border bg-brand-surface px-3 text-sm font-semibold text-brand-text">
            <option value="">Todos os alunos</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="button" onClick={() => void load()} className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-brand-border px-3 text-sm font-bold text-brand-text">
            <RefreshCw size={14} /> Atualizar
          </button>
        </div>
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-brand-surface-2 p-3 text-xs text-brand-muted">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand-accent" />
          A transcrição fica aqui por 90 dias depois da aula e só você, a coordenação e a direção veem. Para usar na sua IA, copie o pacote
          "Planejar com minha IA": ele vai sem o nome, o telefone e o e-mail do aluno. Não cole o texto original fora da plataforma.
        </p>
      </div>

      {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p>}

      {loading ? (
        <p className="py-10 text-center text-sm text-brand-muted">Carregando transcrições…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-brand-border py-12 text-center text-sm text-brand-muted">
          {items.length === 0
            ? 'Ainda não há transcrição das suas aulas. Ela aparece alguns minutos depois que a aula termina na sala oficial do Meet.'
            : 'Nenhuma aula com esse filtro.'}
        </div>
      ) : (
        <ul data-tour="lesson-transcripts-list" className="grid gap-3 md:grid-cols-2">
          {visible.map(item => (
            <li key={item.session_id}>
              <button type="button" onClick={() => void openDetail(item.session_id)} disabled={opening === item.session_id}
                className="flex w-full items-start gap-3 rounded-2xl border border-brand-border bg-brand-surface p-4 text-left transition-all hover:border-brand-accent/40 hover:shadow-sm disabled:opacity-60">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-accent/10 text-brand-accent"><FileText size={18} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold leading-snug text-brand-text">{item.title}</span>
                  <span className="mt-1.5 flex flex-wrap gap-1 text-[10px] font-bold">
                    {item.has_transcript && <span className="rounded-md bg-brand-surface-2 px-1.5 py-0.5 text-brand-muted">Transcrição</span>}
                    {item.has_notes && <span className="rounded-md bg-brand-surface-2 px-1.5 py-0.5 text-brand-muted">Anotações do Google</span>}
                    {item.summary_status === 'VERIFIED' && <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">Resumo aprovado</span>}
                    {item.summary_status === 'PROPOSED' && <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">Resumo para revisar</span>}
                    {item.expires_at && <span className="rounded-md px-1.5 py-0.5 text-brand-muted">até {dateBr(item.expires_at)}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail && (
        <div className="fixed inset-0 z-100 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4" onClick={() => setDetail(null)}>
          <div role="dialog" aria-modal="true" aria-label={detail.title}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-t-3xl border border-brand-border bg-brand-surface sm:rounded-3xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-brand-border p-5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-brand-muted">Transcrição da aula{detail.student_level ? ` · nível ${detail.student_level}` : ''}</p>
                <h3 className="text-lg font-black leading-snug text-brand-text">{detail.title}</h3>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="rounded-xl p-2 text-brand-muted hover:bg-brand-surface-2" aria-label="Fechar"><X size={18} /></button>
            </div>

            <div className="grid gap-2 border-b border-brand-border p-4 sm:grid-cols-2">
              <button type="button" data-tour="lesson-transcript-ai-pack" onClick={() => void copyPack()}
                className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-accent px-4 text-sm font-bold text-white dark:text-brand-bg">
                {copied ? <><CheckCircle size={16} /> Copiado: cole na sua IA</> : <><ClipboardCopy size={16} /> Planejar com minha IA</>}
              </button>
              <button type="button" onClick={prepareLesson}
                className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-brand-accent/40 bg-brand-accent/10 px-4 text-sm font-bold text-brand-accent">
                <Sparkles size={16} /> Preparar aula na plataforma
              </button>
            </div>

            <div role="tablist" className="flex gap-1 px-4 pt-3">
              {([['summary', 'Resumo'], ['transcript', 'Transcrição'], ['notes', 'Anotações do Google']] as const).map(([id, label]) => (
                <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === id ? 'bg-brand-accent text-white dark:text-brand-bg' : 'bg-brand-surface-2 text-brand-muted'}`}>
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {tab === 'summary' && (
                detail.summary ? (
                  <div className="space-y-3 text-sm">
                    {detail.summary.status !== 'VERIFIED' && (
                      <p className="rounded-xl bg-amber-500/10 p-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Rascunho da IA, ainda não revisado. Revise em "Revisar resumos" para ele entrar na memória do aluno.
                      </p>
                    )}
                    {detail.material?.title && (
                      <p><span className="font-bold text-brand-text">Material: </span><span className="text-brand-muted">{detail.material.title}{detail.material.part_number != null ? `, parte ${detail.material.part_number}` : ''}{detail.material.reference ? ` · parou em ${detail.material.reference}` : ''}</span></p>
                    )}
                    {SUMMARY_FIELDS.map(({ key, label }) => {
                      const values = list(detail.summary?.content?.[key]);
                      return values.length ? (
                        <div key={key}>
                          <p className="font-bold text-brand-text">{label}</p>
                          <ul className="ml-4 list-disc text-brand-muted">{values.map((v, i) => <li key={i}>{v}</li>)}</ul>
                        </div>
                      ) : null;
                    })}
                  </div>
                ) : <p className="text-sm text-brand-muted">Esta aula ainda não tem resumo. Veja a transcrição.</p>
              )}
              {tab !== 'summary' && (
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-brand-text">
                  {(tab === 'transcript' ? detail.transcript : detail.notes) || 'Sem este documento para esta aula.'}
                </pre>
              )}
            </div>
            {detail.expires_at && (
              <p className="border-t border-brand-border px-4 py-2.5 text-[11px] text-brand-muted">Disponível até {dateBr(detail.expires_at)} (90 dias depois da aula).</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
