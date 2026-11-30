import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, Check, Eye, EyeOff, FileText, Languages, Link2, MessageSquare, PenLine, Printer, RefreshCw, Send, Sparkles, SpellCheck, Timer, UserRound, Users } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { HUB_TOOLS, type HubTool } from '../../../supabase/functions/_shared/hub-tools';
import { HubMaterialView, type HubMaterialAudience, type HubMaterialKind, type HubMaterialRecord } from '../HubMaterialGenerator';
import { hubAiErrorMessage, invokeHubAi } from '../hubAi';
import type { HubBootstrap } from '../types';

// Caminho único do Educador IA (seção 9 do plano-professor-completo): para quem → o que → tema → pronto.
// As 17 ferramentas ficam por trás de 7 intenções; o servidor continua aplicando o preset pelo toolId.

export interface HubLessonIntent { id: string; label: string; hint: string; icon: React.ReactNode; tools: string[]; adapt?: boolean }

export const HUB_LESSON_INTENTS: HubLessonIntent[] = [
  { id: 'talk', label: 'Conversar', hint: 'Roleplay, debate ou situação', icon: <MessageSquare size={20} />, tools: ['speaking-roleplay', 'speaking-discussion', 'speaking-situation-cards'] },
  { id: 'grammar', label: 'Gramática', hint: 'Regra em português e prática', icon: <SpellCheck size={20} />, tools: ['grammar-drill', 'grammar-quiz', 'grammar-transformation'] },
  { id: 'vocab', label: 'Vocabulário novo', hint: 'Cartões, ligar e lacunas', icon: <Languages size={20} />, tools: ['vocab-cards', 'vocab-matching', 'vocab-gap-fill', 'vocab-false-friends'] },
  { id: 'reading', label: 'Leitura', hint: 'Texto no nível, com perguntas', icon: <BookOpen size={20} />, tools: ['reading-target-vocab', 'reading-main-idea', 'reading-true-false'] },
  { id: 'writing', label: 'Escrita', hint: 'Proposta com rubrica', icon: <PenLine size={20} />, tools: ['writing-prompt', 'writing-email', 'writing-error-correction'] },
  { id: 'quiz', label: 'Teste rápido', hint: 'Múltipla escolha ou V/F', icon: <Timer size={20} />, tools: ['grammar-quiz', 'reading-true-false'] },
  { id: 'mine', label: 'Usar meu texto', hint: 'Cole um texto em inglês', icon: <FileText size={20} />, tools: ['reading-your-text'], adapt: true },
];

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
interface Learner { id: string; name: string; level: string | null; objective: string | null }
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function intentTool(intent: HubLessonIntent, variant: number): HubTool | undefined {
  const id = intent.tools[((variant % intent.tools.length) + intent.tools.length) % intent.tools.length];
  return HUB_TOOLS.find((t) => t.id === id);
}

export function topicSuggestions(objective: string | null, intent: HubLessonIntent | null): string[] {
  const o = (objective || '').toLowerCase();
  const base = /viag|travel|interc/.test(o) ? ['Checking in at a hotel', 'Asking for directions', 'At the airport']
    : /trabalh|work|business|reuni/.test(o) ? ['Small talk at work', 'Running a short meeting', 'Writing a polite email']
    : /prova|exam|toefl|ielts|profic/.test(o) ? ['Describing a graph', 'Agreeing and disagreeing', 'Talking about past experiences']
    : /escol|kids|crian|reforço/.test(o) ? ['My family', 'Animals and colors', 'My school day']
    : ['My daily routine', 'Food and restaurants', 'Weekend plans'];
  return intent?.id === 'grammar' ? ['Present perfect vs. past simple', 'Comparatives', 'Future: will vs. going to'] : base;
}

