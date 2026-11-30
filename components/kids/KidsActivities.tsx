// Mecânicas do iZolve Kids. Cada uma recebe uma etapa da aula e devolve, por
// desafio, se o aluno acertou e com que apoio (sozinho, dica, professor, várias
// tentativas). Errar nunca pune: o WISE encoraja e, depois de 3 tentativas,
// mostra a resposta e segue.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { allChallenges, isAcceptedAnswer, seededShuffle, type KidsChallenge } from '../../lib/kids/content';
import type { LessonStep } from '../../lib/kids/lesson';
import type { SoundKind } from '../../lib/kids/sound';
import { HeroAvatar, IzolveCrystal, WiseMascot, type WiseMood } from './KidsArt';
import type { AvatarId } from '../../lib/kids/profile';
import { adaptiveOptions, explainWrong, memoryPreviewSeconds, wiseAnswerFor, wiseQuestions, type KidsStage, type TopicId } from '../../lib/kids/topics';

export interface AttemptResult { correct: boolean; attempts: number; usedHint: boolean; teacherHelped: boolean }

export interface ActivityProps {
  step: LessonStep;
  name: string;
  pt: boolean;
  allowTyping: boolean;
  avatar: AvatarId;
  color: string;
  onResult: (c: KidsChallenge, r: AttemptResult, mechanic: string) => void;
  onDone: (crystals: number) => void;
  say: (text: string, channel?: 'voice' | 'listening') => void;
  sfx: (k: SoundKind) => void;
  setMood: (m: WiseMood) => void;
  /** 0–2: sobe quando o aluno acerta de primeira várias vezes seguidas. */
  difficulty?: number;
  /** Aluno joga sem a professora: o WISE faz a parte dela (Roda das Perguntas). */
  solo?: boolean;
  stage?: KidsStage;
  topic?: TopicId | null;
}

const PRAISE = ['Excellent!', 'Great job!', 'You did it!', 'Super!', 'Wow, well done!', 'Amazing!'];
const NAMED_PRAISE = ['Great job, {name}!', 'You did it, {name}!', 'Excellent, {name}!'];

function useAttempt() {
  const [attempts, setAttempts] = useState(1);
  const [usedHint, setUsedHint] = useState(false);
  const [teacherHelped, setTeacherHelped] = useState(false);
  const reset = () => { setAttempts(1); setUsedHint(false); setTeacherHelped(false); };
  return { attempts, usedHint, teacherHelped, setUsedHint, setTeacherHelped, wrong: () => setAttempts(a => a + 1), reset };
}

/** Fluxo comum de acerto/erro, usado por quase todas as mecânicas. */
function useJudge(p: ActivityProps, count: number) {
  const att = useAttempt();
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'retry' | 'reveal'; text: string; pt?: string } | null>(null);
  const [shake, setShake] = useState(0);
  const correctCount = useRef(0);
  const crystals = useRef(0);

  const advance = (delay: number) => window.setTimeout(() => {
    setFeedback(null);
    att.reset();
    if (index + 1 >= count) p.onDone(crystals.current);
    else setIndex(i => i + 1);
  }, delay);

  const judge = (challenge: KidsChallenge, ok: boolean, picked?: string) => {
    if (feedback?.kind === 'ok' || feedback?.kind === 'reveal') return;
    if (ok) {
      correctCount.current += 1;
      crystals.current += att.attempts === 1 && !att.usedHint ? 2 : 1;
      const named = correctCount.current % 3 === 0;
      const text = named ? NAMED_PRAISE[correctCount.current % NAMED_PRAISE.length].replace('{name}', p.name) : PRAISE[(correctCount.current + index) % PRAISE.length];
      p.sfx('correct'); window.setTimeout(() => p.sfx('crystal'), 180);
      p.setMood('celebrating');
      p.say(text);
      setFeedback({ kind: 'ok', text });
      p.onResult(challenge, { correct: true, attempts: att.attempts, usedHint: att.usedHint, teacherHelped: att.teacherHelped }, p.step.mechanic);
      advance(1500);
      return;
    }
    if (att.attempts >= 3) {
      p.sfx('gentle');
      p.setMood('explaining');
      const text = `The answer is "${challenge.answer}". ${challenge.explanation}`;
      p.say(text);
      setFeedback({ kind: 'reveal', text });
      p.onResult(challenge, { correct: false, attempts: att.attempts, usedHint: att.usedHint, teacherHelped: att.teacherHelped }, p.step.mechanic);
      advance(3200);
      return;
    }
    att.wrong();
    p.sfx('gentle');
    p.setMood('explaining');
    setShake(s => s + 1);
    // Feedback que explica o erro: por que ESSA palavra não serve (não só "tente de novo").
    const why = picked ? explainWrong(challenge, picked) : null;
    const text = why ? `${why.en} Try again!` : att.attempts === 1 ? 'Almost! Try again!' : 'You can do it! Need a clue?';
    p.say(why ? why.en : text);
    setFeedback({ kind: 'retry', text, pt: why?.pt });
  };
  return { index, feedback, shake, judge, att };
}

const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'gold' | 'teal' | 'ghost' | 'violet' }> = ({ tone = 'gold', className = '', ...rest }) => {
  const tones = {
    gold: 'bg-amber-300 text-slate-900 border-amber-500 hover:bg-amber-200',
    teal: 'bg-teal-300 text-slate-900 border-teal-600 hover:bg-teal-200',
    violet: 'bg-violet-300 text-slate-900 border-violet-600 hover:bg-violet-200',
    ghost: 'bg-white/15 text-white border-white/30 hover:bg-white/25',
  } as const;
  return <button type="button" {...rest} className={`min-h-[52px] rounded-2xl border-b-4 px-5 py-2 text-lg font-extrabold shadow-lg transition active:translate-y-0.5 active:border-b-2 disabled:opacity-50 ${tones[tone]} ${className}`} />;
};

