// Shadow Sneak — stealth do iZolve Kids (/kids/sneak, sem login).
// Os botões são verbos em inglês; o guarda avisa em inglês o que vai fazer.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LEVELS, type KidsLevel } from '../../lib/kids/content';
import { supportFrom } from '../../lib/kids/mastery';
import { loadProfiles, saveProfile, withObservation, type KidsProfile } from '../../lib/kids/profile';
import { act, actionLabel, COVER, initialState, isSafe, roomsFor, starsFor, tick, verbsFor, wiseHint, type Action, type SneakState, type Tile } from '../../lib/kids/sneak';
import { DEFAULT_MIXER, KidsAudio, type Mixer } from '../../lib/kids/sound';
import { DEFAULT_VOICE, speak, type VoiceSettings } from '../../lib/kids/speech';
import { HeroAvatar, IzolveCrystal, KIDS_STYLES, WiseMascot } from './KidsArt';

const ICON: Record<string, string> = { sneak: '🐾', run: '🏃', wait: '⏸️', crouch: '🧎', stand: '🧍', hide: '🫥', jump: '🦘', pickup: '✋', open: '🚪' };
const KEY: Record<string, string> = { sneak: 's', run: 'r', wait: 'w', crouch: 'c', stand: 'u', hide: 'h', jump: 'j', pickup: 'p', open: 'o', behind: 'b', under: 'n', inside: 'i' };
const keyFor = (a: Action) => (a.prep ? KEY[a.prep] : KEY[a.verb]);

function readSettings(): { mixer: Mixer; voice: VoiceSettings } {
  try {
    const s = JSON.parse(localStorage.getItem('izolve.kids.settings.v1') ?? '{}') as { mixer?: Mixer; voice?: VoiceSettings };
    return { mixer: s.mixer ?? DEFAULT_MIXER, voice: s.voice ?? DEFAULT_VOICE };
  } catch { return { mixer: DEFAULT_MIXER, voice: DEFAULT_VOICE }; }
}

/** Grumble, o guarda: golem de pedra com lanterna (arte original). */
const Guard: React.FC<{ facingHero: boolean; alert: boolean }> = ({ facingHero, alert }) => (
  <svg viewBox="0 0 80 100" className={`h-full w-auto transition-transform duration-300 ${facingHero ? '' : '-scale-x-100'}`} aria-label={facingHero ? 'guard looking at you' : 'guard looking away'}>
    <ellipse cx="40" cy="96" rx="26" ry="4" fill="#00000055" />
    <rect x="18" y="40" width="44" height="50" rx="16" fill="#78716c" stroke="#44403c" strokeWidth="2" />
    <circle cx="40" cy="30" r="20" fill="#a8a29e" stroke="#44403c" strokeWidth="2" />
    <path d="M20 26 Q40 4 60 26 Z" fill="#57534e" />
    <rect x="22" y="26" width="36" height="5" rx="2" fill="#44403c" />
    <circle cx={facingHero ? 33 : 47} cy="34" r="4" fill={alert ? '#fde047' : '#1c1917'} />
    <circle cx={facingHero ? 45 : 59} cy="34" r="3" fill={alert ? '#fde047' : '#1c1917'} opacity=".9" />
    <path d={alert ? 'M32 44 Q38 40 44 44' : 'M32 43 Q38 46 44 43'} stroke="#1c1917" strokeWidth="2.5" fill="none" />
    <line x1="14" y1="52" x2="6" y2="70" stroke="#57534e" strokeWidth="6" strokeLinecap="round" />
    <rect x="0" y="68" width="14" height="16" rx="3" fill="#facc15" stroke="#a16207" strokeWidth="2" className={facingHero ? 'kids-glow' : ''} />
  </svg>
);

