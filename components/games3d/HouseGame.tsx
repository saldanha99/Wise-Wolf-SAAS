// Casa do Wolfie — jogo (Kids). O mesmo estado serve o 3D e o modo leve (2D).

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import type { KidsLevel, SkillId } from '../../lib/kids/content';
import { supportFrom } from '../../lib/kids/mastery';
import type { KidsProfile } from '../../lib/kids/profile';
import {
  FURNITURE, HOUSE_END, HOUSE_HINT, HOUSE_INTRO, ROOMS, THINGS, buildHouseRounds, judgeHouseTap, roomById, spotById, thingsInScene,
  type HouseFeedback, type HouseRound, type HouseTap, type RoomId,
} from '../../lib/games3d/house';
import { finishGameSession, recordGameAnswer, stageLabel } from '../../lib/games3d/catalog';
import { loadVoiceManifest, playLine, preloadLines, stopGameVoice, type VoiceLine } from '../../lib/games3d/voice';
import { DPR, initialQuality, readDeviceHints, wants2D, type Quality } from '../../lib/games3d/perf';
import { Burst, Caption, EndScreen, Joystick, LightModeBanner, Loading3D, StartScreen, TopBar } from './ui';
import { newMoveInput, useKeyboard, type Pos2 } from './games3dInput';
import type { FloatingWord } from './HouseScene';

const Canvas = lazy(() => import('@react-three/fiber').then(m => ({ default: m.Canvas })));
const HouseScene = lazy(() => import('./HouseScene').then(m => ({ default: m.HouseScene })));

interface Props {
  player: KidsProfile | null;
  level: KidsLevel;
  onBack: () => void;
  onPlayerChange: (p: KidsProfile | null) => void;
}

type Phase = 'start' | 'play' | 'end';

const W = (text: string): VoiceLine => ({ text, voice: 'cedar' });

function targetPosition(round: HouseRound | undefined): [number, number, number] | null {
  if (!round) return null;
  if (round.kind === 'find') { const o = FURNITURE.find(f => f.id === round.objectId)!; return [o.pos[0], 0, o.pos[1]]; }
  if (round.kind === 'where') { const s = spotById(round.targetSpot); return [s.pos[0], 0, s.pos[1]]; }
  const [x0, x1, z0, z1] = roomById(round.roomId).bounds;
  return [(x0 + x1) / 2, 0, (z0 + z1) / 2];
}