const Panel: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-3xl border border-white/20 bg-slate-900/55 p-4 shadow-2xl backdrop-blur-md sm:p-6 ${className}`}>{children}</div>
);

const ClueBar: React.FC<{ challenge: KidsChallenge; pt: boolean; att: ReturnType<typeof useAttempt>; p: ActivityProps; feedback: ReturnType<typeof useJudge>['feedback'] }> = ({ challenge, pt, att, p, feedback }) => (
  <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
    <button type="button" onClick={() => { att.setUsedHint(true); p.say(challenge.hint); p.setMood('explaining'); p.sfx('click'); }} className="rounded-full bg-white/15 px-4 py-2 font-bold text-white hover:bg-white/25">💡 Need a clue?</button>
    {challenge.audioText && <button type="button" onClick={() => p.say(challenge.audioText!, 'listening')} className="rounded-full bg-white/15 px-4 py-2 font-bold text-white hover:bg-white/25">🔊 Listen</button>}
    <button type="button" onClick={() => { att.setTeacherHelped(true); p.sfx('click'); }} className={`rounded-full px-4 py-2 font-bold ${att.teacherHelped ? 'bg-sky-300 text-slate-900' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}>🧑‍🏫 Teacher helped</button>
    {att.usedHint && <span className="rounded-xl bg-amber-200/90 px-3 py-1.5 font-semibold text-slate-900">{challenge.hint}</span>}
    {pt && att.usedHint && <span className="rounded-xl bg-white/80 px-3 py-1.5 text-slate-800">🇧🇷 {challenge.explanationPt}</span>}
    {feedback && <span role="status" className={`kids-pop rounded-xl px-3 py-1.5 font-extrabold ${feedback.kind === 'ok' ? 'bg-emerald-300 text-emerald-950' : feedback.kind === 'reveal' ? 'bg-sky-200 text-sky-950' : 'bg-rose-200 text-rose-950'}`}>{feedback.kind === 'retry' ? '❌ ' : feedback.kind === 'ok' ? '✅ ' : ''}{feedback.text}</span>}
    {feedback?.kind === 'retry' && pt && feedback.pt && <span className="rounded-xl bg-white/85 px-3 py-1.5 font-semibold text-slate-800">🇧🇷 {feedback.pt}</span>}
  </div>
);

/** Frase com a lacuna destacada. Aceita soltar uma opção arrastada na lacuna. */
const Sentence: React.FC<{ prompt: string; filled?: string | null; onDropWord?: (w: string) => void; strike?: string; large?: boolean }> = ({ prompt, filled, onDropWord, strike, large }) => {
  const [before, after] = prompt.split('___');
  return (
    <p className={`${large ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-3xl'} font-extrabold leading-relaxed text-white drop-shadow`}>
      {before}
      {strike && <span className="mx-1 rounded-lg bg-rose-500/30 px-2 text-rose-200 line-through decoration-4">{strike}</span>}
      <span
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const w = e.dataTransfer.getData('text/plain'); if (w) onDropWord?.(w); }}
        className={`mx-1 inline-block min-w-[3.5rem] rounded-xl border-4 border-dashed px-3 text-center ${filled ? 'border-emerald-300 bg-emerald-400/30' : 'border-amber-300 bg-amber-300/15'}`}
      >{filled ?? '?'}</span>
      {after}
    </p>
  );
};

const Options: React.FC<{ options: string[]; onPick: (o: string) => void; tone?: 'gold' | 'teal' | 'violet'; render?: (o: string) => React.ReactNode; disabled?: boolean }> = ({ options, onPick, tone = 'gold', render, disabled }) => (
  <div className="mt-5 flex flex-wrap justify-center gap-3">
    {options.map(o => (
      <Btn key={o} tone={tone} disabled={disabled} draggable onDragStart={e => e.dataTransfer.setData('text/plain', o)} onClick={() => onPick(o)} className="min-w-[96px]">
        {render ? render(o) : o}
      </Btn>
    ))}
  </div>
);

// --- lacunas com sete roupagens ----------------------------------------------