const TileView: React.FC<{ tile: Tile; doorOpen: boolean; hasKey: boolean }> = ({ tile, doorOpen, hasKey }) => {
  const big = 'text-3xl sm:text-4xl';
  switch (tile.kind) {
    case 'cover':
      if (tile.cover === 'table') return (
        <svg viewBox="0 0 60 40" className="h-9 w-14 sm:h-11 sm:w-16" aria-label="table"><rect x="2" y="6" width="56" height="7" rx="2" fill="#a16207" stroke="#713f12" /><rect x="7" y="13" width="5" height="26" fill="#854d0e" /><rect x="48" y="13" width="5" height="26" fill="#854d0e" /><rect x="14" y="2" width="10" height="5" rx="1" fill="#e2e8f0" /></svg>
      );
      return <span className={big}>{COVER[tile.cover].emoji}</span>;
    case 'wall': return <span className="mb-0 block h-7 w-full rounded-t-md bg-[repeating-linear-gradient(90deg,#57534e_0_14px,#44403c_14px_16px)] sm:h-9" aria-label="low wall" />;
    case 'noise': return <span className="text-xl" aria-label="squeaky floor">〰️</span>;
    case 'key': return hasKey ? null : <span className={`${big} kids-bounce`}>🗝️</span>;
    case 'door': return <span className={big}>{doorOpen ? '🚪' : '🔒'}</span>;
    case 'lantern': return <span className="text-2xl">🏮</span>;
    case 'goal': return <span className="kids-glow inline-block rounded-full"><IzolveCrystal size={40} /></span>;
    default: return null;
  }
};