export default function HouseGame({ player, level, onBack, onPlayerChange }: Props) {
  const hints = useMemo(readDeviceHints, []);
  const [mode, setMode] = useState<'3d' | '2d'>(() => (wants2D(window.location.search, hints) ? '2d' : '3d'));
  const [quality, setQuality] = useState<Quality>(() => initialQuality(hints));
  const [suggest2d, setSuggest2d] = useState(false);
  const [phase, setPhase] = useState<Phase>('start');
  const [seed, setSeed] = useState(() => `house-${Date.now()}`);
  const rounds = useMemo(() => buildHouseRounds(level, seed, 8), [level, seed]);
  const [idx, setIdx] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [feedback, setFeedback] = useState<HouseFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [earned, setEarned] = useState(0);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [learned, setLearned] = useState<Array<{ en: string; emoji: string }>>([]);
  const [burst, setBurst] = useState(false);
  const [tab2d, setTab2d] = useState<RoomId>('living_room');
  const [stats, setStats] = useState<{ fps: number; calls: number } | null>(null);
  const input = useRef(newMoveInput());
  const posRef = useRef<Pos2>({ x: 0, z: 0 });
  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); }, []);
  const token = useRef(0);
  const currentRoom = useRef<RoomId | null>('living_room');
  const profileRef = useRef(player);
  profileRef.current = player;
  useKeyboard(input);

  const round = rounds[idx] as HouseRound | undefined;
  const things = useMemo(() => thingsInScene(round), [round]);
  const showDebug = useMemo(() => new URLSearchParams(window.location.search).has('fps'), []);

  useEffect(() => {
    void loadVoiceManifest();
    return () => { token.current++; timers.current.forEach(t => window.clearTimeout(t)); stopGameVoice(); };
  }, []);
  useEffect(() => {
    if (round) preloadLines([round.prompt, ...(rounds[idx + 1] ? [rounds[idx + 1].prompt] : [])]);
  }, [round, rounds, idx]);

  const say = useCallback(async (...lines: VoiceLine[]) => {
    const my = ++token.current;
    for (const l of lines) {
      if (token.current !== my) return false;
      await playLine(l);
    }
    return token.current === my;
  }, []);

  const showWord = useCallback((text: string, at: [number, number], good: boolean, y = 1.9) => {
    const key = `${text}-${Date.now()}`;
    setWords(w => [...w.slice(-2), { key, text, position: [at[0], y, at[1]], good }]);
    later(() => setWords(w => w.filter(x => x.key !== key)), 2600);
  }, [later]);

  const start = () => {
    setPhase('play');
    setIdx(0); setAttempts(0); setUsedHint(false); setFeedback(null); setEarned(0); setLearned([]);
    // 1ª fala dentro do toque (iOS)
    void say(HOUSE_INTRO, rounds[0].prompt);
  };

  const next = useCallback(() => {
    setFeedback(null); setAttempts(0); setUsedHint(false); setBusy(false);
    if (idx + 1 >= rounds.length) {
      setPhase('end');
      onPlayerChange(finishGameSession(profileRef.current, 'house3d'));
      void say(HOUSE_END);
      return;
    }
    let n = idx + 1;
    // "Go to the kitchen" com a criança já na cozinha: pula para não travar
    const r = rounds[n];
    if (r.kind === 'room' && r.roomId === currentRoom.current) {
      if (n + 1 >= rounds.length) { setPhase('end'); onPlayerChange(finishGameSession(profileRef.current, 'house3d')); void say(HOUSE_END); return; }
      n += 1;
    }
    setIdx(n);
    void say(rounds[n].prompt);
  }, [idx, rounds, onPlayerChange, say]);

  const handle = useCallback((tap: HouseTap, at?: [number, number]) => {
    if (phase !== 'play' || !round || busy) return;
    const fb = judgeHouseTap(round, tap, idx);
    if (!fb) return;
    if (tap.type === 'object' && at) {
      const o = FURNITURE.find(f => f.id === tap.objectId)!;
      showWord(o.en, at, fb.correct);
    }
    if (tap.type === 'thing') {
      const s = spotById(tap.spotId);
      showWord(fb.correct ? THINGS[(round as Extract<HouseRound, { kind: 'where' }>).thing].en : `${s.prep}…`, s.pos, fb.correct, s.y + 1.2);
    }
    setFeedback(fb);
    if (!fb.correct) {
      setAttempts(a => a + 1);
      void say(fb.line);
      return;
    }
    setBusy(true);
    setBurst(true); later(() => setBurst(false), 700);
    const support = supportFrom(attempts + 1, usedHint, false);
    const skills: SkillId[] = Array.from(new Set<SkillId>([round.skill, 'listening']));
    const updated = recordGameAnswer(profileRef.current, { skills, correct: true, support, mechanic: 'house3d', sessionId: seed });
    if (updated) onPlayerChange(updated);
    if (support === 'independent') setEarned(e => e + 1);
    const word = round.kind === 'find' ? FURNITURE.find(f => f.id === round.objectId)! : null;
    if (word) setLearned(l => (l.some(x => x.en === word.en) ? l : [...l, { en: word.en, emoji: word.emoji }]));
    if (round.kind === 'where') {
      const t = THINGS[round.thing];
      const phrase = `${t.en} ${spotById(round.targetSpot).prep} the ${FURNITURE.find(f => f.id === spotById(round.targetSpot).ref)!.en}`;
      setLearned(l => (l.some(x => x.en === phrase) ? l : [...l, { en: phrase, emoji: t.emoji }]));
    }
    const tail = word ? [fb.line, W(word.en)] : [fb.line];
    void say(...tail).then(ok => { if (ok) later(next, 500); });
  }, [phase, round, busy, idx, attempts, usedHint, seed, onPlayerChange, next, say, showWord, later]);

  // pediu o cômodo e a criança entrou nele
  const onRoom = useCallback((r: RoomId) => {
    currentRoom.current = r;
    setTab2d(r);
    handle({ type: 'room', roomId: r });
  }, [handle]);

  // 3 erros: o alvo brilha sozinho (conta como dica)
  const autoHint = attempts >= 3;
  const hintPos = (usedHint || autoHint) && round ? targetPosition(round) : null;
  useEffect(() => { if (autoHint) setUsedHint(true); }, [autoHint]);

  const replay = () => { if (round) void say(round.prompt); };
  const hint = () => { setUsedHint(true); void say(HOUSE_HINT); };

  const levelText = stageLabel(level);
  const progress = phase === 'play' ? `${Math.min(idx + 1, rounds.length)}/${rounds.length}` : undefined;

  const caption = phase === 'play' && round ? (
    <Caption
      en={feedback ? feedback.line.text : round.prompt.text}
      pt={feedback ? feedback.pt : round.promptPt}
      tone={feedback ? (feedback.correct ? 'good' : 'retry') : 'neutral'}
      onReplay={replay}
      onHint={round.kind === 'room' ? undefined : hint}
      showPtDefault={!!feedback && !feedback.correct}
    />
  ) : null;

  return (
    <div className="fixed inset-0 overflow-hidden bg-sky-200">
      {mode === '3d' ? (
        <Suspense fallback={<Loading3D label="Abrindo a casa…" />}>
          <Canvas
            dpr={DPR[quality]}
            gl={{ antialias: quality === 'high', powerPreference: 'low-power' }}
            camera={{ fov: 50, position: [-3.5, 9, 9], near: 0.1, far: 80 }}
          >
            <HouseScene
              input={input}
              posRef={posRef}
              color={player?.color ?? '#3b82f6'}
              things={things}
              hint={hintPos}
              words={words}
              showRoomNames={level >= 2}
              paused={phase !== 'play'}
              onTapObject={(id, at) => handle({ type: 'object', objectId: id }, at)}
              onTapThing={spotId => handle({ type: 'thing', spotId })}
              onRoom={onRoom}
              quality={quality}
              onSample={showDebug ? (fps, calls) => setStats({ fps, calls }) : undefined}
              onPerf={d => { if (d === 'downgrade') setQuality('low'); else setSuggest2d(true); }}
            />
          </Canvas>
        </Suspense>
      ) : (
        <House2D
          round={round}
          tab={tab2d}
          onTab={r => { setTab2d(r); handle({ type: 'room', roomId: r }); }}
          onTap={handle}
          hint={usedHint || autoHint}
        />
      )}

      <TopBar title="Wolfie's House" crystals={player ? player.crystals : earned} onBack={onBack} progress={progress}
        extra={<button onClick={() => setMode(m => (m === '3d' ? '2d' : '3d'))} className="h-11 rounded-2xl bg-white/90 px-3 text-xs font-extrabold text-slate-700 shadow" aria-label="Trocar entre 3D e modo leve">{mode === '3d' ? '2D' : '3D'}</button>}
      />
      {caption}
      {mode === '3d' && phase === 'play' && <Joystick input={input} />}
      {suggest2d && mode === '3d' && <LightModeBanner onSwitch={() => { setMode('2d'); setSuggest2d(false); }} onDismiss={() => setSuggest2d(false)} />}
      {showDebug && stats && <div className="absolute bottom-2 right-2 z-50 rounded bg-black/70 px-2 py-1 font-mono text-xs text-white">{stats.fps} fps · {stats.calls} draws · {quality}</div>}
      <Burst show={burst} />

      {phase === 'start' && (
        <StartScreen title="Wolfie's House" subtitle="Ouça o Wolfie e ache as coisas da casa." art="🏠🐺" levelText={levelText} onStart={start}
          note={mode === '3d' ? 'Ligue o som. Toque no chão para andar (ou use o joystick) e toque nas coisas.' : 'Modo leve: toque nos cômodos e nas coisas.'} />
      )}
      {phase === 'end' && (
        <EndScreen title="You did it!" crystals={earned} onBack={onBack} onAgain={() => { setSeed(`house-${Date.now()}`); setPhase('start'); }}>
          {learned.length > 0 && (
            <div className="mt-4 text-left">
              <p className="mb-2 text-sm font-extrabold text-slate-600">Palavras de hoje — toque para ouvir</p>
              <div className="flex flex-wrap gap-2">
                {learned.map(w => (
                  <button key={w.en} onClick={() => void playLine(W(w.en))} className="flex h-11 items-center gap-1 rounded-2xl bg-violet-50 px-3 font-bold text-violet-800">
                    <span aria-hidden>{w.emoji}</span> {w.en} <Volume2 size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {!player && <p className="mt-3 text-xs text-slate-500">Crie um jogador na tela de jogos para guardar o progresso.</p>}
        </EndScreen>
      )}
    </div>
  );
}

/** Modo leve: cômodos em abas e as coisas em cartões grandes (mesma regra do 3D). */
function House2D({ round, tab, onTab, onTap, hint }: { round: HouseRound | undefined; tab: RoomId; onTab: (r: RoomId) => void; onTap: (t: HouseTap, at?: [number, number]) => void; hint: boolean }) {
  const things = thingsInScene(round);
  const target = round?.kind === 'find' ? round.objectId : round?.kind === 'where' ? round.targetSpot : null;
  const prepIcon: Record<string, string> = { on: '⬆️', under: '⬇️', in: '⭕', 'next to': '↔️' };
  const room = ROOMS.find(r => r.id === tab)!;
  return (
    <div className="absolute inset-0 overflow-y-auto bg-gradient-to-b from-sky-100 to-indigo-100 px-3 pb-6 pt-[17.5rem]">
      <div className="mx-auto grid max-w-md grid-cols-4 gap-2">
        {ROOMS.map(r => (
          <button key={r.id} onClick={() => onTab(r.id)} className={`h-14 rounded-2xl text-xs font-extrabold shadow ${r.id === tab ? 'bg-violet-600 text-white' : 'bg-white text-slate-700'}`}>
            {r.en}
          </button>
        ))}
      </div>
      <div className="mx-auto mt-3 grid max-w-md grid-cols-3 gap-2 rounded-3xl p-3" style={{ background: room.floor }}>
        {FURNITURE.filter(o => o.room === tab).map(o => (
          <button key={o.id} onClick={() => onTap({ type: 'object', objectId: o.id })}
            className={`flex aspect-square flex-col items-center justify-center rounded-2xl bg-white/90 text-4xl shadow ${hint && target === o.id ? 'ring-4 ring-amber-400 animate-pulse' : ''}`}
            aria-label={o.en}>
            <span aria-hidden>{o.emoji}</span>
          </button>
        ))}
        {things.filter(t => FURNITURE.find(f => f.id === t.spot.ref)?.room === tab).map(t => (
          <button key={t.spot.id} onClick={() => onTap({ type: 'thing', spotId: t.spot.id })}
            className={`flex aspect-square flex-col items-center justify-center rounded-2xl bg-amber-50 shadow ${hint && target === t.spot.id ? 'ring-4 ring-amber-400 animate-pulse' : ''}`}
            aria-label={`${THINGS[t.thing].en} ${t.spot.prep} ${t.spot.ref}`}>
            <span className="text-3xl" aria-hidden>{THINGS[t.thing].emoji}</span>
            <span className="text-lg" aria-hidden>{prepIcon[t.spot.prep]} {FURNITURE.find(f => f.id === t.spot.ref)!.emoji}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
