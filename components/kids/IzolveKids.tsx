// iZolve Kids — aventura de inglês para 7–9 anos, jogada durante a aula no Meet.
//
// Página pública (/kids), sem login: a criança escreve o primeiro nome e joga.
// O progresso fica neste aparelho. O professor controla tudo pelo botão
// "Teacher" (nível, objetivos, português, modo conversa, volumes, voz,
// pronúncia do nome, desafio-relâmpago).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LEVELS, SKILL_LABELS, type KidsChallenge, type KidsLevel, type SkillId } from '../../lib/kids/content';
import { buildLesson, quickChallenge, type LessonPlan, type LessonStep } from '../../lib/kids/lesson';
import { STATE_LABELS, skillState, suggestNextLevel, supportFrom } from '../../lib/kids/mastery';
import { deleteProfile, FAVORITE_COLORS, loadProfiles, newProfile, saveProfile, withObservation, type AvatarId, type CompanionId, type KidsProfile } from '../../lib/kids/profile';
import { CONVERSATION_MIXER, DEFAULT_MIXER, KidsAudio, type Mixer, type SoundKind } from '../../lib/kids/sound';
import { cancelSpeech, DEFAULT_VOICE, englishVoices, personalize, sanitizeName, speak, speechAvailable, type VoiceSettings } from '../../lib/kids/speech';
import { STAGE_LEVELS, difficultyFrom, stageOfLevel, stageStep, topicById, topicsForStage, type KidsStage, type TopicId } from '../../lib/kids/topics';
import { BuildActivity, GapActivity, LettersActivity, MemoryActivity, MissionActivity, PictureActivity, RunnerActivity, SpeakActivity, StoryActivity, TeacherConfirm, WheelActivity, type ActivityProps, type AttemptResult } from './KidsActivities';
import { CompanionArt, HeroAvatar, IzolveCrystal, KIDS_STYLES, WiseMascot, WorldBackdrop, type WiseMood } from './KidsArt';

interface Settings { mixer: Mixer; voice: VoiceSettings; pt: boolean; conversation: boolean; typing: boolean | null; solo: boolean; topics: TopicId[] }
const SETTINGS_KEY = 'izolve.kids.settings.v1';
const DEFAULT_SETTINGS: Settings = { mixer: DEFAULT_MIXER, voice: DEFAULT_VOICE, pt: false, conversation: false, typing: null, solo: false, topics: [] };

function loadSettings(): Settings {
  let saved: Settings;
  try { saved = { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>) }; } catch { saved = DEFAULT_SETTINGS; }
  // O link da professora manda: ?tema=feelings,house&solo=1
  const q = new URLSearchParams(window.location.search);
  const tema = q.get('tema') ?? q.get('topic');
  if (tema !== null) saved = { ...saved, topics: tema.split(',').map(t => t.trim()).filter(t => !!topicById(t)) as TopicId[] };
  if (q.get('solo') !== null) saved = { ...saved, solo: q.get('solo') === '1' };
  if (!Array.isArray(saved.topics)) saved = { ...saved, topics: [] };
  return saved;
}

/** ?nivel=1..5 (nível interno) ou ?nivel=A1 / A2 (etapa do livro → 1º nível dela). */
function levelFromUrl(): KidsLevel | null {
  const q = new URLSearchParams(window.location.search);
  const raw = (q.get('nivel') ?? q.get('level') ?? '').trim().toUpperCase();
  if (raw === 'A1' || raw === 'A2') return STAGE_LEVELS[raw as KidsStage][0];
  const n = Number(raw);
  return n >= 1 && n <= 5 ? (n as KidsLevel) : null;
}

const levelLabel = (l: KidsLevel) => `${stageOfLevel(l)} · stage ${stageStep(l)}`;

const AVATARS: AvatarId[] = ['ranger', 'mage', 'knight', 'explorer'];
const COMPANIONS: { id: CompanionId; name: string }[] = [{ id: 'wise', name: 'Wise Jr.' }, { id: 'ember', name: 'Ember' }, { id: 'glim', name: 'Glim' }, { id: 'pip', name: 'Pip' }];
const NUDGES = ['Need a clue, {name}?', 'Ready for your next move, {name}?', 'Let’s ask your teacher!'];
const GREETINGS = ['Are you ready for your adventure?', 'Let’s explore the magical kingdom!', 'Welcome back, hero!'];

type Phase = 'splash' | 'lesson';
type StepPhase = 'play' | 'complete';