const HubNextLesson: React.FC<{ bootstrap: HubBootstrap; onRefresh: () => Promise<void>; onUpgrade: () => void; onOpenMaterials: () => void; onAdaptLink: () => void }> = ({ bootstrap, onRefresh, onUpgrade, onOpenMaterials, onAdaptLink }) => {
  const entitlement = bootstrap.entitlements['educator_ai.generate'];
  const remaining = !entitlement ? 0 : entitlement.limit == null ? null : Math.max(entitlement.limit - (entitlement.used || 0), 0);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [learner, setLearner] = useState<Learner | null>(null);
  const [byLevel, setByLevel] = useState(false);
  const [level, setLevel] = useState('A2');
  const [audience, setAudience] = useState<HubMaterialAudience>('adults');
  const [intent, setIntent] = useState<HubLessonIntent | null>(null);
  const [variant, setVariant] = useState(0);
  const [topic, setTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<HubMaterialRecord | null>(null);
  const [teacher, setTeacher] = useState(true);
  const [sent, setSent] = useState('');

  useEffect(() => {
    void supabase.rpc('hub_list_learner_seats', { p_account_id: bootstrap.account.id }).then(({ data }) => {
      setLearners((Array.isArray(data) ? data : []).flatMap((r) => isRecord(r) && typeof r.id === 'string' ? [{ id: r.id, name: String(r.display_name || 'Aluno'), level: r.level_tag ? String(r.level_tag) : null, objective: r.objective ? String(r.objective) : null }] : []));
    });
  }, [bootstrap.account.id]);

  const step = result ? 4 : !learner && !byLevel ? 1 : !intent ? 2 : 3;
  const effectiveLevel = learner?.level && LEVELS.includes(learner.level) ? learner.level : level;
  const tool = intent ? intentTool(intent, variant) : undefined;
  const suggestions = useMemo(() => topicSuggestions(learner?.objective ?? null, intent), [intent, learner?.objective]);

  const generate = async (opts: { variant?: number; level?: string } = {}) => {
    if (!intent) return;
    const t = intentTool(intent, opts.variant ?? variant);
    const lv = opts.level ?? effectiveLevel;
    if (!t) return;
    if (topic.trim().length < 3) { setError(hubAiErrorMessage(new Error('MATERIAL_TOPIC_REQUIRED'))); return; }
    if (intent.adapt && sourceText.trim().split(/\s+/).length < 30) { setError(hubAiErrorMessage(new Error('MATERIAL_SOURCE_TEXT_REQUIRED'))); return; }
    setBusy(true); setError(''); setSent('');
    try {
      const payload = await invokeHubAi({
        action: 'material', accountId: bootstrap.account.id, toolId: t.id, kind: t.kind,
        niche: audience === 'kids' ? 'KIDS' : 'GENERAL', level: lv, audience, topic: topic.trim(),
        goal: learner?.objective || '', count: t.defaultCount, bilingual: true, extra: '',
        ...(intent.adapt ? { sourceText } : {}),
      });
      if (typeof payload.material_id !== 'string' || !isRecord(payload.material)) throw new Error('EMPTY');
      setResult({ id: payload.material_id, kind: t.kind as HubMaterialKind, niche: audience === 'kids' ? 'KIDS' : 'GENERAL', level_tag: lv, topic: String(payload.topic || topic.trim()), goal: learner?.objective || '', audience, title: String(payload.title || topic.trim()), created_at: String(payload.created_at || new Date().toISOString()), dropped_items: Number(payload.dropped || 0), material: payload.material });
      if (opts.variant !== undefined) setVariant(opts.variant);
      if (opts.level) setLevel(opts.level);
      setTeacher(true);
      await onRefresh();
    } catch (caught) {
      setError(hubAiErrorMessage(caught, 'Não foi possível gerar agora. Tente de novo; nada foi cobrado se deu erro.'));
    } finally { setBusy(false); }
  };

  const sendToLearner = async () => {
    if (!learner || !result) return;
    const { data, error: rpcError } = await supabase.rpc('hub_assign_material', { p_account_id: bootstrap.account.id, p_learner_id: learner.id, p_material_id: result.id, p_note: '' });
    if (rpcError || (isRecord(data) && data.ok === false)) { setError('Não foi possível enviar ao aluno. Tente em "Alunos".'); return; }
    setSent(`Enviado para ${learner.name}. Aparece na mesa do aluno.`);
  };

  if (!entitlement || entitlement.limit === 0) {
    return <section className="hs-card" style={{ textAlign: 'center' }}><h1 style={{ fontSize: 24, fontWeight: 700 }}>Criar aulas com IA não está no seu plano</h1><button type="button" className="hs-btn hs-btn--primary" style={{ marginTop: 16 }} onClick={onUpgrade}>Ver planos</button></section>;
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <style>{'@media print { body * { visibility: hidden; } #hub-material-print, #hub-material-print * { visibility: visible; } #hub-material-print { position: absolute; left: 0; top: 0; width: 100%; } }'}</style>
      <header className="print:hidden">
        <span className="hs-kicker">Educador IA</span>
        <h1 style={{ fontSize: 'clamp(28px, 3vw, 40px)', fontWeight: 700, marginTop: 4 }}>O que você precisa para a próxima aula?</h1>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }} aria-label={`Passo ${step} de 4`}>
          {['Para quem', 'O que', 'Tema', 'Pronto'].map((l, i) => <span key={l} className="hs-chip" style={i + 1 === step ? { background: 'var(--hs-grad)', color: 'var(--hs-on-accent)', borderColor: 'transparent' } : i + 1 < step ? {} : { opacity: .55 }}>{i + 1 < step ? <Check size={12} /> : i + 1}. {l}</span>)}
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--hs-muted)', fontWeight: 700 }}>{remaining === null ? 'Gerações ilimitadas' : `${remaining} de ${entitlement.limit} gerações`}</span>
        </div>
      </header>

      {step === 1 && (
        <section className="hs-card" aria-label="Para quem é a aula?">
          <h2 style={{ fontSize: 19, fontWeight: 700 }}>Para quem é a aula?</h2>
          <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', marginTop: 14 }}>
            {learners.map((l) => <button key={l.id} type="button" className="hs-tool" onClick={() => setLearner(l)}><span className="hs-tool__icon" style={{ borderRadius: '50%' }}><UserRound size={18} /></span><b>{l.name}</b><small style={{ color: 'var(--hs-muted)' }}>{[l.level, l.objective].filter(Boolean).join(' · ') || 'sem nível'}</small></button>)}
            <button type="button" className="hs-tool" onClick={() => setByLevel(true)}><span className="hs-tool__icon"><Users size={18} /></span><b>Uma turma ou um nível</b><small style={{ color: 'var(--hs-muted)' }}>Escolho o nível e a idade</small></button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="hs-card" aria-label="O que você quer trabalhar?">
          <button type="button" className="hs-btn hs-btn--sm" onClick={() => { setLearner(null); setByLevel(false); }}><ArrowLeft size={14} />{learner ? learner.name : 'Turma'}</button>
          {byLevel && !learner && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <label style={{ fontSize: 12, fontWeight: 800, color: 'var(--hs-muted)' }}>Nível<select value={level} onChange={(e) => setLevel(e.target.value)} className="hs-btn" style={{ display: 'block', marginTop: 4 }}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
              <label style={{ fontSize: 12, fontWeight: 800, color: 'var(--hs-muted)' }}>Idade<select value={audience} onChange={(e) => setAudience(e.target.value as HubMaterialAudience)} className="hs-btn" style={{ display: 'block', marginTop: 4 }}><option value="kids">Crianças</option><option value="teens">Adolescentes</option><option value="adults">Adultos</option></select></label>
            </div>
          )}
          <h2 style={{ fontSize: 19, fontWeight: 700, marginTop: 16 }}>O que você quer trabalhar?</h2>
          <div className="hs-quick" style={{ marginTop: 12 }}>
            {HUB_LESSON_INTENTS.map((i) => <button key={i.id} type="button" className="hs-tool" onClick={() => { setIntent(i); setVariant(0); }}><span className="hs-tool__icon">{i.icon}</span><b>{i.label}</b><small style={{ color: 'var(--hs-muted)' }}>{i.hint}</small></button>)}
            <button type="button" className="hs-tool" onClick={onAdaptLink}><span className="hs-tool__icon"><Link2 size={20} /></span><b>Usar um link ou print</b><small style={{ color: 'var(--hs-muted)' }}>Adaptar material autêntico</small></button>
          </div>
        </section>
      )}

      {step === 3 && intent && (
        <section className="hs-card" aria-label="Tema da aula">
          <button type="button" className="hs-btn hs-btn--sm" onClick={() => setIntent(null)}><ArrowLeft size={14} />{intent.label}</button>
          <h2 style={{ fontSize: 19, fontWeight: 700, marginTop: 16 }}>Qual o tema?</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{suggestions.map((s) => <button key={s} type="button" className="hs-chip" onClick={() => setTopic(s)} aria-pressed={topic === s}>{s}</button>)}</div>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder="Ou escreva o tema (em inglês ou português)" aria-label="Tema" style={{ marginTop: 12, width: '100%', minHeight: 48, borderRadius: 14, border: '1px solid var(--hs-line)', background: 'var(--hs-surface-2)', color: 'var(--hs-text)', padding: '0 14px' }} />
          {intent.adapt && <textarea value={sourceText} onChange={(e) => setSourceText(e.target.value)} maxLength={6000} rows={6} placeholder="Cole aqui o texto em inglês (até 6.000 caracteres)." aria-label="Seu texto" style={{ marginTop: 12, width: '100%', borderRadius: 14, border: '1px solid var(--hs-line)', background: 'var(--hs-surface-2)', color: 'var(--hs-text)', padding: 14 }} />}
          <p style={{ marginTop: 10, fontSize: 13, color: 'var(--hs-muted)' }}>Formato: <b style={{ color: 'var(--hs-text)' }}>{tool?.name}</b> · nível {effectiveLevel}{learner ? ` · para ${learner.name}` : ''}</p>
          {error && <p role="alert" style={{ marginTop: 10, color: 'oklch(0.75 0.15 25)', fontWeight: 700 }}>{error}</p>}
          <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="hs-btn hs-btn--primary" disabled={busy || remaining === 0} onClick={() => void generate()}>{busy ? <RefreshCw size={16} className="animate-spin" /> : <Sparkles size={16} />}{busy ? 'Preparando (até 1 min)…' : 'Preparar aula'}</button>
            {remaining === 0 && <button type="button" className="hs-btn hs-btn--sm" onClick={onUpgrade}>Limite atingido — ver planos</button>}
            <span style={{ fontSize: 12, color: 'var(--hs-muted)' }}>Consome 1 geração do plano.</span>
          </div>
        </section>
      )}

      {result && intent && (
        <section style={{ display: 'grid', gap: 12 }}>
          <div className="hs-card print:hidden" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <b style={{ marginRight: 'auto' }}>Aula pronta: {result.title}</b>
            {learner && <button type="button" className="hs-btn hs-btn--primary hs-btn--sm" onClick={() => void sendToLearner()}><Send size={14} />Enviar para {learner.name}</button>}
            <button type="button" className="hs-btn hs-btn--sm" onClick={onOpenMaterials}><Link2 size={14} />Link/QR, Word e logo</button>
            <button type="button" className="hs-btn hs-btn--sm" onClick={() => window.print()}><Printer size={14} />PDF</button>
            <button type="button" className="hs-btn hs-btn--sm" onClick={() => setTeacher((v) => !v)}>{teacher ? <EyeOff size={14} /> : <Eye size={14} />}{teacher ? 'Versão do aluno' : 'Com gabarito'}</button>
            {intent.tools.length > 1 && <button type="button" className="hs-btn hs-btn--sm" disabled={busy} onClick={() => void generate({ variant: variant + 1 })}><RefreshCw size={14} />Outro formato</button>}
            <label className="hs-btn hs-btn--sm" style={{ gap: 6 }}>Mudar o nível<select value={result.level_tag} disabled={busy} onChange={(e) => void generate({ level: e.target.value })} style={{ background: 'transparent', color: 'inherit', border: 0, fontWeight: 800 }}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
            <button type="button" className="hs-btn hs-btn--sm" onClick={() => { setResult(null); setIntent(null); setTopic(''); setSourceText(''); }}>Nova aula</button>
          </div>
          {(sent || error || busy) && <p role="status" className="hs-card" style={{ padding: 12, fontWeight: 700 }}>{busy ? 'Preparando a nova versão… (consome 1 geração)' : sent || error}</p>}
          <HubMaterialView record={result} teacher={teacher} />
        </section>
      )}
    </div>
  );
};

export default HubNextLesson;
