// Executor visual de uma etapa de missão em dados (etapa 1 da revisão pedagógica, 02/12/2026).
// Toque é o padrão; a voz de ENTRADA fica desligada (LGPD, dado de criança) — só a voz de saída lê o inglês.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { basketKey, currentPicture, currentSays, fill as fillName, fillBi as fillBiName, normalizeTokens, numberWord, shuffled, submit, requestModel, tileToken, type SubmitResult } from '../../lib/realms/missions/engine';
import type { Activity, AnswerMode, Bi, MissionDef, MissionProgress, Speaker } from '../../lib/realms/missions/types';
import { npcName } from '../../lib/realms/missions/pilot';
import { COMPANION_IMAGE, PASS_IMAGE, PORTRAITS, REGION_IMAGE } from '../../lib/realms/portraits';

const SPEAKER: Record<Speaker, { name: string; image?: string }> = {
  WISE: { name: 'WISE', image: PORTRAITS.WISE }, lumi: { name: 'Lumi', image: COMPANION_IMAGE.lumi },
  pebble: { name: 'Pebble', image: COMPANION_IMAGE.pebble }, sprout: { name: 'Sprout', image: COMPANION_IMAGE.sprout },
};
/** Fala ouvida e avaliada (escolha ou cesta): o texto só aparece por "Prefiro ler" e a tradução depois do envio. */
const listenOf = (a: Activity) => (a.kind === 'choose' || a.kind === 'basket' ? a.listen : undefined);

/** Entrada por voz: desligada nesta etapa. Ligar exige decisão da escola/família e do jurídico. */
export const VOICE_INPUT_ENABLED = false;

type Feedback = { tone: 'good' | 'try' | 'info'; text: Bi } | null;

const BiText: React.FC<{ b: Bi; big?: boolean; hidePt?: boolean }> = ({ b, big, hidePt }) => (
  <span className="block">
    <span lang="en" className={`block font-black ${big ? 'text-xl sm:text-2xl' : 'text-base'}`}>{b.en}</span>
    {!hidePt && <span lang="pt-BR" className="block text-sm font-bold text-slate-500">{b.pt}</span>}
  </span>
);

const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'main' | 'soft' }> = ({ tone = 'soft', className = '', ...p }) => (
  <button type="button" {...p} className={`min-h-[44px] rounded-2xl px-4 py-2 text-sm font-black disabled:opacity-40 ${tone === 'main' ? 'border-b-4 border-teal-800 bg-teal-500 text-white' : 'bg-slate-100 text-slate-800'} ${className}`} />
);