const ShadowSneak: React.FC = () => {
  const audio = useMemo(() => new KidsAudio(), []);
  const settings = useMemo(readSettings, []);
  const [profile, setProfile] = useState<KidsProfile | null>(() => loadProfiles()[0] ?? null);
  const [level, setLevel] = useState<KidsLevel>(() => {
    const n = Number(new URLSearchParams(window.location.search).get('nivel'));
    return n >= 1 && n <= 5 ? (n as KidsLevel) : (loadProfiles()[0]?.level ?? 1);
  });
  const [phase, setPhase] = useState<'start' | 'play' | 'roomWon' | 'end'>('start');
  const [roomIndex, setRoomIndex] = useState(0);
  const [state, setState] = useState<SneakState>(() => initialState(1));
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pt, setPt] = useState(false);
  const [stars, setStars] = useState<number[]>([]);
  const rooms = useMemo(() => roomsFor(level), [level]);
  const room = rooms[roomIndex];
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => { document.title = 'Shadow Sneak — iZolve Kids'; }, []);
  useEffect(() => { audio.setMixer(muted ? { music: 0, sfx: 0, voice: 0, listening: 0 } : { ...settings.mixer, music: settings.mixer.music * 0.6 }); }, [muted, audio, settings.mixer]);
  useEffect(() => () => audio.stopMusic(), [audio]);
  useEffect(() => { if (profile?.name) saveProfile(profile); }, [profile]);

  const say = useCallback((text: string) => {
    if (muted || !text) return;
    audio.duck(true);
    void speak(text, settings.voice, settings.mixer.voice).then(() => audio.duck(false));
  }, [muted, audio, settings]);

  /** Sons e falas de cada mudança de estado. */
  const react = useCallback((prev: SneakState, next: SneakState) => {
    switch (next.event) {
      case 'phase':
        if (next.phase === 'warning') { audio.play('flip'); say(next.say?.en ?? ''); }
        if (next.phase === 'looking') audio.play('spell');
        if (next.phase === 'away' && prev.phase === 'looking') { audio.play('match'); say(next.say?.en ?? ''); }
        break;
      case 'caught': audio.play('gentle'); say(next.say?.en ?? ''); break;
      case 'noise': audio.play('wheelStop'); say(next.say?.en ?? ''); break;
      case 'hide': audio.play('move'); if (next.say) say(next.say.en); break;
      case 'key': audio.play('coin'); say(next.say?.en ?? ''); break;
      case 'door': audio.play('chest'); say(next.say?.en ?? ''); break;
      case 'move': audio.play('click'); break;
      case 'nope': say(next.say?.en ?? ''); break;
      case 'win': audio.play('victory'); say(next.say?.en ?? ''); break;
      default: break;
    }
    // Níveis 1–2: quando o guarda avisa, o WISE sussurra o verbo certo.
    if (next.phase === 'warning' && prev.phase === 'away' && room.level <= 2) {
      const h = wiseHint(room, next);
      if (h && h.verb !== 'wait') window.setTimeout(() => say(`${actionLabel(h)}!`), 1100);
    }
  }, [audio, say, room]);

  // Relógio do guarda.
  useEffect(() => {
    if (phase !== 'play' || paused) return;
    const t = window.setInterval(() => {
      const prev = stateRef.current;
      const next = tick(room, prev, 0.1, Math.floor(Math.random() * 3));
      if (next.event) react(prev, next);
      setState(next);
    }, 100);
    return () => window.clearInterval(t);
  }, [phase, paused, room, react]);

  const finishRoom = useCallback((s: SneakState) => {
    const st = starsFor(s.caught);
    setStars(list => [...list, st]);
    setProfile(p => {
      if (!p) return p;
      const obs = { at: Date.now(), correct: s.caught === 0, support: supportFrom(s.caught + 1, false, false), mechanic: 'sneak', lessonId: `sneak-${new Date().toISOString().slice(0, 10)}` };
      const withListening = withObservation(p, 'listening', obs);
      return level >= 4 ? withObservation(withListening, 'vocabulary', obs) : withListening;
    });
    setPhase('roomWon');
  }, [level]);

  const doAction = useCallback((a: Action) => {
    if (phase !== 'play' || paused) return;
    const prev = stateRef.current;
    const next = act(room, prev, a);
    react(prev, next);
    setState(next);
    if (next.won) window.setTimeout(() => finishRoom(next), 900);
  }, [phase, paused, room, react, finishRoom]);

  const verbs = verbsFor(level);
  useEffect(() => {
    if (phase !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const a = verbs.find(v => keyFor(v) === e.key.toLowerCase());
      if (a) { e.preventDefault(); doAction(a); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, verbs, doAction]);

  const startRoom = (i: number) => {
    setRoomIndex(i);
    setState({ ...initialState(level), say: { who: 'wise', en: i === 0 ? 'Shh! Get the crystal. Don’t let the guard see you!' : 'Next room. Be careful!', pt: 'Chegue ao cristal sem o guarda ver.' } });
    setPhase('play');
    window.setTimeout(() => say(i === 0 ? `Shh! ${profile?.name ? `${profile.name}, get` : 'Get'} the crystal. Don’t let the guard see you!` : 'Next room. Be careful!'), 200);
  };

  const start = () => {
    audio.unlock(); audio.startMusic(); audio.play('portal');
    setStars([]);
    startRoom(0);
  };

  const next = () => {
    if (roomIndex + 1 < rooms.length) { startRoom(roomIndex + 1); return; }
    const crystals = stars.reduce((a, b) => a + b, 0);
    setProfile(p => p && { ...p, crystals: p.crystals + crystals, lastPlayedAt: Date.now() });
    setPhase('end');
    say(`Mission complete${profile?.name ? `, ${profile.name}` : ''}! You are a shadow master!`);
  };

  // Câmera: mostra uma janela de salas em volta do herói (cabe no celular).
  const n = room.tiles.length;
  const view = Math.min(n, 10);
  const offset = Math.max(0, Math.min(n - view, state.pos - 3));
  const tileW = 100 / view;
  const hint = wiseHint(room, state);
  const looking = state.phase === 'looking';
  const warning = state.phase === 'warning';
  const unsafeNow = !isSafe(room, state) && state.phase !== 'away';

  return (
    <div className="relative min-h-dvh overflow-hidden bg-gradient-to-b from-slate-950 via-indigo-950 to-slate-900 text-white">
      <style>{KIDS_STYLES}</style>
      {Array.from({ length: 30 }).map((_, i) => <span key={i} className="kids-twinkle absolute h-1 w-1 rounded-full bg-white" style={{ left: `${(i * 37) % 100}%`, top: `${(i * 23) % 40}%`, animationDelay: `${i * 0.2}s` }} />)}

      {phase === 'start' && (
        <main className="relative mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center gap-5 p-6 text-center">
          <h1 className="text-5xl font-black tracking-tight drop-shadow sm:text-6xl">🌙 Shadow <span className="text-violet-300">Sneak</span></h1>
          <div className="flex items-end gap-6"><WiseMascot mood="curious" size={120} /><div className="h-28"><Guard facingHero={false} alert={false} /></div></div>
          <p className="max-w-md text-lg font-bold text-white/85">Sneak past Grumble the guard and get the crystal. Listen to him — he tells you what he is going to do!</p>
          <div className="flex flex-wrap justify-center gap-2 text-sm">{verbsFor(level).map(v => <span key={actionLabel(v)} className="rounded-full bg-white/10 px-3 py-1 font-bold">{ICON[v.verb]} {actionLabel(v)}</span>)}</div>
          <div>
            <p className="mb-2 text-sm font-black uppercase tracking-widest text-violet-300">Level</p>
            <div className="flex flex-wrap justify-center gap-2">
              {([1, 2, 3, 4, 5] as KidsLevel[]).map(l => <button key={l} type="button" onClick={() => setLevel(l)} className={`min-h-[48px] rounded-2xl px-4 font-black ${level === l ? 'bg-violet-500 text-white' : 'bg-white/15'}`}>{l}</button>)}
            </div>
            <p className="mt-2 text-xs text-white/70">{LEVELS[level].name} · {level === 1 ? 'sneak, wait, hide (WISE helps)' : level === 2 ? '+ run, crouch' : level === 3 ? '+ jump, no help from WISE' : level === 4 ? 'hide behind / under / inside' : '+ pick up the key, open the door'}</p>
          </div>
          <button type="button" onClick={start} className="kids-glow min-h-[64px] rounded-3xl border-b-4 border-violet-800 bg-violet-500 px-10 text-2xl font-black shadow-xl">Start the mission ▶</button>
          <p className="text-xs text-white/50">Keyboard: the first letter of each word (S = sneak, H = hide…)</p>
          <a href="/kids" className="text-sm font-bold text-violet-200 underline">← Back to iZolve Kids</a>
        </main>
      )}

      {(phase === 'play' || phase === 'roomWon') && (
        <>
          <header className="relative z-10 flex flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
            <span className="rounded-2xl bg-white/10 px-3 py-1.5 font-black">🌙 Room {roomIndex + 1} / {rooms.length}</span>
            <span className="rounded-2xl bg-white/10 px-3 py-1.5 text-sm font-bold">👀 caught {state.caught}</span>
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setPt(v => !v)} className={`min-h-[40px] rounded-xl px-3 text-sm font-bold ${pt ? 'bg-emerald-500' : 'bg-white/10'}`} title="Ajuda em português">🇧🇷</button>
              <button type="button" onClick={() => setPaused(p => !p)} className="min-h-[40px] rounded-xl bg-white/10 px-3 font-bold" aria-label="Pause">{paused ? '▶' : '⏸'}</button>
              <button type="button" onClick={() => setMuted(m => !m)} className="min-h-[40px] rounded-xl bg-white/10 px-3 font-bold" aria-label={muted ? 'Sound on' : 'Sound off'}>{muted ? '🔇' : '🔊'}</button>
            </span>
          </header>

          <main className="relative z-10 mx-auto max-w-5xl px-3 pb-6 sm:px-6">
            {/* fala da vez */}
            <div className={`mb-3 min-h-[64px] rounded-2xl px-4 py-3 text-lg font-extrabold shadow-lg sm:text-xl ${state.say?.who === 'guard' ? 'bg-amber-200 text-amber-950' : state.say?.who === 'hero' ? 'bg-sky-200 text-sky-950' : 'bg-white text-slate-900'}`} aria-live="polite">
              {state.say ? <>{state.say.who === 'guard' ? '🗿 Grumble: ' : state.say.who === 'hero' ? '🙂 ' : '🐺 WISE: '}{state.say.en}</> : <span className="text-slate-500">🐺 Sneak to the crystal… and listen to the guard!</span>}
              {pt && state.say && <p className="mt-1 text-sm font-semibold opacity-80">🇧🇷 {state.say.pt}</p>}
            </div>

            {/* corredor */}
            <div className={`relative overflow-hidden rounded-3xl border-4 transition-colors duration-500 ${looking ? 'border-amber-300' : warning ? 'border-amber-500/60' : 'border-indigo-800'}`}>
              <div className="relative h-56 bg-gradient-to-b from-indigo-900 to-slate-800 sm:h-64">
                {/* janelas do castelo */}
                <div className="absolute inset-x-0 top-4 flex justify-around opacity-40">{[0, 1, 2, 3].map(i => <span key={i} className="h-12 w-8 rounded-t-full bg-indigo-400/40" />)}</div>
                <div className="absolute inset-y-0 left-0 right-16 overflow-hidden sm:right-24">
                <div className="absolute inset-0 transition-transform duration-500" style={{ width: `${(n / view) * 100}%`, transform: `translateX(-${(offset / n) * 100}%)` }}>
                  {room.tiles.map((t, i) => (
                    <div key={i} className="absolute bottom-10 flex h-24 items-end justify-center" style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%` }}>
                      <TileView tile={t} doorOpen={state.doorOpen} hasKey={state.hasKey} />
                    </div>
                  ))}
                  {/* herói */}
                  <div className="absolute bottom-10 flex justify-center transition-all duration-300" style={{ left: `${(state.pos / n) * 100}%`, width: `${100 / n}%`, zIndex: state.posture === 'hidden' ? 0 : 5 }}>
                    <div className={`origin-bottom transition-transform ${state.posture === 'crouch' ? 'scale-y-[.62]' : ''} ${state.posture === 'hidden' ? 'opacity-35' : ''} ${state.event === 'caught' ? 'kids-wobble' : ''}`}>
                      <HeroAvatar avatar={profile?.avatar ?? 'ranger'} color={profile?.color ?? '#8b5cf6'} size={44} />
                    </div>
                  </div>
                </div>
                </div>
                {/* chão */}
                <div className="absolute inset-x-0 bottom-0 -z-0 h-10 bg-[repeating-linear-gradient(90deg,#334155_0_38px,#1e293b_38px_40px)]" />
                {/* guarda e luz da lanterna */}
                <div className="absolute bottom-10 right-1 h-24 sm:h-28"><Guard facingHero={looking} alert={warning || looking} /></div>
                {warning && <span className="kids-pop absolute bottom-36 right-8 text-4xl font-black text-amber-300 sm:bottom-40">!</span>}
                {looking && <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-amber-200/45 via-amber-200/20 to-transparent" />}
                {unsafeNow && !looking && <div className="pointer-events-none absolute inset-0 animate-pulse bg-rose-500/10" />}
                {paused && <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-3xl font-black">Paused ⏸</div>}
              </div>
              {/* fase do guarda */}
              <div className="h-2 bg-slate-800">
                <div className={`h-full transition-all duration-100 ${looking ? 'bg-amber-300' : warning ? 'bg-amber-500' : 'bg-emerald-400'}`} style={{ width: `${Math.min(100, (state.phaseLeft / (looking ? 2.8 : warning ? 2.6 : 10)) * 100)}%` }} />
              </div>
            </div>

            {/* verbos */}
            {phase === 'play' && (
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {verbs.map(v => {
                  const glow = hint && hint.verb === v.verb && (!hint.prep || hint.prep === v.prep);
                  return (
                    <button key={actionLabel(v)} type="button" onClick={() => doAction(v)} disabled={paused}
                      className={`flex min-h-[64px] flex-col items-center justify-center rounded-2xl border-b-4 px-1 font-black shadow-lg transition active:translate-y-0.5 ${glow ? 'kids-glow border-teal-700 bg-teal-300 text-slate-900' : 'border-indigo-950 bg-indigo-600 hover:bg-indigo-500'}`}>
                      <span className="text-2xl">{ICON[v.verb]}</span>
                      <span className="text-sm leading-tight sm:text-base">{actionLabel(v)}</span>
                      <span className="hidden text-[10px] font-bold opacity-60 sm:block">[{keyFor(v).toUpperCase()}]</span>
                    </button>
                  );
                })}
              </div>
            )}

            {phase === 'roomWon' && (
              <div className="kids-pop mt-4 rounded-3xl bg-white/10 p-5 text-center backdrop-blur">
                <p className="text-3xl font-black">💎 Crystal found!</p>
                <p className="mt-1 text-3xl">{'⭐'.repeat(stars[stars.length - 1] ?? 1)}</p>
                <p className="text-sm text-white/70">{state.caught === 0 ? 'The guard never saw you!' : `The guard saw you ${state.caught} time${state.caught > 1 ? 's' : ''}.`}</p>
                <button type="button" onClick={next} className="mt-4 min-h-[56px] rounded-2xl bg-violet-500 px-8 text-xl font-black">{roomIndex + 1 < rooms.length ? 'Next room ➜' : 'Finish the mission 🏁'}</button>
              </div>
            )}
          </main>
        </>
      )}

      {phase === 'end' && (
        <main className="relative mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
          <WiseMascot mood="celebrating" size={140} />
          <h2 className="text-4xl font-black">Mission complete{profile?.name ? `, ${profile.name}` : ''}!</h2>
          <p className="text-3xl">{stars.map((s, i) => <span key={i} className="mx-1">{'⭐'.repeat(s)}</span>)}</p>
          {profile?.name && <p className="flex items-center gap-1 font-bold">+{stars.reduce((a, b) => a + b, 0)} <IzolveCrystal size={22} /> for {profile.name}</p>}
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => setPhase('start')} className="min-h-[56px] rounded-2xl bg-violet-500 px-6 text-xl font-black">Play again ▶</button>
            <a href="/kids" className="flex min-h-[56px] items-center rounded-2xl bg-white/15 px-6 text-xl font-bold">iZolve Kids</a>
          </div>
        </main>
      )}
    </div>
  );
};

export default ShadowSneak;
