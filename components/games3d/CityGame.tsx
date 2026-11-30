// Missão na Cidade — jogo (Teens). Mesmo estado para o 3D e o modo leve (2D).

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, MapPin } from 'lucide-react';
import type { KidsLevel, SkillId } from '../../lib/kids/content';
import { supportFrom } from '../../lib/kids/mastery';
import type { KidsProfile } from '../../lib/kids/profile';
import { stageOfLevel } from '../../lib/kids/topics';
import {
  NPCS, goToLine, judgeCityAnswer, missionFor, notNowLine, npcLine, optionLine, placeById, shuffledOptions, type CityAnswer,
} from '../../lib/games3d/city';
import { finishGameSession, recordGameAnswer, stageLabel } from '../../lib/games3d/catalog';
import { loadVoiceManifest, playLine, preloadLines, stopGameVoice, type VoiceLine } from '../../lib/games3d/voice';
import { DPR, initialQuality, readDeviceHints, wants2D, type Quality } from '../../lib/games3d/perf';
import { Burst, EndScreen, Joystick, LightModeBanner, Loading3D, StartScreen, TopBar } from './ui';
import { newMoveInput, useKeyboard, type Pos2 } from './games3dInput';

const Canvas = lazy(() => import('@react-three/fiber').then(m => ({ default: m.Canvas })));
const CityScene = lazy(() => import('./CityScene').then(m => ({ default: m.CityScene })));

interface Props {
  player: KidsProfile | null;
  level: KidsLevel;
  onBack: () => void;
  onPlayerChange: (p: KidsProfile | null) => void;
}

type Phase = 'start' | 'walk' | 'talk' | 'end';