export const GapActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const { index, feedback, shake, judge, att } = useJudge(p, items.length);
  const [typed, setTyped] = useState('');
  const [showBank, setShowBank] = useState(!p.allowTyping);
  const c = items[index];
  const solved = feedback?.kind === 'ok' || feedback?.kind === 'reveal';
  useEffect(() => {
    setTyped('');
    if (p.step.mechanic === 'dialogue' && c?.wiseLine) p.say(c.wiseLine);
    else if (c?.full && p.step.mechanic !== 'spell') p.setMood('curious');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  if (!c) return null;
  const pickWord = (w: string) => { if (!solved) { p.sfx('click'); judge(c, w === c.answer, w); } };
  const filled = solved ? c.answer : null;
  const mech = p.step.mechanic;

  const skin = (() => {
    switch (mech) {
      case 'bridge':
        return (
          <div className="mb-5 flex items-end gap-1" aria-label="crystal bridge">
            <span className="kids-run"><HeroAvatar avatar={p.avatar} color={p.color} size={44} /></span>
            {items.map((_, i) => <div key={i} className={`h-4 flex-1 rounded-md transition-all duration-500 ${i < index || (i === index && solved) ? 'bg-gradient-to-r from-teal-300 to-violet-300 shadow-[0_0_16px_#5eead4]' : 'border-2 border-dashed border-white/40'}`} />)}
            <span className="text-3xl">🏰</span>
          </div>
        );
      case 'potion':
        return (
          <div className="mb-4 flex justify-center">
            <div className={`flex h-24 w-28 items-end justify-center rounded-b-[3rem] rounded-t-xl border-4 border-slate-700 bg-slate-800 ${solved ? 'kids-glow' : ''}`}>
              <div className={`mb-2 h-12 w-20 rounded-b-[2rem] transition-colors duration-700 ${solved ? 'bg-gradient-to-t from-fuchsia-400 to-teal-300' : 'bg-emerald-900/70'}`} />
            </div>
          </div>
        );
      case 'repair':
        return <p className="mb-3 text-center text-sm font-bold uppercase tracking-widest text-amber-200">🔧 This sentence is broken! Fix it.</p>;
      case 'spell':
        return <div className={`mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full border-4 border-violet-300 ${solved ? 'kids-glow bg-violet-400/40' : 'bg-violet-900/40'}`}><span className="text-3xl">✨</span></div>;
      default:
        return null;
    }
  })();

  return (
    <Panel>
      {skin}
      {mech === 'dialogue' && c.wiseLine ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2"><WiseMascot mood="curious" size={48} /><div className="rounded-2xl rounded-tl-none bg-white px-4 py-3 text-xl font-bold text-slate-900">WISE: {c.wiseLine}</div></div>
          <div className="flex justify-end"><div className="rounded-2xl rounded-tr-none bg-teal-500/30 px-4 py-3"><span className="mr-2 text-sm font-bold text-teal-100">{p.name}:</span><Sentence prompt={c.prompt} filled={filled} onDropWord={pickWord} /></div></div>
        </div>
      ) : mech === 'train' ? (
        <div className="flex flex-wrap items-end justify-center gap-1.5">
          <span className="text-4xl">🚂</span>
          {c.prompt.split(' ').map((tok, i) => tok.includes('___') ? (
            <span key={i} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); pickWord(e.dataTransfer.getData('text/plain')); }} className={`rounded-xl border-4 border-dashed px-3 py-2 text-xl font-extrabold ${filled ? 'border-emerald-300 bg-emerald-400/40 text-white' : 'border-amber-300 bg-amber-300/10 text-amber-100'}`}>{tok.replace('___', filled ?? '?')}</span>
          ) : <span key={i} className="rounded-xl bg-rose-500 px-3 py-2 text-xl font-extrabold text-white shadow-md">{tok}</span>)}
        </div>
      ) : (
        <div key={shake} className={`text-center ${shake ? 'kids-wobble' : ''}`}><Sentence prompt={c.prompt} filled={filled} onDropWord={pickWord} strike={mech === 'repair' && !solved ? c.wrong : undefined} large /></div>
      )}

      {mech === 'spell' && p.allowTyping && !showBank ? (
        <form className="mt-5 flex flex-wrap justify-center gap-2" onSubmit={e => { e.preventDefault(); if (typed.trim() && !solved) judge(c, isAcceptedAnswer(c, typed), typed.trim()); setTyped(''); }}>
          <input aria-label="Type the missing word" value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="min-h-[52px] w-56 rounded-2xl border-4 border-violet-300 bg-white px-4 text-2xl font-bold text-slate-900 outline-none" placeholder="Type…" />
          <Btn tone="violet" type="submit">Cast ✨</Btn>
          <button type="button" onClick={() => setShowBank(true)} className="text-sm font-bold text-white/80 underline">Show the words</button>
        </form>
      ) : (
        <Options options={mech === 'repair' && c.options.length > 2 ? c.options.filter(o => o !== c.wrong) : adaptiveOptions(c, p.difficulty ?? 0)} onPick={pickWord} tone={mech === 'potion' ? 'violet' : mech === 'train' ? 'teal' : 'gold'} disabled={solved} render={mech === 'potion' ? o => <span>🧪 {o}</span> : undefined} />
      )}
      <ClueBar challenge={c} pt={p.pt} att={att} p={p} feedback={feedback} />
      <p className="mt-3 text-right text-xs font-bold text-white/60">{index + 1} / {items.length}</p>
    </Panel>
  );
};

// --- figura e escuta ------------------------------------------------------------