const IzolveKids: React.FC = () => {
  const audio = useMemo(() => new KidsAudio(), []);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [profiles, setProfiles] = useState<KidsProfile[]>(loadProfiles);
  const [profile, setProfile] = useState<KidsProfile | null>(null);
  const [phase, setPhase] = useState<Phase>('splash');
  const [plan, setPlan] = useState<LessonPlan | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [stepPhase, setStepPhase] = useState<StepPhase>('play');
  const [stepCrystals, setStepCrystals] = useState(0);
  const [lessonCrystals, setLessonCrystals] = useState(0);
  const [mood, setMood] = useState<WiseMood>('greeting');
  const [subtitle, setSubtitle] = useState('');
  const [teacherOpen, setTeacherOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [quick, setQuick] = useState<LessonStep | null>(null);
  const [nudge, setNudge] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [mode, setMode] = useState<'focused' | 'mixed'>('focused');
  const [stepKey, setStepKey] = useState(0);
  const lastInteraction = useRef(Date.now());
  // Dificuldade adaptativa: acertos de primeira, sem dica, nas últimas jogadas.
  const recentResults = useRef<{ firstTry: boolean }[]>([]);
  const [difficulty, setDifficulty] = useState(0);
  const speakingCount = useRef(0);
  const urlLevel = useMemo(levelFromUrl, []);

  useEffect(() => { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); audio.setMixer(settings.mixer); }, [settings, audio]);
  useEffect(() => { if (profile?.name) saveProfile(profile); }, [profile]);
  useEffect(() => () => { audio.stopMusic(); cancelSpeech(); }, [audio]);
  useEffect(() => { document.title = 'iZolve Kids — English Adventure'; }, []);

  // Relógio da aula (para quando está em pausa).
  useEffect(() => {
    if (phase !== 'lesson' || paused) return;
    const t = window.setInterval(() => setElapsed(e => e + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase, paused]);

  const name = profile?.name ?? '';
  const spokenName = profile?.spokenName?.trim() || name;
  const step = plan?.steps[stepIndex] ?? null;

  const say = useCallback((text: string, channel: 'voice' | 'listening' = 'voice') => {
    const shown = personalize(text, name);
    // Na escuta a legenda não entrega a resposta: ela aparece depois do acerto.
    setSubtitle(channel === 'listening' ? '🔊 Listen carefully…' : shown);
    const spoken = name ? shown.split(name).join(spokenName) : shown;
    const vol = channel === 'listening' ? settings.mixer.listening : settings.mixer.voice;
    audio.duck(true);
    void speak(spoken, settings.voice, vol).then(() => audio.duck(false));
  }, [name, spokenName, settings.mixer, settings.voice, audio]);

  const sfx = useCallback((k: SoundKind) => audio.play(k), [audio]);

  const showToast = (text: string) => { setToast(text); window.setTimeout(() => setToast(null), 3200); };

  const award = (id: string, label: string) => {
    setProfile(p => {
      if (!p || p.achievements.includes(id)) return p;
      sfx('achievement');
      showToast(`🏆 ${label}`);
      say(`Achievement unlocked, ${p.name}! ${label}!`);
      return { ...p, achievements: [...p.achievements, id] };
    });
  };

  const startLesson = (p: KidsProfile, level: KidsLevel = p.level, m: 'focused' | 'mixed' = mode, objectives = p.objectives) => {
    const seed = `${p.id}-${p.lessons}-${Date.now() % 100000}`;
    setPlan(buildLesson({ level, records: p.records, objectives, seed, mode: m, topics: settings.topics }));
    setStepIndex(0); setStepPhase('play'); setStepCrystals(0); setLessonCrystals(0); setElapsed(0); setStepKey(k => k + 1);
    speakingCount.current = 0;
    setPhase('lesson');
  };

  /** Toque inicial: destrava o áudio e já fala (regra do iPhone: dentro do toque). */
  const enter = (p: KidsProfile | null) => {
    audio.unlock();
    audio.startMusic();
    sfx('portal');
    const prof = p ?? newProfile('', urlLevel ?? 1);
    if (urlLevel && p && p.level !== urlLevel) prof.level = urlLevel;
    setProfile(prof);
    startLesson(prof, prof.level);
    setMood('greeting');
    const line = p ? `Hello! Welcome to iZolve Kids! Is this you, ${p.spokenName || p.name}?` : 'Hello! Welcome to iZolve Kids! What’s your name? Write your name.';
    setSubtitle(p ? `Hello! Welcome to iZolve Kids! Is this you, ${p.name}?` : 'Hello! Welcome to iZolve Kids! What’s your name? Write your name.');
    audio.duck(true);
    void speak(line, settings.voice, settings.mixer.voice).then(() => audio.duck(false));
  };

  const goToStep = (i: number) => {
    if (!plan) return;
    const next = plan.steps[Math.min(i, plan.steps.length - 1)];
    setStepIndex(Math.min(i, plan.steps.length - 1));
    setStepPhase('play'); setStepCrystals(0); setNudge(null); setStepKey(k => k + 1);
    lastInteraction.current = Date.now();
    sfx('portal');
    setMood(next.mechanic === 'farewell' ? 'celebrating' : 'explaining');
    if (next.mechanic !== 'farewell' && next.mechanic !== 'speak' && next.mechanic !== 'mission' && next.mechanic !== 'story') say(next.useName ? next.intro : next.intro.replace(/\{name\},?\s*/g, ''));
  };

  const record = (c: KidsChallenge, r: AttemptResult, mechanic: string) => {
    lastInteraction.current = Date.now();
    if (!['speak', 'mission', 'wheel'].includes(mechanic)) {
      recentResults.current = [...recentResults.current, { firstTry: r.correct && r.attempts === 1 && !r.usedHint && !r.teacherHelped }].slice(-8);
      setDifficulty(difficultyFrom(recentResults.current));
    }
    const skill: SkillId = mechanic === 'listen' ? 'listening' : ['speak', 'mission', 'wheel'].includes(mechanic) ? 'speaking' : mechanic === 'build' ? 'sentence_construction' : c.skill;
    if (skill === 'speaking' && r.correct) {
      speakingCount.current += 1;
      if (speakingCount.current === 3) award('speaker', 'Brave Speaker');
    }
    setProfile(p => p && withObservation(p, skill, { at: Date.now(), correct: r.correct, support: supportFrom(r.attempts, r.usedHint, r.teacherHelped), mechanic, lessonId: plan?.id ?? 'quick' }));
  };

  const stepDone = (crystals: number) => {
    setStepCrystals(crystals);
    setLessonCrystals(t => t + crystals);
    setProfile(p => {
      if (!p) return p;
      const total = p.crystals + crystals;
      if (p.crystals < 10 && total >= 10) window.setTimeout(() => award('crystals-10', 'Crystal Collector'), 600);
      if (p.crystals < 50 && total >= 50) window.setTimeout(() => award('crystals-50', 'Crystal Keeper'), 600);
      return { ...p, crystals: total, gameLevel: 1 + Math.floor(total / 25) };
    });
    if (step?.mechanic === 'bridge') window.setTimeout(() => award('bridge', 'Bridge Builder'), 1200);
    if (step?.mechanic === 'memory') window.setTimeout(() => award('memory', 'Memory Master'), 1200);
    sfx('level');
    setMood('celebrating');
    setStepPhase('complete');
  };

  const finishLesson = () => {
    setProfile(p => p && { ...p, lessons: p.lessons + 1, completedMissions: [...p.completedMissions, plan?.id ?? ''].slice(-50), lastPlayedAt: Date.now() });
    award('first-lesson', 'Language Hero');
    sfx('victory');
  };

  // Aviso gentil depois de ~25 s parado numa tarefa de jogo (nunca na fala).
  useEffect(() => {
    const t = window.setInterval(() => {
      if (phase !== 'lesson' || !step || paused || quick || teacherOpen || nudge || stepPhase !== 'play') return;
      if (step.speakingStep || step.mechanic === 'welcome' || step.mechanic === 'farewell') return;
      if (Date.now() - lastInteraction.current < 25000) return;
      const text = personalize(NUDGES[Math.floor(Math.random() * NUDGES.length)], name);
      setNudge(text); setMood('curious'); say(text);
      lastInteraction.current = Date.now();
    }, 4000);
    return () => window.clearInterval(t);
  }, [phase, step, paused, quick, teacherOpen, nudge, stepPhase, name, say]);

  const markInteraction = () => { lastInteraction.current = Date.now(); if (nudge) setNudge(null); };

  const allowTyping = settings.typing ?? (profile?.level ?? 1) >= 3;
  const activityProps = (s: LessonStep, onDone: (c: number) => void): ActivityProps => ({
    step: s, name, pt: settings.pt, allowTyping, avatar: profile?.avatar ?? 'ranger', color: profile?.color ?? FAVORITE_COLORS[5],
    onResult: record, onDone, say, sfx, setMood,
    difficulty, solo: settings.solo, stage: stageOfLevel(plan?.level ?? profile?.level ?? 1), topic: settings.topics[0] ?? null,
  });

  const renderActivity = (s: LessonStep, onDone: (c: number) => void, key: React.Key) => {
    const props = activityProps(s, onDone);
    switch (s.mechanic) {
      case 'picture': return <PictureActivity key={key} {...props} />;
      case 'listen': return <PictureActivity key={key} {...props} listening />;
      case 'letters': return <LettersActivity key={key} {...props} />;
      case 'memory': return <MemoryActivity key={key} {...props} />;
      case 'runner': return <RunnerActivity key={key} {...props} />;
      case 'build': return <BuildActivity key={key} {...props} />;
      case 'story': return <StoryActivity key={key} {...props} />;
      case 'speak': return <SpeakActivity key={key} {...props} />;
      case 'mission': return <MissionActivity key={key} {...props} />;
      case 'wheel': return <WheelActivity key={key} {...props} />;
      case 'welcome': case 'farewell': return null;
      default: return <GapActivity key={key} {...props} />;
    }
  };

  const minutesLabel = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;

  // --- telas ------------------------------------------------------------------

  if (phase === 'splash') {
    return (
      <div className="relative min-h-dvh overflow-hidden text-white">
        <style>{KIDS_STYLES}</style>
        <WorldBackdrop region="castle" />
        <main className="relative z-10 mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center gap-6 p-6 text-center">
          <div className="flex items-center gap-2"><IzolveCrystal size={40} /><h1 className="text-5xl font-black tracking-tight drop-shadow-lg sm:text-6xl">iZolve <span className="text-teal-300">Kids</span></h1></div>
          <div className="kids-bounce"><WiseMascot mood="greeting" size={170} /></div>
          <p className="max-w-md text-lg font-semibold text-white/85">An English adventure with WISE, the magic wolf. 🐺✨</p>
          {profiles.length > 0 && (
            <div className="w-full">
              <p className="mb-3 text-xl font-extrabold">Who’s playing?</p>
              <div className="flex flex-wrap justify-center gap-3">
                {profiles.map(p => (
                  <button key={p.id} type="button" onClick={() => enter(p)} className="flex items-center gap-2 rounded-2xl border-b-4 border-white/30 bg-white/15 px-4 py-2 text-xl font-extrabold backdrop-blur hover:bg-white/25">
                    <HeroAvatar avatar={p.avatar} color={p.color} size={40} /> {p.name} <span className="text-sm text-teal-200">Lv {p.level}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <button type="button" onClick={() => enter(null)} className="kids-glow min-h-[64px] rounded-3xl border-b-4 border-amber-600 bg-amber-300 px-10 text-2xl font-black text-slate-900 shadow-xl">
            {profiles.length ? '＋ New hero' : '▶ Tap to start'}
          </button>
          <div className="flex flex-wrap justify-center gap-3">
            <a href={`/kids/chef${window.location.search}`} className="flex min-h-[52px] items-center gap-2 rounded-2xl border-b-4 border-rose-800 bg-rose-500 px-6 text-xl font-black text-white shadow-lg">🍕 Little Chef</a>
            <a href={`/kids/sneak${window.location.search}`} className="flex min-h-[52px] items-center gap-2 rounded-2xl border-b-4 border-violet-900 bg-violet-600 px-6 text-xl font-black text-white shadow-lg">🌙 Shadow Sneak</a>
          </div>
          {urlLevel && <p className="text-sm text-white/70">Level set by the teacher: {levelLabel(urlLevel)} · {LEVELS[urlLevel].name}</p>}
          {settings.topics.length > 0 && <p className="text-sm text-white/70">Topics: {settings.topics.map(t => `${topicById(t)?.emoji} ${topicById(t)?.en}`).join(' · ')}</p>}
          {!speechAvailable() && <p className="rounded-xl bg-amber-200 px-3 py-2 text-sm font-semibold text-slate-900">This device has no voice. WISE will talk with subtitles only.</p>}
          <p className="text-xs text-white/50">Progress is saved on this device only.</p>
        </main>
      </div>
    );
  }

  if (!plan || !step || !profile) return null;

  const isWelcome = step.mechanic === 'welcome';
  const isFarewell = step.mechanic === 'farewell';
  const level = plan.level;

  return (
    <div className="relative min-h-dvh overflow-hidden text-white" onPointerDown={markInteraction} onKeyDown={markInteraction}>
      <style>{KIDS_STYLES}</style>
      <WorldBackdrop region={quick ? 'islands' : step.region} />

      {/* topo */}
      <header className="relative z-20 flex flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
        <div className="flex items-center gap-2 rounded-2xl bg-slate-900/50 px-3 py-1.5 backdrop-blur">
          <HeroAvatar avatar={profile.avatar} color={profile.color} size={34} />
          <div className="leading-tight"><p className="font-black">{name || 'Hero'}</p><p className="text-[11px] font-bold text-teal-200">{levelLabel(level)} · {LEVELS[level].name}</p></div>
        </div>
        <div className="flex items-center gap-1 rounded-2xl bg-slate-900/50 px-3 py-2 font-black backdrop-blur"><IzolveCrystal size={22} /> {profile.crystals}</div>
        <div className="order-last h-3 w-full overflow-hidden rounded-full bg-white/15 sm:order-none sm:w-auto sm:flex-1" aria-label="lesson progress">
          <div className="h-full rounded-full bg-gradient-to-r from-teal-300 to-violet-400 transition-all duration-700" style={{ width: `${(stepIndex / Math.max(1, plan.steps.length - 1)) * 100}%` }} />
        </div>
        <span className="rounded-xl bg-slate-900/50 px-2 py-1 text-sm font-bold tabular-nums backdrop-blur" title="Lesson time">⏱ {minutesLabel} / {plan.totalMinutes}:00</span>
        <button type="button" onClick={() => setPaused(true)} className="min-h-[44px] rounded-xl bg-slate-900/50 px-3 font-bold backdrop-blur hover:bg-slate-900/70" aria-label="Take a break">⏸</button>
        <button type="button" data-tour="kids-teacher-panel" onClick={() => setTeacherOpen(true)} className="min-h-[44px] rounded-xl bg-sky-400 px-3 font-black text-slate-900 shadow hover:bg-sky-300">🧑‍🏫 Teacher</button>
      </header>

      <main className="relative z-10 mx-auto grid max-w-6xl gap-3 px-3 pb-8 sm:px-6 lg:grid-cols-[230px_1fr] lg:gap-6">
        {/* WISE + legenda */}
        <aside className="flex items-start gap-3 lg:flex-col lg:items-center">
          <div className={`shrink-0 ${mood === 'celebrating' ? 'kids-bounce' : ''}`}><WiseMascot mood={mood} size={typeof window !== 'undefined' && window.innerWidth < 640 ? 84 : 150} /></div>
          <div className="relative flex-1 rounded-2xl rounded-tl-none bg-white px-4 py-3 text-slate-900 shadow-xl lg:rounded-tl-2xl lg:text-center" aria-live="polite">
            <p className="text-lg font-extrabold leading-snug sm:text-xl">{subtitle || '…'}</p>
            {settings.pt && <p className="mt-1 text-sm text-slate-600">🇧🇷 {step.introPt}</p>}
            <button type="button" onClick={() => say(subtitle)} className="mt-1 text-sm font-bold text-teal-700 underline">🔁 Replay</button>
          </div>
          <div className="hidden lg:block"><CompanionArt companion={profile.companion} size={64} /></div>
        </aside>

        <section className="min-w-0">
          {!isWelcome && !isFarewell && <h2 className="mb-2 text-sm font-black uppercase tracking-[0.25em] text-amber-200 drop-shadow">{step.title}</h2>}

          {isWelcome && (
            <WelcomeCard
              profile={profile}
              onConfirmName={(n) => {
                const clean = sanitizeName(n);
                if (!clean) return;
                const updated = { ...profile, name: clean, lastPlayedAt: Date.now() };
                setProfile(updated);
                setProfiles(list => [updated, ...list.filter(x => x.id !== updated.id)]);
                setMood('celebrating');
                sfx('crystal');
                const greet = `Hello, ${clean}! Welcome to iZolve Kids! ${GREETINGS[profile.lessons % GREETINGS.length]}`;
                setSubtitle(greet);
                const spoken = greet.split(clean).join(updated.spokenName || clean);
                audio.duck(true);
                void speak(spoken, settings.voice, settings.mixer.voice).then(() => audio.duck(false));
              }}
              onCustomize={(patch) => { setProfile(p => p && { ...p, ...patch }); sfx('click'); }}
              onReplay={() => say(`Hello, ${name}! Welcome to iZolve Kids!`)}
              onGo={() => goToStep(1)}
            />
          )}

          {isFarewell && (
            <FarewellCard
              profile={profile}
              plan={plan}
              lessonCrystals={lessonCrystals}
              onMount={() => { finishLesson(); window.setTimeout(() => say(step.intro), 300); }}
              onAgain={() => startLesson(profile)}
              onSwitch={() => { setPhase('splash'); setProfiles(loadProfiles()); setPlan(null); }}
            />
          )}

          {!isWelcome && !isFarewell && stepPhase === 'play' && renderActivity(step, stepDone, `${step.id}-${stepKey}`)}

          {stepPhase === 'complete' && !isFarewell && (
            <div className="kids-pop rounded-3xl border border-white/20 bg-slate-900/60 p-5 text-center shadow-2xl backdrop-blur-md">
              <p className="text-3xl font-black">🎉 Mission complete!</p>
              <p className="mt-2 flex items-center justify-center gap-2 text-2xl font-extrabold text-teal-200">+{stepCrystals} <IzolveCrystal size={28} /></p>
              {step.teacherMoment && (
                <div className="mx-auto mt-4 max-w-xl rounded-2xl bg-white/10 p-4 text-left">
                  <p className="text-xs font-bold uppercase tracking-widest text-amber-200">⭐ Teacher moment</p>
                  <p className="mt-1 text-xl font-extrabold">{step.teacherMoment}</p>
                  <TeacherConfirm pt={settings.pt} onConfirm={r => {
                    record(step.challenges[0] ?? { skill: 'speaking' } as KidsChallenge, { correct: r !== 'later', attempts: 1, usedHint: false, teacherHelped: r === 'help' }, 'speak');
                    goToStep(stepIndex + 1);
                  }} />
                </div>
              )}
              {!step.teacherMoment && <button type="button" onClick={() => goToStep(stepIndex + 1)} className="mt-4 min-h-[56px] rounded-2xl border-b-4 border-amber-600 bg-amber-300 px-8 text-xl font-black text-slate-900">Next adventure ➜</button>}
            </div>
          )}
        </section>
      </main>

      {nudge && <div className="kids-pop fixed bottom-6 left-1/2 z-30 -translate-x-1/2 rounded-2xl bg-amber-200 px-5 py-3 text-lg font-extrabold text-slate-900 shadow-2xl">{nudge}</div>}
      {toast && <div className="kids-pop fixed right-4 top-20 z-40 rounded-2xl bg-gradient-to-r from-amber-300 to-pink-300 px-5 py-3 text-lg font-black text-slate-900 shadow-2xl">{toast}</div>}

      {paused && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-slate-950/80 p-6 text-center backdrop-blur" role="dialog" aria-label="Break">
          <WiseMascot mood="encouraging" size={140} />
          <p className="text-3xl font-black">Take a break! 🌿</p>
          <button type="button" onClick={() => setPaused(false)} className="min-h-[56px] rounded-2xl bg-teal-300 px-8 text-xl font-black text-slate-900">Continue ▶</button>
        </div>
      )}

      {quick && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-slate-950/70 p-3 backdrop-blur-sm sm:p-8" role="dialog" aria-label="Quick challenge">
          <div className="mx-auto max-w-3xl">
            <div className="mb-3 flex items-center justify-between"><p className="text-2xl font-black text-amber-200">⚡ {quick.intro}</p><button type="button" onClick={() => setQuick(null)} className="rounded-xl bg-white/20 px-4 py-2 font-bold">Back to lesson</button></div>
            {renderActivity(quick, c => { setLessonCrystals(t => t + c); setProfile(p => p && { ...p, crystals: p.crystals + c }); sfx('chest'); window.setTimeout(() => setQuick(null), 1200); }, quick.id)}
          </div>
        </div>
      )}

      {teacherOpen && (
        <TeacherPanel
          settings={settings}
          setSettings={setSettings}
          profile={profile}
          setProfile={setProfile}
          plan={plan}
          stepIndex={stepIndex}
          mode={mode}
          onClose={() => setTeacherOpen(false)}
          onTestName={() => say(`Hello, ${name}!`)}
          onQuick={() => { setTeacherOpen(false); const q = quickChallenge(level, String(Date.now())); setQuick(q); say(q.intro); sfx('chest'); }}
          onSkip={() => { setTeacherOpen(false); goToStep(stepIndex + 1); }}
          onBack={() => { setTeacherOpen(false); goToStep(Math.max(1, stepIndex - 1)); }}
          onRebuild={(lv, m, objectives, topics) => {
            setMode(m);
            setSettings(st => ({ ...st, topics }));
            const p = { ...profile, level: lv, objectives };
            setProfile(p);
            const seed = `${p.id}-${p.lessons}-${Date.now() % 100000}`;
            const next = buildLesson({ level: lv, records: p.records, objectives, seed, mode: m, topics });
            setPlan(next);
            setStepIndex(isWelcome ? 0 : 1); setStepPhase('play'); setStepKey(k => k + 1);
            setTeacherOpen(false);
          }}
          onDelete={() => { deleteProfile(profile.id); setProfiles(loadProfiles()); setTeacherOpen(false); setPhase('splash'); setPlan(null); setProfile(null); }}
        />
      )}
    </div>
  );
};

// --- boas-vindas -------------------------------------------------------------------

const WelcomeCard: React.FC<{
  profile: KidsProfile;
  onConfirmName: (n: string) => void;
  onCustomize: (patch: Partial<KidsProfile>) => void;
  onReplay: () => void;
  onGo: () => void;
}> = ({ profile, onConfirmName, onCustomize, onReplay, onGo }) => {
  const [value, setValue] = useState(profile.name);
  const [confirmed, setConfirmed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!profile.name) inputRef.current?.focus(); }, [profile.name]);
  const isNew = profile.lessons === 0;
  return (
    <div className="kids-pop rounded-3xl border border-white/20 bg-slate-900/60 p-5 shadow-2xl backdrop-blur-md sm:p-8">
      {!confirmed ? (
        <form onSubmit={e => { e.preventDefault(); if (!value.trim()) return; onConfirmName(value); setConfirmed(true); }} className="text-center">
          <p className="text-3xl font-black sm:text-4xl">{profile.name ? `Is this you, ${profile.name}?` : 'What’s your name?'}</p>
          <label htmlFor="kids-name" className="mt-2 block text-xl font-bold text-amber-200">✏️ Write your name.</label>
          <input id="kids-name" ref={inputRef} value={value} onChange={e => setValue(e.target.value)} maxLength={20} autoComplete="off" autoCapitalize="words" spellCheck={false}
            className="mx-auto mt-4 block min-h-[72px] w-full max-w-md rounded-3xl border-4 border-teal-300 bg-white px-6 text-center text-4xl font-black text-slate-900 outline-none focus:ring-8 focus:ring-teal-300/40" placeholder="Your name" />
          <button type="submit" disabled={!value.trim()} className="mt-5 min-h-[64px] rounded-3xl border-b-4 border-amber-600 bg-amber-300 px-10 text-2xl font-black text-slate-900 disabled:opacity-40">{profile.name ? 'Yes, it’s me! ✓' : 'That’s me! ✓'}</button>
          <p className="mt-3 text-xs text-white/60">Only your first name or nickname. 😊</p>
        </form>
      ) : (
        <div className="text-center">
          <p className="text-4xl font-black">Hello, <span className="text-teal-300">{profile.name}</span>! 👋</p>
          <button type="button" onClick={onReplay} className="mt-1 text-sm font-bold text-white/80 underline">🔊 Replay greeting</button>
          {isNew && (
            <div className="mt-5 space-y-4 text-left">
              <div><p className="mb-2 font-extrabold">Choose your hero</p><div className="flex flex-wrap gap-2">{AVATARS.map(a => <button key={a} type="button" onClick={() => onCustomize({ avatar: a })} className={`rounded-2xl border-4 bg-white/10 p-1 ${profile.avatar === a ? 'border-amber-300' : 'border-transparent'}`} aria-label={a}><HeroAvatar avatar={a} color={profile.color} size={56} /></button>)}</div></div>
              <div><p className="mb-2 font-extrabold">Favorite color</p><div className="flex flex-wrap gap-2">{FAVORITE_COLORS.map(c => <button key={c} type="button" onClick={() => onCustomize({ color: c })} aria-label={c} className={`h-11 w-11 rounded-full border-4 ${profile.color === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}</div></div>
              <div><p className="mb-2 font-extrabold">Magic companion</p><div className="flex flex-wrap gap-2">{COMPANIONS.map(c => <button key={c.id} type="button" onClick={() => onCustomize({ companion: c.id })} className={`flex flex-col items-center rounded-2xl border-4 bg-white/10 px-2 py-1 text-xs font-bold ${profile.companion === c.id ? 'border-amber-300' : 'border-transparent'}`}><CompanionArt companion={c.id} size={48} />{c.name}</button>)}</div></div>
            </div>
          )}
          <button type="button" onClick={onGo} className="kids-glow mt-6 min-h-[64px] rounded-3xl border-b-4 border-teal-700 bg-teal-300 px-10 text-2xl font-black text-slate-900">Let’s go! ➜</button>
        </div>
      )}
    </div>
  );
};

// --- despedida e resumo ---------------------------------------------------------------

const FarewellCard: React.FC<{ profile: KidsProfile; plan: LessonPlan; lessonCrystals: number; onMount: () => void; onAgain: () => void; onSwitch: () => void }> = ({ profile, plan, lessonCrystals, onMount, onAgain, onSwitch }) => {
  const ran = useRef(false);
  useEffect(() => { if (!ran.current) { ran.current = true; onMount(); } }, [onMount]);
  const practiced = Array.from(new Set<SkillId>(plan.steps.flatMap(s => s.challenges.map(c => c.skill)))).filter(s => profile.records[s]);
  return (
    <div className="kids-pop rounded-3xl border border-white/20 bg-slate-900/60 p-5 text-center shadow-2xl backdrop-blur-md sm:p-8">
      <p className="text-4xl font-black">🏆 Excellent work today, <span className="text-teal-300">{profile.name}</span>!</p>
      <p className="mt-1 text-xl font-bold text-amber-200">You are a great Language Hero. See you next time!</p>
      <p className="mt-4 flex items-center justify-center gap-2 text-3xl font-black">+{lessonCrystals} <IzolveCrystal size={34} /></p>
      <div className="mx-auto mt-5 grid max-w-xl gap-2 text-left sm:grid-cols-2">
        {practiced.map(s => <div key={s} className="rounded-xl bg-white/10 px-3 py-2"><p className="font-extrabold">{SKILL_LABELS[s].en}</p><p className="text-sm text-teal-200">{STATE_LABELS[skillState(profile.records[s])].en}</p></div>)}
      </div>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onAgain} className="min-h-[56px] rounded-2xl border-b-4 border-amber-600 bg-amber-300 px-6 text-xl font-black text-slate-900">Play again ▶</button>
        <button type="button" onClick={onSwitch} className="min-h-[56px] rounded-2xl bg-white/15 px-6 text-xl font-bold">Switch hero</button>
      </div>
    </div>
  );
};

// --- painel do professor ----------------------------------------------------------------

const Slider: React.FC<{ label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }> = ({ label, value, onChange, min = 0, max = 1, step = 0.05 }) => (
  <label className="flex items-center gap-3 text-sm font-semibold"><span className="w-28 shrink-0">{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className="flex-1 accent-teal-500" /><span className="w-10 text-right tabular-nums">{Math.round(value * 100)}</span></label>
);

const TeacherPanel: React.FC<{
  settings: Settings; setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  profile: KidsProfile; setProfile: React.Dispatch<React.SetStateAction<KidsProfile | null>>;
  plan: LessonPlan; stepIndex: number; mode: 'focused' | 'mixed';
  onClose: () => void; onTestName: () => void; onQuick: () => void; onSkip: () => void; onBack: () => void;
  onRebuild: (level: KidsLevel, mode: 'focused' | 'mixed', objectives: SkillId[], topics: TopicId[]) => void; onDelete: () => void;
}> = ({ settings, setSettings, profile, setProfile, plan, stepIndex, mode, onClose, onTestName, onQuick, onSkip, onBack, onRebuild, onDelete }) => {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(englishVoices);
  const [level, setLevel] = useState<KidsLevel>(plan.level);
  const [objectives, setObjectives] = useState<SkillId[]>(profile.objectives);
  const [lessonMode, setLessonMode] = useState(mode);
  const [topics, setTopics] = useState<TopicId[]>(settings.topics);
  const savedMixer = useRef<Mixer | null>(null);
  useEffect(() => {
    if (!speechAvailable()) return;
    const update = () => setVoices(englishVoices());
    window.speechSynthesis.addEventListener('voiceschanged', update);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', update);
  }, []);
  const setMixer = (patch: Partial<Mixer>) => setSettings(s => ({ ...s, mixer: { ...s.mixer, ...patch } }));
  const toggleConversation = () => setSettings(s => {
    if (!s.conversation) { savedMixer.current = s.mixer; return { ...s, conversation: true, mixer: CONVERSATION_MIXER }; }
    return { ...s, conversation: false, mixer: savedMixer.current ?? DEFAULT_MIXER };
  });
  const changed = level !== plan.level || lessonMode !== mode || objectives.join() !== profile.objectives.join() || topics.join() !== settings.topics.join();
  const stageTopics = topicsForStage(stageOfLevel(level));
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" role="dialog" aria-label="Teacher panel" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto bg-white p-5 text-slate-900 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-black">🧑‍🏫 Teacher panel</h2><button type="button" onClick={onClose} className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold">Close</button></div>

        <section className="space-y-2">
          <button type="button" onClick={onQuick} className="w-full rounded-2xl bg-amber-300 px-4 py-3 text-lg font-black">⚡ QUICK ENGAGEMENT CHALLENGE</button>
          <div className="flex gap-2"><button type="button" onClick={onBack} disabled={stepIndex <= 1} className="flex-1 rounded-xl bg-slate-100 px-3 py-2 font-bold disabled:opacity-40">◀ Previous step</button><button type="button" onClick={onSkip} className="flex-1 rounded-xl bg-slate-100 px-3 py-2 font-bold">Skip step ▶</button></div>
          <p className="text-xs text-slate-500">Step {stepIndex + 1} of {plan.steps.length}: {plan.steps[stepIndex]?.title}</p>
        </section>

        <section className="mt-5 space-y-2 border-t pt-4">
          <h3 className="font-black">Conversation & language</h3>
          <label className="flex items-center justify-between gap-2 font-semibold"><span>🎧 Conversation mode <span className="block text-xs font-normal text-slate-500">Mutes music and lowers game sounds while you talk on Meet. The game does not detect Meet audio.</span></span><input type="checkbox" checked={settings.conversation} onChange={toggleConversation} className="h-6 w-6 accent-teal-600" /></label>
          <label className="flex items-center justify-between gap-2 font-semibold"><span>🐺 Student plays alone <span className="block text-xs font-normal text-slate-500">Wheel of Questions: when it is the student’s turn to ask, WISE answers (ready answers of the level). Turn off to play with you.</span></span><input type="checkbox" checked={settings.solo} onChange={e => setSettings(s => ({ ...s, solo: e.target.checked }))} className="h-6 w-6 accent-teal-600" /></label>
          <label className="flex items-center justify-between gap-2 font-semibold"><span>🇧🇷 Portuguese support</span><input type="checkbox" checked={settings.pt} onChange={e => setSettings(s => ({ ...s, pt: e.target.checked }))} className="h-6 w-6 accent-teal-600" /></label>
          <label className="flex items-center justify-between gap-2 font-semibold"><span>⌨️ Typing in spell activities</span>
            <select value={settings.typing === null ? 'auto' : settings.typing ? 'on' : 'off'} onChange={e => setSettings(s => ({ ...s, typing: e.target.value === 'auto' ? null : e.target.value === 'on' }))} className="rounded-lg border px-2 py-1"><option value="auto">Auto (level 3+)</option><option value="on">On</option><option value="off">Word bank only</option></select>
          </label>
        </section>

        <section className="mt-5 space-y-2 border-t pt-4">
          <h3 className="font-black">Volumes</h3>
          <Slider label="🎵 Music" value={settings.mixer.music} onChange={v => setMixer({ music: v })} />
          <Slider label="✨ Effects" value={settings.mixer.sfx} onChange={v => setMixer({ sfx: v })} />
          <Slider label="🐺 Voices" value={settings.mixer.voice} onChange={v => setMixer({ voice: v })} />
          <Slider label="👂 Listening" value={settings.mixer.listening} onChange={v => setMixer({ listening: v })} />
        </section>

        <section className="mt-5 space-y-2 border-t pt-4">
          <h3 className="font-black">Voice</h3>
          {speechAvailable() ? (
            <>
              <select value={settings.voice.voiceURI ?? ''} onChange={e => setSettings(s => ({ ...s, voice: { ...s.voice, voiceURI: e.target.value || null } }))} className="w-full rounded-lg border px-2 py-2">
                <option value="">Automatic English voice</option>
                {voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
              </select>
              <Slider label="Speech rate" value={settings.voice.rate} min={0.5} max={1.3} onChange={v => setSettings(s => ({ ...s, voice: { ...s.voice, rate: v } }))} />
            </>
          ) : <p className="text-sm text-amber-700">This browser has no speech voices. Subtitles stay on screen.</p>}
          <label className="block text-sm font-semibold">Name pronunciation (how the voice says “{profile.name}”)
            <input value={profile.spokenName} onChange={e => setProfile(p => p && { ...p, spokenName: e.target.value.slice(0, 30) })} placeholder={`e.g. ${profile.name === 'Davi' ? 'Dah-vee' : 'Dah-nee-el'}`} className="mt-1 w-full rounded-lg border px-2 py-2" />
          </label>
          <button type="button" onClick={onTestName} className="rounded-lg bg-teal-100 px-3 py-1.5 text-sm font-bold text-teal-900">🔊 Test the name</button>
        </section>

        <section className="mt-5 space-y-2 border-t pt-4">
          <h3 className="font-black">Lesson</h3>
          {(['A1', 'A2'] as KidsStage[]).map(stage => (
            <div key={stage} className="flex items-center gap-2">
              <span className="w-10 text-sm font-black text-slate-700">{stage}</span>
              <div className="grid flex-1 grid-cols-3 gap-1">{STAGE_LEVELS[stage].map(l => <button key={l} type="button" onClick={() => { const keep = stageOfLevel(l) === stageOfLevel(level); setLevel(l); setObjectives([]); if (!keep) setTopics([]); }} className={`rounded-lg px-1 py-2 text-sm font-black ${level === l ? 'bg-violet-600 text-white' : 'bg-slate-100'}`}>Stage {stageStep(l)}</button>)}</div>
            </div>
          ))}
          <p className="text-xs text-slate-600">{LEVELS[level].name} · {LEVELS[level].namePt} · book stage {levelLabel(level)} (internal stage, not a CEFR certificate)</p>
          <p className="text-sm font-semibold">Book topics <span className="font-normal text-slate-500">(empty = the whole level)</span></p>
          <div className="flex flex-wrap gap-1">{stageTopics.map(t => <button key={t.id} type="button" onClick={() => setTopics(o => o.includes(t.id) ? o.filter(x => x !== t.id) : [...o, t.id])} className={`rounded-full px-3 py-1 text-xs font-bold ${topics.includes(t.id) ? 'bg-amber-500 text-white' : 'bg-slate-100'}`}>{t.emoji} {t.en}</button>)}</div>
          {suggestNextLevel(plan.level, profile.records) && <p className="rounded-lg bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-900">Most skills of this level are developing or mastered — consider level {Math.min(5, plan.level + 1)}.</p>}
          <div className="flex gap-2">{(['focused', 'mixed'] as const).map(m => <button key={m} type="button" onClick={() => setLessonMode(m)} className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-bold ${lessonMode === m ? 'bg-slate-900 text-white' : 'bg-slate-100'}`}>{m === 'focused' ? 'Focused lesson' : 'Mixed review'}</button>)}</div>
          <p className="text-sm font-semibold">Learning objectives</p>
          <div className="flex flex-wrap gap-1">{LEVELS[level].skills.filter(s => s !== 'speaking' && s !== 'listening').map(s => <button key={s} type="button" onClick={() => setObjectives(o => o.includes(s) ? o.filter(x => x !== s) : [...o, s])} className={`rounded-full px-3 py-1 text-xs font-bold ${objectives.includes(s) ? 'bg-teal-600 text-white' : 'bg-slate-100'}`}>{SKILL_LABELS[s].en}</button>)}</div>
          <button type="button" disabled={!changed} onClick={() => onRebuild(level, lessonMode, objectives, topics.filter(t => stageTopics.some(x => x.id === t)))} className="w-full rounded-xl bg-violet-600 px-3 py-2 font-black text-white disabled:opacity-40">Build a new lesson with these settings</button>
        </section>

        <section className="mt-5 space-y-1 border-t pt-4">
          <h3 className="font-black">Progress of {profile.name || 'this student'}</h3>
          <p className="text-xs text-slate-500">{profile.lessons} lessons · {profile.crystals} crystals · saved on this device only</p>
          {(Object.keys(SKILL_LABELS) as SkillId[]).map(s => {
            const st = skillState(profile.records[s]);
            if (st === 'not_introduced') return null;
            return <div key={s} className="flex items-center justify-between text-sm"><span>{SKILL_LABELS[s].en}</span><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${st === 'mastered' ? 'bg-emerald-100 text-emerald-800' : st === 'review' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100'}`}>{STATE_LABELS[st].en}</span></div>;
          })}
        </section>

        <section className="mt-5 border-t pt-4">
          <button type="button" onClick={() => { if (window.confirm(`Delete ${profile.name || 'this'} profile from this device?`)) onDelete(); }} className="text-sm font-bold text-rose-600 underline">Delete this profile from the device</button>
        </section>
      </div>
    </div>
  );
};

export default IzolveKids;