export default function CityGame({ player, level, onBack, onPlayerChange }: Props) {
  const hints = useMemo(readDeviceHints, []);
  const [mode, setMode] = useState<'3d' | '2d'>(() => (wants2D(window.location.search, hints) ? '2d' : '3d'));
  const [quality, setQuality] = useState<Quality>(() => initialQuality(hints));
  const [suggest2d, setSuggest2d] = useState(false);
  const mission = useMemo(() => missionFor(stageOfLevel(level)), [level]);
  const [phase, setPhase] = useState<Phase>('start');
  const [stepIdx, setStepIdx] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [answer, setAnswer] = useState<CityAnswer | null>(null);
  const [showPt, setShowPt] = useState(false);
  const [earned, setEarned] = useState(0);
  const [burst, setBurst] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [seed, setSeed] = useState(() => `city-${Date.now()}`);
  const [stats, setStats] = useState<{ fps: number; calls: number } | null>(null);
  const input = useRef(newMoveInput());
  const posRef = useRef<Pos2>({ x: 0, z: 0 });
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  const token = useRef(0);
  const profileRef = useRef(player);
  profileRef.current = player;
  useKeyboard(input);

  const step = mission.steps[stepIdx];
  const npcs = useMemo(() => mission.steps.map(s => ({ npcId: s.npc, place: placeById(s.place) })), [mission]);
  const options = useMemo(() => (step ? shuffledOptions(step, seed) : []), [step, seed]);
  const showDebug = useMemo(() => new URLSearchParams(window.location.search).has('fps'), []);

  useEffect(() => {
    void loadVoiceManifest();
    return () => { token.current++; timers.current.forEach(t => window.clearTimeout(t)); stopGameVoice(); };
  }, []);
  useEffect(() => { if (step) preloadLines([npcLine(step), ...step.options.map(optionLine)]); }, [step]);

  const say = useCallback(async (...lines: VoiceLine[]) => {
    const my = ++token.current;
    for (const l of lines) { if (token.current !== my) return false; await playLine(l); }
    return token.current === my;
  }, []);

  const start = () => {
    setPhase('walk'); setStepIdx(0); setAttempts(0); setAnswer(null); setEarned(0);
    void say({ text: mission.intro, voice: 'cedar' });
  };

  const openTalk = useCallback(() => {
    if (!step) return;
    setPhase('talk'); setAnswer(null); setShowPt(false);
    input.current.target = null; input.current.x = 0; input.current.z = 0;
    void say(npcLine(step));
  }, [step, say]);

  const onTapNpc = (npcId: string) => {
    if (phase !== 'walk' || !step) return;
    if (npcId === step.npc) {
      const p = placeById(step.place).npcPos;
      const near = Math.hypot(p[0] - posRef.current.x, p[1] - posRef.current.z) < 4.5;
      if (near || mode === '2d') { openTalk(); return; }
      input.current.target = { x: p[0], z: p[1] + 1.2 }; // anda até lá; a proximidade abre a conversa
      return;
    }
    const other = NPCS[npcId];
    setNotice(`${other.name} (${other.rolePt}) ainda não. Siga a seta amarela.`);
    void say(notNowLine(other.voice));
    later(() => setNotice(null), 2500);
  };

  const choose = (text: string) => {
    if (!step || answer?.correct) return;
    const res = judgeCityAnswer(step, text);
    setAnswer(res);
    if (!res.correct) {
      setAttempts(a => a + 1); setShowPt(true);
      void say(res.line);
      return;
    }
    setBurst(true); later(() => setBurst(false), 700);
    const support = supportFrom(attempts + 1, false, false);
    const skills: SkillId[] = Array.from(new Set<SkillId>([step.skill, 'listening']));
    const updated = recordGameAnswer(profileRef.current, { skills, correct: true, support, mechanic: 'city3d', sessionId: seed });
    if (updated) onPlayerChange(updated);
    if (support === 'independent') setEarned(e => e + 1);
    void say(res.line);
  };

  const continueAfter = () => {
    setAnswer(null); setAttempts(0); setShowPt(false);
    if (stepIdx + 1 >= mission.steps.length) {
      setPhase('end');
      onPlayerChange(finishGameSession(profileRef.current, `city3d-${mission.id}`));
      void say({ text: mission.outro, voice: 'cedar' });
      return;
    }
    setStepIdx(i => i + 1);
    setPhase('walk');
  };

  const npc = step ? NPCS[step.npc] : null;
  const progress = phase === 'walk' || phase === 'talk' ? `${stepIdx + 1}/${mission.steps.length}` : undefined;

  return (
    <div className="fixed inset-0 overflow-hidden bg-sky-200">
      {mode === '3d' ? (
        <Suspense fallback={<Loading3D label="Abrindo a cidade…" />}>
          <Canvas dpr={DPR[quality]} gl={{ antialias: quality === 'high', powerPreference: 'low-power' }} camera={{ fov: 50, position: [0, 12, 26], near: 0.1, far: 120 }}>
            <CityScene
              input={input} posRef={posRef} color={player?.color ?? '#8b5cf6'} npcs={npcs}
              targetNpc={phase === 'walk' && step ? step.npc : null} paused={phase !== 'walk'}
              onTapNpc={onTapNpc} onNearTarget={openTalk}
              quality={quality} onSample={showDebug ? (fps, calls) => setStats({ fps, calls }) : undefined}
              onPerf={d => { if (d === 'downgrade') setQuality('low'); else setSuggest2d(true); }}
            />
          </Canvas>
        </Suspense>
      ) : (
        <City2D stepPlace={step?.place} npcs={npcs} onTapNpc={onTapNpc} />
      )}

      <TopBar title={mission.title} crystals={player ? player.crystals : earned} onBack={onBack} progress={progress}
        extra={<button onClick={() => setMode(m => (m === '3d' ? '2d' : '3d'))} className="h-11 rounded-2xl bg-white/90 px-3 text-xs font-extrabold text-slate-700 shadow" aria-label="Trocar entre 3D e modo leve">{mode === '3d' ? '2D' : '3D'}</button>} />

      {phase === 'walk' && step && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-3xl bg-white/95 p-3 shadow-xl">
            <MapPin className="shrink-0 text-amber-500" size={22} />
            <p className="flex-1 text-sm font-extrabold text-slate-800">{step.goalPt}</p>
            <button onClick={() => void say(goToLine(step.place))} aria-label="Ouvir o objetivo em inglês" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600 text-white"><Volume2 size={20} /></button>
          </div>
        </div>
      )}
      {notice && <div className="absolute inset-x-3 top-36 z-30 mx-auto max-w-md rounded-2xl bg-slate-900/90 p-3 text-center text-sm font-semibold text-white">{notice}</div>}

      {phase === 'talk' && step && npc && (
        <div className="absolute inset-x-0 bottom-0 z-30 max-h-[78vh] overflow-y-auto rounded-t-[2rem] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl">
          <div className="mx-auto max-w-md">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full text-xl font-black text-white" style={{ background: npc.shirt === '#ffffff' ? '#0f766e' : npc.shirt }} aria-hidden>{npc.name.charAt(0)}</div>
              <div className="min-w-0 flex-1">
                <p className="font-black text-slate-900">{npc.name}</p>
                <p className="text-xs font-semibold text-slate-500">{npc.role} · {npc.rolePt}</p>
              </div>
              <button onClick={() => void say(answer ? answer.line : npcLine(step))} aria-label="Ouvir de novo" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600 text-white"><Volume2 size={20} /></button>
              <button onClick={() => setShowPt(s => !s)} aria-pressed={showPt} className={`h-11 rounded-2xl px-3 text-xs font-extrabold ${showPt ? 'bg-sky-600 text-white' : 'bg-sky-100 text-sky-800'}`}>PT</button>
            </div>
            <p className={`mt-3 rounded-2xl p-3 text-lg font-extrabold ${answer?.correct ? 'bg-emerald-50 text-emerald-900' : answer ? 'bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-900'}`} lang="en">
              “{answer ? answer.line.text : step.line}”
            </p>
            {showPt && <p className="mt-2 rounded-2xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900">{answer ? answer.pt : step.linePt}</p>}

            {answer?.correct ? (
              <button onClick={continueAfter} className="mt-4 h-14 w-full rounded-2xl bg-emerald-500 text-lg font-black text-white shadow">
                {stepIdx + 1 >= mission.steps.length ? 'Finish ✓' : 'Next place →'}
              </button>
            ) : (
              <div className="mt-4 space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Your answer — 🔊 para ouvir, toque na frase para responder</p>
                {options.map(o => (
                  <div key={o.text} className="flex items-stretch gap-2">
                    <button onClick={() => void say(optionLine(o))} aria-label={`Ouvir: ${o.text}`} className="flex w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700"><Volume2 size={18} /></button>
                    <button onClick={() => choose(o.text)} lang="en" className={`min-h-[3.25rem] flex-1 rounded-2xl border-2 px-3 py-2 text-left font-bold ${answer && !answer.correct && judgeCityAnswer(step, o.text).pt === answer.pt ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-800 active:bg-violet-50'}`}>
                      {o.text}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {mode === '3d' && phase === 'walk' && <Joystick input={input} />}
      {suggest2d && mode === '3d' && <LightModeBanner onSwitch={() => { setMode('2d'); setSuggest2d(false); }} onDismiss={() => setSuggest2d(false)} />}
      {showDebug && stats && <div className="absolute bottom-2 right-2 z-50 rounded bg-black/70 px-2 py-1 font-mono text-xs text-white">{stats.fps} fps · {stats.calls} draws · {quality}</div>}
      <Burst show={burst} />

      {phase === 'start' && (
        <StartScreen title={mission.title} subtitle={mission.introPt} art="🏙️" levelText={stageLabel(level)} onStart={start}
          note={mode === '3d' ? 'Ligue o som. Siga a seta amarela, chegue perto do morador e responda.' : 'Modo leve: toque no lugar indicado e responda.'} />
      )}
      {phase === 'end' && (
        <EndScreen title="Mission complete!" crystals={earned} onBack={onBack} onAgain={() => { setSeed(`city-${Date.now()}`); setPhase('start'); }}>
          <p className="mt-3 text-sm font-semibold text-slate-600">{mission.outroPt}</p>
          <div className="mt-3 space-y-1 text-left">
            {mission.steps.map(s => (
              <button key={s.id} onClick={() => void playLine(optionLine(s.options[0]))} className="flex min-h-11 w-full items-center gap-2 rounded-2xl bg-violet-50 px-3 py-2 text-left text-sm font-bold text-violet-900">
                <Volume2 size={14} className="shrink-0" /> <span lang="en">{s.options[0].text}</span>
              </button>
            ))}
          </div>
          {!player && <p className="mt-3 text-xs text-slate-500">Crie um jogador na tela de jogos para guardar o progresso.</p>}
        </EndScreen>
      )}
    </div>
  );
}

/** Modo leve: mapa em cartões; o lugar da vez pisca. */
function City2D({ stepPlace, npcs, onTapNpc }: { stepPlace?: string; npcs: Array<{ npcId: string; place: ReturnType<typeof placeById> }>; onTapNpc: (id: string) => void }) {
  return (
    <div className="absolute inset-0 overflow-y-auto bg-gradient-to-b from-sky-100 to-emerald-100 px-3 pb-6 pt-36">
      <div className="mx-auto grid max-w-md grid-cols-2 gap-3">
        {npcs.map(({ npcId, place }) => {
          const npc = NPCS[npcId];
          const active = place.id === stepPlace;
          return (
            <button key={npcId} onClick={() => onTapNpc(npcId)} className={`rounded-3xl p-4 text-left shadow ${active ? 'bg-white ring-4 ring-amber-400 animate-pulse' : 'bg-white/70'}`}>
              <div className="h-3 w-12 rounded-full" style={{ background: place.roof }} />
              <p className="mt-2 text-lg font-black text-slate-900" lang="en">{place.en}</p>
              <p className="text-xs font-semibold text-slate-500">{npc.name} · {npc.rolePt}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