export const PictureActivity: React.FC<ActivityProps & { listening?: boolean }> = p => {
  const items = p.step.challenges;
  const { index, feedback, judge, att } = useJudge(p, items.length);
  const c = items[index];
  useEffect(() => { if (c && p.listening) window.setTimeout(() => p.say(c.audioText ?? c.prompt, 'listening'), 500); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  if (!c) return null;
  const solved = feedback?.kind === 'ok' || feedback?.kind === 'reveal';
  return (
    <Panel className="text-center">
      {p.listening ? (
        <button type="button" onClick={() => p.say(c.audioText ?? c.prompt, 'listening')} className="kids-glow mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-sky-400 text-5xl shadow-xl">🔊</button>
      ) : (
        <p className="text-4xl font-extrabold text-white drop-shadow sm:text-5xl">{c.prompt}</p>
      )}
      <p className="mt-2 text-lg font-bold text-white/80">{p.listening ? 'Listen and choose!' : 'Find the picture!'}</p>
      {solved && p.listening && <p className="kids-pop mt-2 text-3xl font-extrabold text-emerald-200">{c.prompt}</p>}
      <div className="mx-auto mt-5 grid max-w-md grid-cols-3 gap-3">
        {c.options.map(o => (
          <button key={o} type="button" disabled={solved} onClick={() => { p.sfx('flip'); judge(c, o === c.answer); }} className={`aspect-square rounded-3xl border-4 bg-white/90 text-5xl shadow-lg transition hover:scale-105 sm:text-6xl ${solved && o === c.answer ? 'border-emerald-400 kids-glow' : 'border-white/40'}`}>{o}</button>
        ))}
      </div>
      <ClueBar challenge={c} pt={p.pt} att={att} p={p} feedback={feedback} />
    </Panel>
  );
};

// --- letras mágicas ---------------------------------------------------------------

export const LettersActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const { index, feedback, judge, att } = useJudge(p, items.length);
  const c = items[index];
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked([]), [index]);
  const word = c?.answer ?? '';
  const missing = useMemo(() => (c?.missing ?? []).filter(i => i < word.length), [c, word]);
  const choices = useMemo(() => {
    if (!c) return [];
    const need = missing.map(i => word[i].toUpperCase());
    const extra = 'AEIOUBDMNRST'.split('').filter(l => !need.includes(l)).slice(0, 4 - Math.min(need.length, 2));
    return seededShuffle(Array.from(new Set([...need, ...extra])), c.id);
  }, [c, missing, word]);
  if (!c) return null;
  const solved = feedback?.kind === 'ok' || feedback?.kind === 'reveal';
  const tap = (letter: string) => {
    if (solved) return;
    p.sfx('click');
    const next = [...picked, letter];
    if (next.length < missing.length) { setPicked(next); return; }
    const ok = missing.every((pos, k) => next[k] === word[pos].toUpperCase());
    setPicked(ok ? next : []);
    if (ok) p.sfx('word');
    judge(c, ok);
  };
  return (
    <Panel className="text-center">
      <p className="mb-3 text-lg font-bold text-white/80">Find the missing magic letters!</p>
      <div className="flex flex-wrap justify-center gap-2">
        {word.toUpperCase().split('').map((ch, i) => {
          const k = missing.indexOf(i);
          const shown = k === -1 ? ch : solved ? ch : picked[k] ?? '';
          return <span key={i} className={`flex h-14 w-12 items-center justify-center rounded-xl text-3xl font-black sm:h-16 sm:w-14 ${k === -1 ? 'bg-white text-slate-900' : 'border-4 border-dashed border-amber-300 bg-amber-300/20 text-amber-100'}`}>{shown}</span>;
        })}
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        {choices.map(l => <Btn key={l} tone="teal" onClick={() => tap(l)} disabled={solved} className="w-16 text-2xl">{l}</Btn>)}
      </div>
      {solved && <p className="kids-pop mt-4 text-xl font-bold text-teal-100">{c.level >= 2 && /day$/.test(word) ? `Today is ${word}!` : `${word.toUpperCase()}!`}</p>}
      <ClueBar challenge={c} pt={p.pt} att={att} p={p} feedback={feedback} />
    </Panel>
  );
};

// --- jogo da memória ------------------------------------------------------------