export const MissionActivity: React.FC<{
  mission: MissionDef;
  progress: MissionProgress;
  /** Apelido que a criança já usa no jogo (pré-seleciona o cartão do P0). */
  nickname: string;
  speak: (text: string) => Promise<boolean> | void;
  onChange: (progress: MissionProgress, result?: SubmitResult) => void;
  onClose: () => void;
}> = ({ mission, progress, nickname, speak, onChange, onClose }) => {
  const step = mission.steps[progress.step];
  const age = progress.age;
  const fill = (text: string, n: string) => fillName(text, n, age);
  const fillBi = (b: Bi, n: string) => fillBiName(b, n, age);
  const name = progress.name || nickname;
  const act = step.activity;
  const says = currentSays(mission, progress);
  const npc = step.variants?.[progress.variant]?.npc ?? step.npc;
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [typing, setTyping] = useState(false);
  const [readInstead, setReadInstead] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);
  const [answered, setAnswered] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [modelVisible, setModelVisible] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const basketSize = Object.values(counts).reduce((total, count) => total + count, 0);
  const listen = listenOf(act);
  const picture = currentPicture(mission, progress);
  const liveRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);
  // Esc fecha (o progresso já está guardado).
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);

  // Etapa nova: limpa a tela, anuncia e lê a fala (sem realçar quem fala no desafio de escuta).
  useEffect(() => {
    setPicked([]); setTyped(''); setTyping(false); setReadInstead(false); setAnswered(null); setFeedback(null); setCounts({});
    setModelVisible(progress.helped);
    liveRef.current?.focus();
    const line = listen ? listen.line.en : says ? fill(says.en, name) : act.kind === 'build' && act.repeat ? fill(act.model.en, name) : null;
    if (line) void Promise.resolve(speak(line)).then(ok => { if (ok === false) setAudioFailed(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress.step, progress.variant, progress.round]);

  const bank = useMemo(() => (act.kind === 'build' ? shuffled(act.tiles, `${step.id}:${progress.variant}:${progress.round ?? 0}`) : []), [act, step.id, progress.variant, progress.round]);

  const send = (answer: string | string[], mode: AnswerMode) => {
    const r = submit(mission, progress, answer, mode);
    if (typeof answer === 'string') setAnswered(answer);
    if (r.verdict.kind === 'correct' && r.transfer) {
      // Acerto com o modelo à vista: é treino, não conclusão. Pede o mesmo sem modelo (transferência).
      const practice = { en: 'Good practice! Now try it on your own.', pt: 'Bom treino! Agora tente sem o modelo.' };
      setFeedback({ tone: 'info', text: practice });
      speak(practice.en);
    } else if (r.verdict.kind === 'correct') {
      setFeedback({ tone: 'good', text: fillBi(step.right, r.progress.name || name) });
      speak(fill(step.right.en, r.progress.name || name));
    } else if (r.verdict.kind === 'alsoValid') {
      setFeedback({ tone: 'try', text: r.verdict.feedback });
    } else {
      const fb = r.verdict.feedback ?? step.wrong ?? { en: 'Try again.', pt: 'Tente de novo.' };
      setFeedback({ tone: 'try', text: fb });
      speak(fb.en);
    }
    if (r.showModel) { setModelVisible(true); if (act.kind === 'build') speak(fill(act.model.en, name)); }
    setPicked([]); setTyped('');
    timerRef.current = window.setTimeout(() => onChange(r.progress, r), r.advanced || r.transfer ? 1300 : 0);
  };

  const showMe = () => {
    if (act.kind !== 'build') return;
    setModelVisible(true);
    speak(fill(act.model.en, name));
    onChange(requestModel(mission, progress));
  };

  const listenAgain = () => {
    const line = listen ? listen.line.en : act.kind === 'build' && (act.repeat || modelVisible) ? fill(act.model.en, name) : says ? fill(says.en, name) : fill(step.instruction.en, name);
    void Promise.resolve(speak(line)).then(ok => { if (ok === false) setAudioFailed(true); });
  };

  const speaker = step.speaker ? SPEAKER[step.speaker] : null;
  const whoLabel = speaker ? speaker.name : npc === 'rowan' && step.id === 'L1' ? 'WISE' : npcName(npc);
  const whoImage = speaker ? speaker.image : PORTRAITS[(whoLabel === 'WISE' ? 'WISE' : npc) as keyof typeof PORTRAITS];

  return (
    <div className="absolute inset-x-2 bottom-2 z-30 mx-auto max-h-[86dvh] max-w-3xl overflow-y-auto rounded-3xl border-4 border-white bg-white/97 p-4 shadow-2xl sm:bottom-6" role="dialog" aria-modal="true" aria-label={`${mission.title.en} — ${step.id}`}>
      {mission.region && <img src={REGION_IMAGE[mission.region]} alt="" aria-hidden="true" loading="lazy" decoding="async" className="-mx-4 -mt-4 mb-3 h-20 w-[calc(100%+2rem)] max-w-none rounded-t-[1.3rem] object-cover object-center sm:h-28" />}
      <div ref={liveRef} tabIndex={-1} aria-live="polite" className="outline-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-pink-600">{mission.id === 'M01' && progress.results.L2?.ok ? <img src={PASS_IMAGE.blank} alt="Explorer pass / Passe de explorador" className="h-8 w-auto" /> : '🎫'} {mission.title.en} · {mission.title.pt}</p>
          <span className="flex items-center gap-2">{mission.ageCard && age !== undefined && <span className="rounded-xl border-2 border-amber-400 bg-amber-50 px-2 py-0.5 text-xs font-black text-amber-800" title="Your age card / Seu cartão de idade">🪪 {age} · {numberWord(age)} years old</span>}<span className="rounded-full bg-violet-100 px-2 text-xs font-black text-violet-700">{progress.step + (mission.steps[0].activity.kind === 'name' ? 0 : 1)} / {mission.steps.length - (mission.steps[0].activity.kind === 'name' ? 1 : 0)}</span></span>
        </div>
        {says && !listen && (
          <div className="mt-2 flex items-start gap-3 rounded-2xl bg-amber-50 p-3">{whoImage && <img src={whoImage} alt="" className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain" />}<p className="min-w-0"><span className="text-xs font-black uppercase text-amber-700">{whoLabel}</span><BiText b={fillBi(says, name)} big /></p></div>
        )}
        {listen && (
          <p className="mt-2 flex items-start gap-3 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800">
            {speaker?.image && <img src={speaker.image} alt="" className="h-12 w-12 shrink-0 rounded-2xl bg-white object-contain" />}
            <span className="min-w-0">
              {says && <BiText b={fillBi(says, name)} />}
              {(readInstead || audioFailed) && <span className="mt-1 block text-lg font-black text-slate-900" lang="en">“{listen.line.en}”{answered && <span lang="pt-BR" className="block text-sm text-slate-500">{listen.line.pt}</span>}</span>}
            </span>
          </p>
        )}
        {picture?.image && (
          <figure className="mt-3 flex items-center gap-3 rounded-2xl bg-sky-50 p-2">
            <img src={picture.image} alt={picture.caption?.en ?? ''} className="h-24 w-24 shrink-0 rounded-xl bg-white object-contain" />
            {picture.caption && <figcaption className="rounded-xl border-2 border-sky-300 bg-white px-3 py-1 text-lg font-black" title="Name card / Cartão de nome">🪪 {picture.caption.en}</figcaption>}
          </figure>
        )}
        <div className="mt-3"><BiText b={fillBi(step.instruction, name)} big /></div>
      </div>

      {/* --- atividade ------------------------------------------------------------------ */}
      {act.kind === 'name' && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {act.names.map(n => (
            <button key={n} type="button" disabled={feedback?.tone === 'good'} onClick={() => { speak(`My name is ${n}.`); send(n, 'tiles'); }} className={`min-h-[64px] rounded-2xl border-b-4 px-3 py-3 text-xl font-black ${n === nickname ? 'border-violet-800 bg-violet-500 text-white' : 'border-slate-300 bg-slate-50 text-slate-900'}`}>🪪 {n}</button>
          ))}
        </div>
      )}

      {act.kind === 'choose' && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {act.options.map(o => (
            <button key={o.id} type="button" disabled={feedback?.tone === 'good'} onClick={() => send(o.id, act.listen ? (readInstead || audioFailed ? 'text' : 'audio') : 'tiles')} className="min-h-[96px] rounded-2xl border-b-4 border-slate-300 bg-slate-50 p-2 text-center">
              {o.image ? <img src={o.image} alt="" className="mx-auto h-20 w-20 object-contain" /> : <span className="block text-3xl" aria-hidden>{o.icon}</span>}
              <span className="block text-sm font-black" lang="en">{o.label.en}</span>
              <span className="block text-xs font-bold text-slate-500" lang="pt-BR">{o.label.pt}</span>
            </button>
          ))}
        </div>
      )}

      {act.kind === 'basket' && (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {act.items.map(o => {
              const n = counts[o.id] ?? 0;
              return (
                <div key={o.id} className="rounded-2xl border-b-4 border-slate-300 bg-slate-50 p-2 text-center">
                  {o.image ? <img src={o.image} alt="" className="mx-auto h-16 w-16 object-contain" /> : <span className="block text-3xl" aria-hidden>{o.icon}</span>}
                  <span className="block text-sm font-black" lang="en">{o.label.en}</span>
                  <span className="block text-xs font-bold text-slate-500" lang="pt-BR">{o.label.pt}</span>
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <button type="button" aria-label={`Less ${o.label.en} / Menos ${o.label.pt}`} disabled={n === 0 || feedback?.tone === 'good'} onClick={() => setCounts({ ...counts, [o.id]: n - 1 })} className="h-11 min-w-9 rounded-xl bg-white text-xl font-black shadow disabled:opacity-40 sm:w-11">−</button>
                    <span className="min-w-[2ch] text-2xl font-black" aria-live="polite"><span className="sr-only">{o.label.en} / {o.label.pt} · </span>{n}</span>
                    <button type="button" aria-label={`More ${o.label.en} / Mais ${o.label.pt}`} disabled={basketSize >= act.max || feedback?.tone === 'good'} onClick={() => setCounts({ ...counts, [o.id]: n + 1 })} className="h-11 min-w-9 rounded-xl bg-white text-xl font-black shadow disabled:opacity-40 sm:w-11">+</button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="rounded-2xl bg-amber-50 p-2 text-center text-xl" aria-label="Your basket / Sua cesta">🧺 {act.items.flatMap(o => Array.from({ length: counts[o.id] ?? 0 }, () => o.icon)).join(' ') || '…'}</p>
        </div>
      )}

      {act.kind === 'gap' && (
        <div className="mt-3">
          <p className="text-2xl font-black" lang="en">{fill(act.before, name)} <span className="inline-block min-w-[3ch] border-b-4 border-violet-400 text-center">{answered && feedback?.tone === 'good' ? answered : '___'}</span> {fill(act.after, name)}</p>
          <div className="mt-3 flex flex-wrap gap-2">{act.options.map(o => <button key={o} type="button" disabled={feedback?.tone === 'good'} onClick={() => send(o, 'tiles')} className="min-h-[52px] min-w-[72px] rounded-2xl border-b-4 border-violet-800 bg-violet-500 px-4 text-xl font-black text-white">{o}</button>)}</div>
        </div>
      )}

      {act.kind === 'build' && (
        <div className="mt-3 space-y-3">
          {(act.repeat || modelVisible) && (
            <p className="rounded-2xl bg-sky-50 p-3"><span className="text-xs font-black uppercase text-sky-700">{modelVisible && !act.repeat ? 'Model · Modelo' : 'Say · Diga'}</span><BiText b={fillBi(act.model, name)} big /></p>
          )}
          {!VOICE_INPUT_ENABLED && <p className="text-sm font-bold text-slate-600">Say it aloud if you can. <span className="text-slate-500">/ Diga em voz alta se puder.</span></p>}
          {!typing && (
            <>
              <div className="flex min-h-[56px] flex-wrap gap-2 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50 p-2" aria-label="Your sentence / Sua frase">
                {picked.map((idx, k) => <button key={k} type="button" onClick={() => setPicked(picked.filter((_, j) => j !== k))} className="min-h-[44px] min-w-[44px] rounded-xl bg-violet-600 px-3 text-lg font-black text-white">{bank[Number(idx)] === '{name}' ? name : bank[Number(idx)] === '{age}' ? numberWord(age) : bank[Number(idx)]}</button>)}
              </div>
              <div className="flex flex-wrap gap-2">
                {bank.map((t, i) => !picked.includes(`${i}`) && <button key={i} type="button" onClick={() => setPicked([...picked, `${i}`])} className="min-h-[44px] min-w-[44px] rounded-xl border-b-4 border-slate-300 bg-white px-3 text-lg font-black">{t === '{name}' ? `🪪 ${name}` : t === '{age}' ? `🪪 ${numberWord(age)}` : t}</button>)}
              </div>
            </>
          )}
          {typing && (
            <input autoFocus value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && typed.trim()) send(normalizeTokens(typed, name), 'typed'); }} className="w-full rounded-2xl border-2 border-violet-300 px-4 py-3 text-xl font-bold" placeholder="Type here / Digite aqui" aria-label="Type your answer / Digite sua resposta" />
          )}
        </div>
      )}

      {feedback && (
        <p role="status" className={`mt-3 rounded-2xl p-3 ${feedback.tone === 'good' ? 'bg-emerald-50 text-emerald-800' : feedback.tone === 'try' ? 'bg-rose-50 text-rose-800' : 'bg-sky-50 text-sky-800'}`}><BiText b={feedback.text} /></p>
      )}

      {/* --- controles -------------------------------------------------------------------- */}
      <div className="mt-3 flex flex-wrap gap-2">
        {act.kind !== 'name' && <Btn onClick={listenAgain}>🔊 Listen again / Ouvir de novo</Btn>}
        {(act.kind === 'choose' || act.kind === 'basket') && act.readInstead && !readInstead && !audioFailed && <Btn onClick={() => setReadInstead(true)}>📖 Read instead / Prefiro ler</Btn>}
        {act.kind === 'basket' && <Btn tone="main" disabled={feedback?.tone === 'good' || basketSize === 0} onClick={() => send(basketKey(counts), readInstead || audioFailed ? 'text' : 'audio')}>✅ Check / Conferir</Btn>}
        {act.kind === 'build' && (
          <>
            {typing ? <Btn onClick={() => setTyping(false)}>🧩 Use the words / Use as palavras</Btn> : act.typing && <Btn onClick={() => setTyping(true)}>⌨️ Type / Digitar</Btn>}
            <Btn tone="main" disabled={typing ? !typed.trim() : picked.length === 0} onClick={() => send(typing ? normalizeTokens(typed, name) : picked.map(i => tileToken(bank[Number(i)], age)), typing ? 'typed' : 'tiles')}>✅ Check / Conferir</Btn>
            {!typing && picked.length > 0 && <Btn onClick={() => setPicked([])}>↩️ Try again / Tentar de novo</Btn>}
            {step.output && !act.repeat && !modelVisible && <Btn onClick={showMe}>👀 Show me / Mostre para mim</Btn>}
          </>
        )}
        <Btn onClick={onClose} className="ml-auto">✖ Close / Fechar</Btn>
      </div>
    </div>
  );
};