export const MemoryActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const cards = useMemo(() => seededShuffle(items.flatMap(c => [{ key: `${c.id}-q`, pair: c.id, text: c.prompt, kind: 'q' as const }, { key: `${c.id}-a`, pair: c.id, text: c.answer, kind: 'a' as const }]), p.step.id), [items, p.step.id]);
  // Pedido da Teacher Débora: as cartas aparecem viradas para cima no começo
  // (pré-visualização curta), depois viram; o aluno revela clicando.
  const previewTotal = useMemo(() => Math.round(memoryPreviewSeconds(items.length, p.difficulty ?? 0)), [items.length, p.difficulty]);
  const [preview, setPreview] = useState(previewTotal);
  const [open, setOpen] = useState<string[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [wrongPair, setWrongPair] = useState<string[]>([]);
  const [message, setMessage] = useState<{ kind: 'ok' | 'wrong'; text: string } | null>(null);
  const misses = useRef<Record<string, number>>({});
  const crystals = useRef(0);
  useEffect(() => { p.say('Look at the cards. Remember them!'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    if (preview <= 0) return;
    const t = window.setTimeout(() => {
      if (preview === 1) { p.sfx('flip'); p.say('Now find the pairs!'); }
      setPreview(v => v - 1);
    }, 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
  const flip = (key: string, pair: string) => {
    if (preview > 0 || open.length === 2 || open.includes(key) || matched.includes(pair)) return;
    p.sfx('flip');
    setMessage(null);
    const next = [...open, key];
    setOpen(next);
    if (next.length < 2) return;
    const [a, b] = next.map(k => cards.find(c => c.key === k)!);
    if (a.pair === b.pair) {
      const c = items.find(i => i.id === a.pair)!;
      const miss = misses.current[a.pair] ?? 0;
      p.onResult(c, { correct: true, attempts: miss + 1, usedHint: false, teacherHelped: false }, 'memory');
      crystals.current += miss === 0 ? 2 : 1;
      const sentence = c.full ?? c.prompt.replace('___', c.answer);
      setMessage({ kind: 'ok', text: `✅ ${sentence}` });
      window.setTimeout(() => { p.sfx('match'); p.say(sentence); setMatched(m => [...m, a.pair]); setOpen([]); }, 450);
      if (matched.length + 1 === items.length) window.setTimeout(() => { p.sfx('chest'); p.setMood('celebrating'); p.onDone(crystals.current); }, 2200);
    } else {
      [a.pair, b.pair].forEach(pair => { misses.current[pair] = (misses.current[pair] ?? 0) + 1; });
      // Par errado bem claro: as duas cartas ficam vermelhas e o WISE diz por quê.
      const q = a.kind === 'q' ? a : b.kind === 'q' ? b : null;
      const w = a.kind === 'a' ? a : b.kind === 'a' ? b : null;
      const text = q && w
        ? `❌ "${q.text.replace('___', w.text)}" is not right. Try another card!`
        : a.kind === 'q' ? '❌ Two sentences! Find a sentence and a word.' : '❌ Two words! Find a sentence and a word.';
      setWrongPair(next);
      setMessage({ kind: 'wrong', text });
      p.setMood('encouraging');
      p.say(text.replace('❌ ', ''));
      window.setTimeout(() => { p.sfx('gentle'); setOpen([]); setWrongPair([]); }, 1500);
    }
  };
  return (
    <Panel>
      <p className="mb-3 text-center text-lg font-bold text-white/80">
        {preview > 0 ? <>👀 Remember the cards! <span className="ml-2 rounded-full bg-amber-300 px-3 py-0.5 font-black text-slate-900">{preview}</span></> : 'Match the sentence with the missing word!'}
      </p>
      <div className="kids-scene grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map(card => {
          const isMatched = matched.includes(card.pair);
          const isWrong = wrongPair.includes(card.key);
          const up = preview > 0 || open.includes(card.key) || isMatched;
          const face = isMatched ? 'border-emerald-300 bg-emerald-200 text-emerald-950 kids-glow'
            : isWrong ? 'border-rose-400 bg-rose-200 text-rose-950'
            : card.kind === 'q' ? 'border-white bg-white text-slate-900' : 'border-amber-300 bg-amber-200 text-slate-900';
          return (
            <button key={card.key} type="button" aria-label={up ? card.text : 'Hidden card'} onClick={() => flip(card.key, card.pair)} className={`kids-card3d min-h-[96px] ${isWrong ? 'kids-wobble' : ''}`}>
              <span className={`kids-card3d-inner ${up ? 'is-up' : ''}`}>
                <span className="kids-card3d-back rounded-2xl border-4 border-violet-300 bg-gradient-to-br from-violet-600 to-indigo-700 shadow-lg"><IzolveCrystal size={36} className="mx-auto" /></span>
                <span className={`kids-card3d-front rounded-2xl border-4 p-2 text-base font-extrabold shadow-lg sm:text-lg ${face}`}>{card.text}</span>
              </span>
            </button>
          );
        })}
      </div>
      {preview > 0 && <div className="mt-3 text-center"><Btn tone="teal" onClick={() => { setPreview(0); p.sfx('flip'); p.say('Now find the pairs!'); }}>I’m ready! ▶</Btn></div>}
      {message && <p role="status" className={`kids-pop mt-3 rounded-xl px-3 py-2 text-center text-lg font-extrabold ${message.kind === 'ok' ? 'bg-emerald-300 text-emerald-950' : 'bg-rose-200 text-rose-950'}`}>{message.text}</p>}
    </Panel>
  );
};

// --- corrida com portões ----------------------------------------------------------

export const RunnerActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const { index, feedback, judge, att } = useJudge(p, items.length);
  const c = items[index];
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { setWaiting(false); p.sfx('move'); const t = window.setTimeout(() => setWaiting(true), 6000); return () => window.clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  // Dois portões no começo; com o aluno acertando de primeira, três (sem resposta óbvia).
  const gates = useMemo(() => {
    if (!c) return [];
    const base = [c.answer, c.wrong ?? c.options.find(o => o !== c.answer) ?? ''];
    if ((p.difficulty ?? 0) < 1) return seededShuffle(base, `${c.id}-gate`);
    const more = adaptiveOptions(c, 0).filter(o => !base.includes(o)).slice(0, 1);
    return seededShuffle([...base, ...more], `${c.id}-gate3`);
  }, [c, p.difficulty]);
  if (!c) return null;
  const solved = feedback?.kind === 'ok' || feedback?.kind === 'reveal';
  return (
    <Panel>
      <div className="text-center"><Sentence prompt={c.prompt} filled={solved ? c.answer : null} /></div>
      <div className="relative mt-4 h-56 overflow-hidden rounded-2xl bg-gradient-to-b from-orange-300/20 to-amber-900/40">
        <div className="absolute inset-x-0 bottom-0 h-16 bg-[repeating-linear-gradient(90deg,#78350f_0_40px,#92400e_40px_80px)] opacity-70" />
        <div key={index} className="kids-gate absolute inset-x-2 top-6 flex justify-around gap-1">
          {gates.map(g => (
            <button key={g} type="button" disabled={solved} onClick={() => { p.sfx('portal'); judge(c, g === c.answer, g); }} className={`kids-3d-btn flex h-28 ${gates.length > 2 ? 'w-24 sm:w-32' : 'w-32 sm:w-40'} flex-col items-center justify-end rounded-t-[3rem] border-4 border-amber-200 bg-gradient-to-b from-violet-500/80 to-fuchsia-700/80 pb-3 text-xl font-black text-white shadow-xl hover:scale-105 sm:text-2xl`}>{g}</button>
          ))}
        </div>
        <div className={`absolute bottom-12 left-1/2 -translate-x-1/2 ${solved ? '' : 'kids-run'}`}><HeroAvatar avatar={p.avatar} color={p.color} size={56} /></div>
        <span className="absolute bottom-14 right-6 text-4xl">🐉</span>
      </div>
      {waiting && !solved && <p className="mt-2 text-center text-sm font-bold text-amber-100">The gates are waiting for you — take your time!</p>}
      <ClueBar challenge={c} pt={p.pt} att={att} p={p} feedback={feedback} />
    </Panel>
  );
};

// --- montar frase ----------------------------------------------------------------

export const BuildActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const { index, feedback, judge, att } = useJudge(p, items.length);
  const c = items[index];
  const [placed, setPlaced] = useState<number[]>([]);
  useEffect(() => setPlaced([]), [index]);
  if (!c) return null;
  const words = c.options;
  const solved = feedback?.kind === 'ok' || feedback?.kind === 'reveal';
  const place = (i: number) => {
    if (solved || placed.includes(i)) return;
    p.sfx('click');
    const next = [...placed, i];
    setPlaced(next);
    if (next.length === words.length) {
      const built = next.map(k => words[k]).join(' ');
      const ok = built.replace(/[.?!]$/, '') === (c.words ?? []).join(' ').replace(/[.?!]$/, '');
      if (ok) p.sfx('sentence');
      else window.setTimeout(() => setPlaced([]), 900);
      judge(c, ok);
    }
  };
  return (
    <Panel>
      <p className="mb-3 text-center text-lg font-bold text-white/80">🚃 Put the words in order!</p>
      <div className="flex min-h-[72px] flex-wrap items-center justify-center gap-2 rounded-2xl border-4 border-dashed border-teal-300/60 bg-teal-900/30 p-3">
        <span className="text-3xl">🚂</span>
        {(solved ? (c.words ?? []).map((_, k) => k) : placed).map((k, pos) => (
          <button key={`${k}-${pos}`} type="button" onClick={() => !solved && setPlaced(pl => pl.filter(x => x !== k))} className="rounded-xl bg-teal-300 px-3 py-2 text-xl font-extrabold text-slate-900 shadow">{solved ? c.words![k] : words[k]}</button>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        {words.map((w, i) => <Btn key={`${w}-${i}`} tone="gold" disabled={placed.includes(i) || solved} onClick={() => place(i)} className={placed.includes(i) ? 'opacity-30' : ''}>{w}</Btn>)}
      </div>
      <ClueBar challenge={c} pt={p.pt} att={att} p={p} feedback={feedback} />
    </Panel>
  );
};

// --- história ---------------------------------------------------------------------

export const StoryActivity: React.FC<ActivityProps> = p => {
  const story = p.step.challenges[0];
  const parts = story.prompt.split('___');
  const [fills, setFills] = useState<(string | null)[]>(() => (story.answers ?? []).map(() => null));
  const [tries, setTries] = useState<number[]>(() => (story.answers ?? []).map(() => 1));
  const [wrongAt, setWrongAt] = useState<number | null>(null);
  const crystals = useRef(0);
  const current = fills.findIndex(f => f === null);
  useEffect(() => { p.say('Read the story. Complete each missing word!'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const choose = (o: string) => {
    if (current === -1) return;
    const ok = o === story.answers![current];
    if (!ok && tries[current] < 3) { p.sfx('gentle'); setWrongAt(current); setTries(t => t.map((v, i) => (i === current ? v + 1 : v))); p.say('Almost! Read it again.'); return; }
    p.sfx(ok ? 'word' : 'gentle');
    setWrongAt(null);
    crystals.current += ok && tries[current] === 1 ? 2 : ok ? 1 : 0;
    const next = fills.map((f, i) => (i === current ? story.answers![current] : f));
    setFills(next);
    p.onResult({ ...story, answer: story.answers![current] }, { correct: ok, attempts: tries[current], usedHint: false, teacherHelped: false }, 'story');
    if (next.every(f => f !== null)) {
      p.sfx('sentence'); p.setMood('celebrating');
      window.setTimeout(() => p.say(story.explanation), 400);
      window.setTimeout(() => p.onDone(crystals.current), 4500);
    }
  };
  return (
    <Panel>
      <p className="mb-3 text-center text-lg font-bold text-white/80">📖 Complete the story</p>
      <div className="rounded-2xl bg-amber-50 p-5 text-2xl font-bold leading-loose text-slate-900 shadow-inner">
        {parts.map((part, i) => (
          <React.Fragment key={i}>
            {part}
            {i < parts.length - 1 && <span className={`mx-1 inline-block min-w-[3rem] rounded-lg border-4 px-2 text-center ${fills[i] ? 'border-emerald-400 bg-emerald-100' : i === current ? `border-amber-400 bg-amber-100 ${wrongAt === i ? 'kids-wobble' : ''}` : 'border-slate-300'}`}>{fills[i] ?? '?'}</span>}
          </React.Fragment>
        ))}
      </div>
      {current !== -1 && <Options options={story.storyOptions![current]} onPick={choose} tone="teal" />}
    </Panel>
  );
};

// --- fala confirmada pelo professor --------------------------------------------------

export const TeacherConfirm: React.FC<{ onConfirm: (r: 'alone' | 'help' | 'later') => void; pt: boolean }> = ({ onConfirm, pt }) => (
  <div className="mt-5 rounded-2xl border-2 border-sky-300/60 bg-sky-950/60 p-3">
    <p className="mb-2 text-xs font-bold uppercase tracking-widest text-sky-200">🧑‍🏫 Teacher {pt ? '· professor confirma' : 'confirms'}</p>
    <div className="flex flex-wrap gap-2">
      <Btn tone="teal" onClick={() => onConfirm('alone')}>✅ Said it alone</Btn>
      <Btn tone="gold" onClick={() => onConfirm('help')}>🤝 With help</Btn>
      <Btn tone="ghost" onClick={() => onConfirm('later')}>⏭ Not yet</Btn>
    </div>
  </div>
);

const confirmResult = (r: 'alone' | 'help' | 'later'): AttemptResult => ({ correct: r !== 'later', attempts: 1, usedHint: false, teacherHelped: r === 'help' });

export const SpeakActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const [index, setIndex] = useState(0);
  const c = items[index];
  useEffect(() => { if (c) { p.setMood('listening'); p.say(index === 0 && p.step.useName ? `${p.name}! ${c.audioText ?? c.prompt}` : c.audioText ?? c.prompt); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);
  if (!c) return null;
  return (
    <Panel className="text-center">
      <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-rose-400 text-3xl shadow-lg kids-bounce">🎤</div>
      <p className="text-3xl font-extrabold text-white">{c.prompt}</p>
      <p className="mt-2 text-lg font-bold text-amber-200">Your turn! Answer with a full sentence.</p>
      {c.teacherPrompt && <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-sm text-sky-100">🧑‍🏫 {c.teacherPrompt}</p>}
      <TeacherConfirm pt={p.pt} onConfirm={r => {
        p.sfx(r === 'later' ? 'click' : 'achievement');
        p.onResult(c, confirmResult(r), 'speak');
        if (r !== 'later') p.say(`Excellent speaking, ${p.name}!`);
        if (index + 1 >= items.length) window.setTimeout(() => p.onDone(r === 'alone' ? 3 : r === 'help' ? 2 : 1), 900);
        else setIndex(i => i + 1);
      }} />
    </Panel>
  );
};

export const MissionActivity: React.FC<ActivityProps> = p => {
  const m = p.step.challenges[0];
  const [revealed, setRevealed] = useState(m.mission !== 'teacher_mistake');
  const [picked, setPicked] = useState<string | null>(null);
  const pics = useMemo(() => seededShuffle(allChallenges().filter(c => c.kind === 'picture' && c.level === 1 && !/^[0-9]/.test(c.emoji ?? '')), m.id).slice(0, 4), [m.id]);
  const magicWord = useMemo(() => seededShuffle(['happy', 'football', 'Monday', 'pizza', 'school', 'friend', 'cat', 'breakfast'], m.id)[0], [m.id]);
  useEffect(() => { p.setMood('curious'); p.say(`${p.name}! ${m.prompt}`); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <Panel className="text-center">
      <p className="text-xs font-bold uppercase tracking-[0.3em] text-amber-200">⭐ Cooperative mission</p>
      <p className="mt-2 text-3xl font-extrabold text-white">{m.prompt}</p>
      {(m.mission === 'teacher_clue' || m.mission === 'describe_image') && (
        <div className="mt-4 grid grid-cols-4 gap-2">
          {pics.map(c => <button key={c.id} type="button" onClick={() => { setPicked(c.id); p.sfx('flip'); }} className={`aspect-square rounded-2xl border-4 bg-white text-4xl sm:text-5xl ${picked === c.id ? 'border-emerald-400 kids-glow' : 'border-white/30'}`}>{c.emoji}</button>)}
        </div>
      )}
      {m.mission === 'create_sentence' && <p className="mt-4 inline-block rounded-2xl bg-violet-500 px-6 py-3 text-3xl font-black text-white kids-glow">✨ {magicWord}</p>}
      <div className="mt-4 rounded-2xl border-2 border-sky-300/60 bg-sky-950/60 p-3 text-left text-sky-100">
        <p className="text-xs font-bold uppercase tracking-widest text-sky-200">🧑‍🏫 For the teacher</p>
        {revealed ? <p className="mt-1 text-base">{m.teacherPrompt}</p> : <button type="button" onClick={() => setRevealed(true)} className="mt-1 font-bold underline">Show the sentence to read (hide it from the student)</button>}
      </div>
      <TeacherConfirm pt={p.pt} onConfirm={r => {
        p.sfx(r === 'later' ? 'click' : 'chest');
        p.onResult(m, confirmResult(r), 'mission');
        if (r !== 'later') { p.setMood('celebrating'); p.say(`Team work! Great job, ${p.name}!`); }
        window.setTimeout(() => p.onDone(r === 'alone' ? 3 : 2), 900);
      }} />
    </Panel>
  );
};

export const WheelActivity: React.FC<ActivityProps> = p => {
  const items = p.step.challenges;
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [current, setCurrent] = useState<KidsChallenge | null>(null);
  const [turn, setTurn] = useState<'student' | 'teacher'>('student');
  const [done, setDone] = useState<string[]>([]);
  // Modo sozinho (pedido da Teacher Débora): na vez de perguntar, o aluno pergunta
  // ao WISE, que responde com respostas prontas do nível. O modo com a teacher continua.
  const [solo, setSolo] = useState(!!p.solo);
  const [asked, setAsked] = useState<{ q: string; a: string } | null>(null);
  const [typedQ, setTypedQ] = useState('');
  const questions = useMemo(() => wiseQuestions(p.stage ?? 'A1', p.topic ?? null, `${p.step.id}-${done.length}`), [p.stage, p.topic, p.step.id, done.length]);
  const colors = ['#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#06b6d4'];
  const seg = 360 / items.length;
  const spin = () => {
    if (spinning) return;
    const remaining = items.map((_, i) => i).filter(i => !done.includes(items[i].id));
    const target = remaining[Math.floor(Math.random() * remaining.length)];
    p.sfx('wheelSpin');
    setSpinning(true);
    setCurrent(null);
    setAsked(null);
    setAngle(a => a + 1440 + (360 - (target * seg + seg / 2)) - (a % 360));
    window.setTimeout(() => {
      p.sfx('wheelStop');
      setSpinning(false);
      setCurrent(items[target]);
      p.say(turn === 'student' ? `${p.name}! ${items[target].audioText ?? items[target].prompt}` : solo ? `Your turn to ask! Ask me a question.` : `Your turn to ask! Ask your teacher.`);
    }, 2600);
  };
  const finish = (r?: 'alone' | 'help' | 'later' | 'self') => {
    if (!current) return;
    // Sozinho, ninguém confirma a fala: conta como prática com apoio (pesa menos no domínio).
    if (r === 'self') p.onResult(current, { correct: true, attempts: 1, usedHint: true, teacherHelped: false }, 'wheel');
    else if (r) p.onResult(current, confirmResult(r), 'wheel');
    const nextDone = [...done, current.id];
    setDone(nextDone);
    setCurrent(null);
    setAsked(null);
    setTypedQ('');
    setTurn(t => (t === 'student' ? 'teacher' : 'student'));
    if (nextDone.length >= items.length) { p.sfx('level'); p.onDone(3); }
  };
  const askWise = (q: string, a?: string) => {
    const answer = a ?? wiseAnswerFor(q);
    p.sfx('click');
    p.setMood('explaining');
    setAsked({ q, a: answer });
    window.setTimeout(() => p.say(answer), 300);
  };
  return (
    <Panel className="text-center">
      <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
        <p className="text-lg font-bold text-white/80">{turn === 'student' ? `🎯 ${p.name}'s turn` : solo ? '🐺 Ask WISE a question!' : '🧑‍🏫 Teacher’s turn — the student asks!'}</p>
        <button type="button" onClick={() => { setSolo(v => !v); p.sfx('click'); }} className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white hover:bg-white/25" aria-pressed={solo}>
          {solo ? '🐺 Playing with WISE' : '🧑‍🏫 Playing with the teacher'} · switch
        </button>
      </div>
      <div className="kids-scene relative mx-auto h-56 w-56 sm:h-64 sm:w-64">
        <div className="absolute left-1/2 top-[-6px] z-10 h-0 w-0 -translate-x-1/2 border-x-[12px] border-t-[22px] border-x-transparent border-t-amber-300" />
        <div className="kids-wheel-tilt h-full w-full">
          <svg viewBox="-100 -100 200 200" className="h-full w-full drop-shadow-2xl transition-transform duration-[2500ms] ease-out" style={{ transform: `rotate(${angle}deg)` }}>
            {items.map((c, i) => {
              const a0 = (i * seg - 90) * Math.PI / 180, a1 = ((i + 1) * seg - 90) * Math.PI / 180;
              return <g key={c.id}><path d={`M0 0 L${95 * Math.cos(a0)} ${95 * Math.sin(a0)} A95 95 0 0 1 ${95 * Math.cos(a1)} ${95 * Math.sin(a1)} Z`} fill={done.includes(c.id) ? '#475569' : colors[i % colors.length]} stroke="#fff" strokeWidth="2" /><text x={60 * Math.cos((a0 + a1) / 2)} y={60 * Math.sin((a0 + a1) / 2)} fill="#fff" fontSize="22" textAnchor="middle" dominantBaseline="middle">{done.includes(c.id) ? '✓' : '?'}</text></g>;
            })}
            <circle r="16" fill="#fde68a" stroke="#fff" strokeWidth="3" />
          </svg>
        </div>
      </div>
      {!current && <Btn tone="gold" className="kids-3d-btn mt-4" onClick={spin} disabled={spinning}>{spinning ? 'Spinning…' : 'Spin! 🎡'}</Btn>}
      {current && turn === 'student' && (
        <div className="kids-pop mt-4">
          <p className="text-2xl font-extrabold text-white">{current.prompt}</p>
          {solo ? (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <p className="w-full text-sm font-bold text-amber-100">Say your answer out loud with a full sentence!</p>
              <Btn tone="teal" onClick={() => { p.sfx('achievement'); p.say(`Great answer, ${p.name}!`); finish('self'); }}>🎤 I said it!</Btn>
              <Btn tone="ghost" onClick={() => finish('later')}>⏭ Skip</Btn>
            </div>
          ) : <TeacherConfirm pt={p.pt} onConfirm={finish} />}
        </div>
      )}
      {current && turn === 'teacher' && !solo && <div className="kids-pop mt-4"><p className="text-2xl font-extrabold text-white">{current.prompt}</p><Btn tone="teal" className="mt-3" onClick={() => finish('alone')}>The teacher answered ✓</Btn></div>}
      {current && turn === 'teacher' && solo && (
        <div className="kids-pop mt-4 space-y-3">
          {!asked ? (
            <>
              <p className="text-sm font-bold text-amber-100">Choose a question, read it aloud, and WISE answers!</p>
              <div className="flex flex-wrap justify-center gap-2">
                {questions.map(q => <Btn key={q.q} tone="violet" onClick={() => askWise(q.q, q.a)}>❓ {q.q}</Btn>)}
              </div>
              {p.allowTyping && (
                <form className="flex flex-wrap justify-center gap-2" onSubmit={e => { e.preventDefault(); if (typedQ.trim()) askWise(typedQ.trim().slice(0, 120)); }}>
                  <input aria-label="Type your question" value={typedQ} onChange={e => setTypedQ(e.target.value)} maxLength={120} className="min-h-[52px] w-64 rounded-2xl border-4 border-violet-300 bg-white px-4 text-lg font-bold text-slate-900 outline-none" placeholder="Or type your question…" />
                  <Btn tone="violet" type="submit">Ask ✨</Btn>
                </form>
              )}
            </>
          ) : (
            <>
              <div className="flex justify-end"><div className="rounded-2xl rounded-tr-none bg-teal-500/30 px-4 py-2 text-lg font-bold text-white"><span className="mr-2 text-sm text-teal-100">{p.name}:</span>{asked.q}</div></div>
              <div className="flex items-start gap-2 text-left"><WiseMascot mood="explaining" size={44} /><div className="rounded-2xl rounded-tl-none bg-white px-4 py-3 text-xl font-bold text-slate-900">WISE: {asked.a}</div></div>
              <Btn tone="gold" onClick={() => finish()}>Next ▶</Btn>
            </>
          )}
        </div>
      )}
    </Panel>
  );
};
