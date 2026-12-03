// Hello, Lanterns! (/realms; nome em lib/realms/brand.ts). Single-player da 1ª entrega.
// Entrada: link pessoal do aluno (?t=), criado pela escola; sem senha.
// Modo professor (?mode=teacher): exige sessão de professor/direção no portal; não salva.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import RealmsLinkCard from './RealmsLinkCard';
import { GAME_NAME, GAME_TAGLINE, GAME_TITLE } from '../../lib/realms/brand';
import { colorName, ITEMS, MAP_H, MAP_W, MISSIONS, NPCS, SPOTS, QUICK_PHRASES, RECIPES, TILE, WISPLINGS, pluralOf, type ItemId, type MissionId, type NpcId, type Point, type WisplingId } from '../../lib/realms/data';
import { interact, objective, objectiveTarget, quickChat, talkTo, type Line, type Talk, type TalkEvent, type Choice } from '../../lib/realms/dialogs';
import { completeMission, craft, feed, findPath, MAX_HEARTS, newGame, parseSave, pet, setFlag, walkable, type GameState } from '../../lib/realms/state';
import { DEFAULT_MIXER, KidsAudio } from '../../lib/kids/sound';
import { DEFAULT_VOICE, speak, type VoiceSettings } from '../../lib/kids/speech';
import { CharacterCreator } from './CharacterCreator';
import { useRealmsMultiplayer } from './useRealmsMultiplayer';
import { createSaveQueue } from '../../lib/realms/saveQueue';
import { MissionActivity } from './MissionActivity';
import { PASS_IMAGE } from '../../lib/realms/portraits';
import { M01 } from '../../lib/realms/missions/m01';
import { currentNpc, newProgress } from '../../lib/realms/missions/engine';
import { CAMPAIGN, activeMission, ensureStarted, finishMission, missionDef, pilotObjective, pilotOf, pilotRoute, pilotTarget, progressOf, withPilot, withProgress } from '../../lib/realms/missions/pilot';
import type { MissionDef, MissionKey, MissionProgress } from '../../lib/realms/missions/types';
import { REGIONS, chestsReady, keepsakes, opener, regionImage, regionOpen } from '../../lib/realms/missions/adventure';
import type { SubmitResult } from '../../lib/realms/missions/engine';
import { STONES, SHRINE } from '../../lib/realms/rooms';
import { drawGround, drawHero, drawMarker, drawNpc, drawObjectsRow, drawWispling, drawWolf } from './realmsArt';

type Mode = 'student' | 'teacher' | 'demo';
type Phase = 'loading' | 'locked' | 'create' | 'play';
type Dir = 'up' | 'down' | 'left' | 'right';

const BREAK_AFTER_S = 25 * 60;
const SPEED = 4.2; // tiles por segundo

interface Persistence {
  load(): Promise<{ ok: boolean; state: GameState | null; firstName: string; version: number; reason?: string }>;
  save(s: GameState, version: number): Promise<{ ok: boolean; version: number; reason?: string }>;
}

function tokenPersistence(token: string): Persistence {
  return {
    async load() {
      const { data, error } = await supabase.rpc('realm_session', { p_token: token });
      if (error || !data?.ok) return { ok: false, state: null, firstName: '', version: 0, reason: data?.reason ?? 'error' };
      return { ok: true, state: parseSave(data.save), firstName: String(data.first_name ?? ''), version: Number(data.version ?? 0) };
    },
    async save(s, version) {
      const { data, error } = await supabase.rpc('realm_save', { p_token: token, p_data: s, p_expected_version: version });
      if (error || !data?.ok) return { ok: false, version, reason: data?.reason ?? 'error' };
      return { ok: true, version: Number(data.version) };
    },
  };
}

const memoryPersistence: Persistence = { async load() { return { ok: true, state: null, firstName: 'Teacher', version: 0 }; }, async save(_s, v) { return { ok: true, version: v }; } };

const solidNpc = (x: number, y: number) => NPCS.some(n => n.pos.x === x && n.pos.y === y);

/** Estado inicial do modo professor para começar direto numa missão. */
function teacherStart(m: MissionId): GameState {
  const idx = MISSIONS.findIndex(x => x.id === m);
  let s = newGame('Explorer', { hair: 'short', hairColor: '#78350f', eyes: '#1e293b', skin: '#f1c9a5', outfit: '#0f766e', accessory: 'none', cls: 'explorer' }, 'lumi');
  s = { ...s, done: MISSIONS.slice(0, idx).map(x => x.id), wisplings: { lumi: { ...s.wisplings.lumi, found: true }, pebble: { ...s.wisplings.pebble, found: true, hearts: 2 }, sprout: { ...s.wisplings.sprout, found: true, hearts: 2 } } };
  // Missões em dados ficam concluídas: o modo professor das missões antigas não é interceptado (Revisor 02/12).
  for (const def of CAMPAIGN) s = withProgress(s, { ...newProgress(def.id), done: true, rewarded: true });
  const giver = NPCS.find(n => n.id === MISSIONS[idx].giver)!.pos;
  return { ...s, pos: { x: giver.x + 1, y: giver.y + 1 } };
}

/** Modo professor: o piloto M01 do começo, sem gravar nada no aluno. */
function teacherStartPilot(): GameState {
  const s = newGame('Sky', { hair: 'short', hairColor: '#78350f', eyes: '#1e293b', skin: '#f1c9a5', outfit: '#0f766e', accessory: 'none', cls: 'explorer' }, 'lumi');
  const rowan = NPCS.find(n => n.id === 'rowan')!.pos;
  return { ...s, pos: { x: rowan.x + 1, y: rowan.y + 1 } };
}

function teacherStartCampaign(mission: MissionDef): GameState {
  let state = teacherStartPilot();
  for (const previous of CAMPAIGN.slice(0, CAMPAIGN.indexOf(mission))) {
    state = finishMission(withProgress(state, { ...newProgress(previous.id), done: true }), previous.id).state;
  }
  const target = mission.at ? SPOTS[mission.at] : NPCS.find(npc => npc.id === mission.giver)!.pos;
  const adjacent = [
    { x: target.x, y: target.y + 1 },
    { x: target.x + 1, y: target.y },
    { x: target.x, y: target.y - 1 },
    { x: target.x - 1, y: target.y },
  ].find(({ x, y }) => walkable(state, x, y) && !solidNpc(x, y));
  return ensureStarted({ ...state, pos: adjacent ?? state.pos }, mission);
}

const RealmsGame: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const token = params.get('t') ?? (import.meta.env.DEV && /^dev-[a-z]{2,12}$/.test(params.get('dev') ?? '') ? params.get('dev')! : '');
  const mode: Mode = token ? 'student' : params.get('mode') === 'teacher' ? 'teacher' : import.meta.env.DEV && params.get('demo') === '1' ? 'demo' : 'student';
  const devToken = token.startsWith('dev-');
  const persistence = useMemo(() => (token && !devToken ? tokenPersistence(token) : memoryPersistence), [token, devToken]);
  const audio = useMemo(() => new KidsAudio(), []);

  const [phase, setPhase] = useState<Phase>('loading');
  const [lockReason, setLockReason] = useState('');
  const [firstName, setFirstName] = useState('');
  const [game, setGame] = useState<GameState | null>(null);
  const [talk, setTalk] = useState<{ lines: Line[]; index: number; choices?: Choice[] } | null>(null);
  const [panel, setPanel] = useState<'bag' | 'wisplings' | 'chat' | 'missions' | 'settings' | 'teacher' | 'together' | null>(null);
  const [mpRole, setMpRole] = useState<'map' | 'key' | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [breakTime, setBreakTime] = useState(false);
  const [paused, setPaused] = useState(false);
  const [voice, setVoice] = useState<VoiceSettings>(DEFAULT_VOICE);
  const [muted, setMuted] = useState(false);
  const [showArrow, setShowArrow] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'conflict' | 'error' | null>(null);
  const [isTeacher, setIsTeacher] = useState(false);

  const gameRef = useRef<GameState | null>(null);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const posRef = useRef<{ x: number; y: number }>({ x: 6, y: 8 });
  const dirRef = useRef<Dir>('down');
  const keysRef = useRef(new Set<string>());
  const padRef = useRef<Dir | null>(null);
  const pathRef = useRef<Point[]>([]);
  const pendingTargetRef = useRef<{ npc?: NpcId; tile?: Point } | null>(null);
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionStart = useRef(Date.now());
  const breakShown = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => { gameRef.current = game; }, [game]);
  const [activity, setActivity] = useState(false);
  /** Baú lateral aberto pelo mapa da aventura (fora da campanha); null = missão em jogo. */
  const [chestId, setChestId] = useState<MissionKey | null>(null);
  useEffect(() => { busyRef.current = !!talk || !!panel || breakTime || paused || activity; }, [talk, panel, breakTime, paused, activity]);
  useEffect(() => { document.title = GAME_TITLE; }, []);
  useEffect(() => { audio.setMixer(muted ? { music: 0, sfx: 0, voice: 0, listening: 0 } : DEFAULT_MIXER); }, [muted, audio]);
  useEffect(() => () => audio.stopMusic(), [audio]);

  const sayAloud = useCallback((text: string) => {
    if (muted) return;
    audio.duck(true);
    void speak(text.replace(/[✨🍎🫐🥚👓🔔🗝️♥]/gu, ''), voice, 1).then(() => audio.duck(false));
  }, [muted, audio, voice]);

  // --- carregar ---------------------------------------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      if (mode === 'teacher') {
        const { data: sess } = await supabase.auth.getSession();
        const uid = sess.session?.user.id;
        if (!uid) { if (alive) { setLockReason('teacher_login'); setPhase('locked'); } return; }
        const { data: prof } = await supabase.from('profiles').select('role').eq('id', uid).maybeSingle();
        const ok = ['TEACHER', 'SCHOOL_ADMIN', 'COORDINATOR', 'SUPER_ADMIN'].includes(String(prof?.role ?? ''));
        if (!alive) return;
        if (!ok) { setLockReason('teacher_login'); setPhase('locked'); return; }
        setIsTeacher(true);
        const s = teacherStartPilot();
        posRef.current = { ...s.pos };
        setGame(s); setPanel('teacher'); setPhase('play');
        return;
      }
      if (mode === 'demo' || devToken) { setFirstName(devToken ? token.slice(4) : 'Daniel'); setPhase('create'); return; }
      if (!token) { setLockReason('no_link'); setPhase('locked'); return; }
      const r = await persistence.load();
      if (!alive) return;
      if (!r.ok) { setLockReason(r.reason ?? 'error'); setPhase('locked'); return; }
      versionRef.current = r.version;
      setFirstName(r.firstName);
      if (r.state) { posRef.current = { ...r.state.pos }; setGame(r.state); setPhase('play'); }
      else setPhase('create');
    })();
    return () => { alive = false; };
  }, [mode, token, persistence]);

  // --- salvar -----------------------------------------------------------------
  // Um save por vez (lib/realms/saveQueue.ts, a mesma do jogo em produção desde 02/12): dois saves juntos davam
  // falso "aberto em outra janela".
  const conflictRef = useRef(false);
  const saveQueue = useMemo(() => createSaveQueue(async () => {
    const s = gameRef.current;
    if (!s) return false;
    dirtyRef.current = false;
    setSaveStatus('saving');
    const r = await persistence.save({ ...s, pos: { x: Math.round(posRef.current.x), y: Math.round(posRef.current.y) } }, versionRef.current);
    if (r.ok) { versionRef.current = r.version; setSaveStatus('saved'); return true; }
    if (r.reason === 'version_conflict') conflictRef.current = true;
    setSaveStatus(r.reason === 'version_conflict' ? 'conflict' : 'error');
    return false;
  }), [persistence]);
  /** Devolve true quando o estado atual ficou gravado. */
  const persist = useCallback(async (): Promise<boolean> => {
    if (mode !== 'student') return true;
    if (conflictRef.current) return false;
    return saveQueue.request();
  }, [mode, saveQueue]);

  useEffect(() => {
    if (phase !== 'play') return;
    const t = window.setInterval(() => {
      const s = gameRef.current;
      if (s) {
        const next = { ...s, playSeconds: s.playSeconds + 15 };
        gameRef.current = next; setGame(next); dirtyRef.current = true;
      }
      if (dirtyRef.current) void persist();
      if (!breakShown.current && Date.now() - sessionStart.current > BREAK_AFTER_S * 1000) { breakShown.current = true; setBreakTime(true); sayAloud('Time for a break?'); }
    }, 15000);
    const onHide = () => { if (document.visibilityState === 'hidden') void persist(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onHide); };
  }, [phase, persist, sayAloud]);

  // --- conversas -----------------------------------------------------------------
  const applyEvents = useCallback((events: TalkEvent[] = []) => {
    events.forEach(e => {
      if (e.kind === 'item') { audio.play('coin'); setToast(`${ITEMS[e.item].emoji} +${e.n} ${e.n === 1 ? e.item : pluralOf(e.item)}`); }
      if (e.kind === 'mission-start') { audio.play('portal'); setToast(`📜 New mission: ${MISSIONS.find(m => m.id === e.mission)!.title}`); }
      if (e.kind === 'mission-done') { audio.play('victory'); setToast(`🏆 Mission complete: ${MISSIONS.find(m => m.id === e.mission)!.title}`); }
      if (e.kind === 'wispling') { audio.play('achievement'); setToast(`✨ New Wispling: ${WISPLINGS[e.id].name}!`); }
      if (e.kind === 'activity') { setChestId(null); setActivity(true); }
    });
    if (events.length) { window.setTimeout(() => setToast(null), 3200); dirtyRef.current = true; void persist(); }
  }, [audio, persist]);

  const openTalk = useCallback((t: Talk) => {
    gameRef.current = t.state; setGame(t.state);
    if (!t.lines.length && !t.choices?.length) { applyEvents(t.events); return; }
    setTalk({ lines: t.lines, index: 0, choices: t.choices });
    if (t.lines[0]) sayAloud(t.lines[0].text);
    applyEvents(t.events);
  }, [applyEvents, sayAloud]);

  /** Voz de saída do piloto: devolve false quando não tocou (sem voz no aparelho ou som desligado) → "Prefiro ler". */
  const speakPilot = useCallback((text: string): Promise<boolean> => {
    if (muted) return Promise.resolve(false);
    audio.duck(true);
    return speak(text, voice, 1).then(ok => { audio.duck(false); return ok; });
  }, [muted, audio, voice]);

  /** Resposta conferida pela missão: grava o progresso; na conclusão, recompensa UMA vez e fala o encerramento. */
  const onActivityChange = useCallback((progress: MissionProgress, result?: SubmitResult) => {
    const s0 = gameRef.current; if (!s0) return;
    const def = missionDef(progress.id);
    const before = currentNpc(def, progressOf(s0, progress.id));
    let s1 = withProgress(s0, progress);
    gameRef.current = s1; setGame(s1); dirtyRef.current = true;
    if (result && !result.completed && (result.advanced || result.transfer)) void persist();
    // Etapa seguinte com OUTRO morador: fecha a atividade e o WISE indica o destino (a criança vai até lá).
    const after = currentNpc(def, progress);
    if (!result?.completed && after && after !== before) {
      setActivity(false);
      const go = pilotObjective(s1);
      if (go) openTalk({ state: s1, lines: [{ who: 'WISE', text: go.en, pt: go.pt }] });
    }
    if (result?.completed) {
      const fin = finishMission(s1, progress.id);
      s1 = fin.state; gameRef.current = s1; setGame(s1);
      setActivity(false); setChestId(null);
      audio.play('victory');
      openTalk({ state: s1, lines: fin.lines, events: fin.rewards.filter(r => r.item).map(r => ({ kind: 'item' as const, item: r.item!, n: 1 })) });
      if (fin.rewards.some(r => r.coins)) window.setTimeout(() => showToastRef.current?.(`🪙 +${def.reward.coins} coins`), 1600);
      void persist();
    }
  }, [audio, openTalk, persist]);
  const showToastRef = useRef<((t: string, ms?: number) => void) | null>(null);

  const showToast = useCallback((text: string, ms = 3000) => { setToast(text); window.setTimeout(() => setToast(t => (t === text ? null : t)), ms); }, []);
  showToastRef.current = showToast;
  const mp = useRealmsMultiplayer(token, {
    onEvent: (kind, text, role) => {
      if (kind === 'role' && role) { setMpRole(role); audio.play('portal'); openTalk({ state: gameRef.current!, lines: [{ who: 'WISE', text }] }); return; }
      if (kind === 'bridge') audio.play('portal');
      if (kind === 'crystal') {
        const s0 = gameRef.current;
        if (s0) {
          const s1 = setFlag(s0.done.includes('coop') ? { ...s0, petals: s0.petals + 10 } : completeMission(s0, 'coop', 20), 'mpCrystal');
          gameRef.current = s1; setGame(s1); dirtyRef.current = true;
        }
        audio.play('victory');
      }
      showToast(text, 4000); sayAloud(text);
    },
    onSaid: (nickname, phrase, mine) => { showToast(`💬 ${nickname}: ${phrase}`); if (!mine) sayAloud(phrase); },
    onCorrect: (x, y) => { if (import.meta.env.DEV) console.warn('[realms] posição corrigida pelo servidor', x, y); posRef.current = { x, y }; pathRef.current = []; },
    onNotice: text => { showToast(text, 4000); sayAloud(text); audio.play('click'); },
  });
  const mpRef = useRef(mp);
  mpRef.current = mp;

  const choose = (c: Choice) => {
    const s = gameRef.current; if (!s) return;
    audio.play('click');
    sayAloud(c.text);
    const t = c.run(s);
    window.setTimeout(() => openTalk(t), 50);
  };

  const nextLine = () => {
    if (!talk) return;
    if (talk.index + 1 < talk.lines.length) { const i = talk.index + 1; setTalk({ ...talk, index: i }); sayAloud(talk.lines[i].text); }
    else if (!talk.choices?.length) setTalk(null);
  };

  /** Fala com quem está perto, ou mexe no objeto à frente. */
  const tryInteract = useCallback((target?: { npc?: NpcId; tile?: Point }) => {
    const s = gameRef.current; if (!s || busyRef.current) return;
    const px = Math.round(posRef.current.x), py = Math.round(posRef.current.y);
    // Missão num lugar do mapa (M09: a Ponte de Cristal): o lugar abre a atividade.
    const am = activeMission(s);
    if (am?.def.at && !target?.npc) {
      const spot = SPOTS[am.def.at];
      if (Math.abs(spot.x - px) + Math.abs(spot.y - py) <= 1) {
        audio.play('click');
        const s1 = ensureStarted(s, am.def); if (s1 !== s) { gameRef.current = s1; setGame(s1); dirtyRef.current = true; }
        setChestId(null); setActivity(true); return;
      }
    }
    const npc = target?.npc ? NPCS.find(n => n.id === target.npc) : NPCS.find(n => Math.abs(n.pos.x - px) + Math.abs(n.pos.y - py) <= 1);
    if (npc && Math.abs(npc.pos.x - px) + Math.abs(npc.pos.y - py) <= 1) {
      audio.play('click');
      // Missão em dados (M01): o morador da etapa abre a atividade; os outros indicam o destino.
      const route = pilotRoute(s, npc.id);
      if (route?.kind === 'activity' && am) {
        const s1 = ensureStarted(s, am.def);
        if (s1 !== s) { gameRef.current = s1; setGame(s1); dirtyRef.current = true; }
        setChestId(null);
        setActivity(true);
        return;
      }
      if (route?.kind === 'lines') { openTalk({ state: s, lines: route.lines }); return; }
      if (route?.kind === 'offer-review') {
        openTalk({
          state: s,
          lines: [{ who: 'Elder Rowan', text: 'Do you want to practice the Explorer Pass?', pt: 'Quer praticar o passe de explorador?' }],
          choices: [
            { text: 'Yes, please!', run: x => ({ state: x, lines: [], events: [{ kind: 'activity' }] }) },
            { text: 'Not now.', run: x => talkTo(x, 'rowan') },
          ],
        });
        return;
      }
      openTalk(talkTo(s, npc.id));
      return;
    }
    const r = mpRef.current.roomRef.current;
    if (r && r.players.length === 2 && !r.crystal && Math.abs(SHRINE.x - px) + Math.abs(SHRINE.y - py) <= 1) { mpRef.current.shrine(); return; }
    const d = dirRef.current;
    const front = { x: px + (d === 'left' ? -1 : d === 'right' ? 1 : 0), y: py + (d === 'up' ? -1 : d === 'down' ? 1 : 0) };
    const order = target?.tile ? [target.tile] : [front, { x: px, y: py }, { x: px + 1, y: py }, { x: px - 1, y: py }, { x: px, y: py + 1 }, { x: px, y: py - 1 }];
    for (const p of order) {
      if (Math.abs(p.x - px) + Math.abs(p.y - py) > 1) continue;
      const t = interact(s, p.x, p.y, Date.now());
      if (t) { openTalk(t); return; }
    }
  }, [audio, openTalk]);

  // --- teclado -----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'play') return;
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) { keysRef.current.add(k); pathRef.current = []; e.preventDefault(); }
      if (k === 'e' || k === ' ' || k === 'enter') {
        e.preventDefault();
        if (talk) { if (!talk.choices?.length || talk.index + 1 < talk.lines.length) nextLine(); }
        else tryInteract();
      }
      if (k === 'escape') { setPanel(null); }
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  });

  // --- laço do jogo ---------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'play') return;
    audio.startMusic();
    let raf = 0, last = performance.now(), step = 0, promptTick = 0;
    const effective = () => {
      const s = gameRef.current;
      return s && mpRef.current.roomRef.current?.bridgeAwake ? { ...s, flags: { ...s.flags, bridgeAwake: 1 } } : s;
    };
    const canMove = (x: number, y: number) => {
      const s = effective();
      const r = 0.3;
      return [[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r]].every(([cx, cy]) => {
        const tx = Math.round(cx), ty = Math.round(cy);
        return walkable(s, tx, ty) && !solidNpc(tx, ty);
      });
    };
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const s = effective();
      const canvas = canvasRef.current;
      if (s && canvas) {
        // movimento
        let vx = 0, vy = 0;
        if (!busyRef.current) {
          const k = keysRef.current;
          if (k.has('arrowleft') || k.has('a') || padRef.current === 'left') vx -= 1;
          if (k.has('arrowright') || k.has('d') || padRef.current === 'right') vx += 1;
          if (k.has('arrowup') || k.has('w') || padRef.current === 'up') vy -= 1;
          if (k.has('arrowdown') || k.has('s') || padRef.current === 'down') vy += 1;
          if (!vx && !vy && pathRef.current.length) {
            const n = pathRef.current[0];
            const dx = n.x - posRef.current.x, dy = n.y - posRef.current.y;
            if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) { posRef.current = { x: n.x, y: n.y }; pathRef.current.shift(); if (!pathRef.current.length && pendingTargetRef.current) { const tg = pendingTargetRef.current; pendingTargetRef.current = null; window.setTimeout(() => tryInteract(tg), 0); } }
            else { vx = Math.sign(dx) * Math.min(1, Math.abs(dx) * 8); vy = Math.sign(dy) * Math.min(1, Math.abs(dy) * 8); }
          }
        }
        if (vx || vy) {
          const len = Math.hypot(vx, vy) || 1;
          const nx = posRef.current.x + (vx / len) * SPEED * dt, ny = posRef.current.y + (vy / len) * SPEED * dt;
          if (canMove(nx, posRef.current.y)) posRef.current = { ...posRef.current, x: nx };
          if (canMove(posRef.current.x, ny)) posRef.current = { ...posRef.current, y: ny };
          dirRef.current = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? 'left' : 'right') : (vy < 0 ? 'up' : 'down');
          step += dt * 12;
          const tr = trailRef.current; const lastT = tr[tr.length - 1];
          if (!lastT || Math.hypot(lastT.x - posRef.current.x, lastT.y - posRef.current.y) > 0.12) { tr.push({ ...posRef.current }); if (tr.length > 60) tr.shift(); }
        }
        mpRef.current.sendPos(posRef.current.x, posRef.current.y, dirRef.current);
        // desenho
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
        const ctx = canvas.getContext('2d')!;
        const zoom = Math.max(1, Math.min(2, Math.min(w / (TILE * 12), h / (TILE * 9))));
        const camX = Math.max(0, Math.min(MAP_W * TILE - w / zoom, posRef.current.x * TILE + 16 - w / zoom / 2));
        const camY = Math.max(0, Math.min(MAP_H * TILE - h / zoom, posRef.current.y * TILE + 16 - h / zoom / 2));
        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -camX * dpr * zoom, -camY * dpr * zoom);
        ctx.imageSmoothingEnabled = false;
        const x0 = Math.floor(camX / TILE) - 1, x1 = Math.ceil((camX + w / zoom) / TILE) + 1, y0 = Math.floor(camY / TILE) - 1, y1 = Math.ceil((camY + h / zoom) / TILE) + 1;
        drawGround(ctx, s, x0, y0, x1, y1, now);
        const tr = trailRef.current;
        const wolfAt = tr[Math.max(0, tr.length - 9)] ?? posRef.current;
        const wispAt = tr[Math.max(0, tr.length - 17)] ?? posRef.current;
        const others = mpRef.current.othersForDraw(dt);
        const room = mpRef.current.roomRef.current;
        if (room && room.players.length === 2 && !room.bridgeAwake) STONES.forEach(st => { ctx.globalAlpha = 0.55 + 0.3 * Math.sin(now / 300); ctx.fillStyle = '#a5f3fc'; ctx.beginPath(); ctx.ellipse(st.x * TILE + 16, st.y * TILE + 20, 12, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; });
        for (let y = y0; y <= y1; y++) {
          drawObjectsRow(ctx, s, y, x0, x1, now);
          NPCS.filter(n => n.pos.y === y).forEach(n => drawNpc(ctx, n, now));
          if (Math.round(wispAt.y) === y && s.wisplings[s.companion].found) drawWispling(ctx, s.companion, wispAt.x * TILE + 16, wispAt.y * TILE + 18, now, s.wisplings[s.companion].scarf);
          if (Math.round(wolfAt.y) === y) drawWolf(ctx, wolfAt.x * TILE + 16, wolfAt.y * TILE + 14, '#94a3b8', step, '#14b8a6');
          others.forEach(o => { if (Math.round(o.y) === y) { ctx.globalAlpha = o.connected ? 1 : 0.4; drawHero(ctx, o.avatar ?? s.avatar, o.x * TILE + 16, o.y * TILE + 14, now / 120, o.dir); ctx.globalAlpha = 1; } });
          if (Math.round(posRef.current.y) === y) drawHero(ctx, s.avatar, posRef.current.x * TILE + 16, posRef.current.y * TILE + 14, step, dirRef.current);
        }
        // nomes e balões do chat por cima de tudo
        const label = (text: string, x: number, y: number, bg: string) => { ctx.font = 'bold 9px sans-serif'; const w = ctx.measureText(text).width + 8; ctx.fillStyle = bg; ctx.fillRect(x - w / 2, y - 9, w, 12); ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center'; ctx.fillText(text, x, y); ctx.textAlign = 'start'; };
        others.forEach(o => {
          label(o.nickname + (o.connected ? '' : ' …'), o.x * TILE + 16, o.y * TILE - 14, '#ffffffcc');
          const b = mpRef.current.bubblesRef.current.get(o.id);
          if (b && b.until > Date.now()) label(`💬 ${b.text}`, o.x * TILE + 16, o.y * TILE - 28, '#fef08a');
        });
        if (room) { const b = mpRef.current.myIdRef.current ? mpRef.current.bubblesRef.current.get(mpRef.current.myIdRef.current) : undefined; if (b && b.until > Date.now()) label(`💬 ${b.text}`, posRef.current.x * TILE + 16, posRef.current.y * TILE - 28, '#fef08a'); }
        const target = showArrow ? (pilotTarget(s) ?? objectiveTarget(s)) : null;
        if (target) drawMarker(ctx, target.x, target.y, now);
        // aviso "Talk"
        promptTick += dt;
        if (promptTick > 0.25) {
          promptTick = 0;
          const px = Math.round(posRef.current.x), py = Math.round(posRef.current.y);
          const n = NPCS.find(x => Math.abs(x.pos.x - px) + Math.abs(x.pos.y - py) <= 1);
          let label: string | null = n ? `Talk to ${n.name}` : null;
          if (!label) {
            const cells = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
            if (cells.some(([dx, dy]) => interact(s, px + dx, py + dy, Date.now()))) label = 'Look';
          }
          setPrompt(p => (p === label ? p : label));
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, audio, tryInteract, showArrow]);

  // Toque/clique no mapa: anda até lá (e conversa se for alguém).
  const onCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = gameRef.current; const c = canvasRef.current;
    if (!s || !c || busyRef.current) return;
    const rect = c.getBoundingClientRect();
    const w = c.clientWidth, h = c.clientHeight;
    const zoom = Math.max(1, Math.min(2, Math.min(w / (TILE * 12), h / (TILE * 9))));
    const camX = Math.max(0, Math.min(MAP_W * TILE - w / zoom, posRef.current.x * TILE + 16 - w / zoom / 2));
    const camY = Math.max(0, Math.min(MAP_H * TILE - h / zoom, posRef.current.y * TILE + 16 - h / zoom / 2));
    const tx = Math.floor((camX + (e.clientX - rect.left) / zoom) / TILE), ty = Math.floor((camY + (e.clientY - rect.top) / zoom) / TILE);
    const npc = NPCS.find(n => n.pos.x === tx && n.pos.y === ty);
    const from = { x: Math.round(posRef.current.x), y: Math.round(posRef.current.y) };
    pathRef.current = findPath(s, from, { x: tx, y: ty }, solidNpc);
    pendingTargetRef.current = npc ? { npc: npc.id } : !walkable(s, tx, ty) || interact(s, tx, ty, Date.now()) ? { tile: { x: tx, y: ty } } : null;
    if (!pathRef.current.length && pendingTargetRef.current) { const tg = pendingTargetRef.current; pendingTargetRef.current = null; tryInteract(tg); }
  };

  const startGame = (nickname: string, avatar: GameState['avatar'], companion: WisplingId) => {
    audio.unlock();
    const s = newGame(nickname, avatar, companion);
    posRef.current = { ...s.pos };
    gameRef.current = s; setGame(s); setPhase('play');
    dirtyRef.current = true;
    window.setTimeout(() => {
      openTalk({ state: s, lines: [
        { who: 'WISE', text: `Hello, ${nickname}! Welcome to Sakura Valley! I’m WISE, your wolf guide.`, pt: `Olá, ${nickname}! Boas-vindas ao Vale Sakura! Eu sou o WISE, seu guia lobo.` },
        { who: 'WISE', text: `${WISPLINGS[companion].name} is your first Wispling. Let’s meet Rowan. He is near the bakery.`, pt: `${WISPLINGS[companion].name} é o seu primeiro Wispling. Vamos conhecer o Rowan. Ele está perto da padaria.` },
        { who: 'WISE', text: 'Use the arrow keys or tap the map to move. Press E or tap “Talk to …” to talk.', pt: 'Use as setas ou toque no mapa para andar. Aperte E ou toque em “Talk to …” para conversar.' },
      ] });
      void persist();
    }, 300);
  };

  // --- telas ---------------------------------------------------------------------------
  if (phase === 'loading') return <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-pink-100 to-sky-100 text-2xl font-black text-slate-700">🌸 Loading Sakura Valley…</div>;

  if (phase === 'locked') {
    const msg: Record<string, string> = {
      no_link: 'Ask your teacher for your adventure link!',
      invalid: 'This link does not work anymore. Ask your teacher for a new one.',
      inactive: 'This adventure is closed now. Talk to your school.',
      teacher_login: 'Ask your teacher for your game link.',
      error: 'Oops! We can’t open the valley right now. Try again in a moment.',
    };
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-gradient-to-b from-pink-100 to-sky-100 p-6 text-center">
        <h1 className="text-4xl font-black text-slate-800">{GAME_NAME}<br /><span className="text-pink-600">{GAME_TAGLINE.en}</span></h1>
        <p className="max-w-md text-xl font-bold text-slate-700">{msg[lockReason] ?? msg.error}</p>
        {lockReason === 'teacher_login' && <a href={`/login?redirectTo=${encodeURIComponent('/realms?mode=teacher')}`} className="text-sm font-bold text-slate-500 underline">Professor(a)? Entre no portal para abrir o Modo professor.</a>}
      </div>
    );
  }

  if (phase === 'create') {
    return (
      <div className="min-h-dvh bg-gradient-to-b from-pink-100 via-rose-50 to-sky-100 py-4">
        <h1 className="mb-2 text-center text-3xl font-black text-slate-800 sm:text-4xl">🌸 Create your explorer</h1>
        <CharacterCreator firstName={firstName} onDone={startGame} onSpeak={t => { audio.unlock(); sayAloud(t); }} />
      </div>
    );
  }

  if (!game) return null;
  const line = talk ? talk.lines[talk.index] : null;
  const mpRoom = mp.room;
  const mpObjective = mpRoom && mpRoom.players.length === 2 && !mpRoom.crystal
    ? (!mpRoom.bridgeAwake ? (mpRole === 'map' ? 'Team mission: tell your friend where the crystal is. Each of you stands on a glowing stone!' : 'Ask: “Where is the crystal?” Then stand on your stone.') : (mpRole === 'key' ? 'Go to the shrine with your friend and touch the crystal!' : 'Go to the shrine with your friend!'))
    : null;
  const showChoices = talk && talk.index === talk.lines.length - 1 && !!talk.choices?.length;
  const pilotGoal = pilotObjective(game);
  const current = chestId ? { def: missionDef(chestId), progress: progressOf(game, chestId) } : activeMission(game);
  const companionsFound = (Object.keys(WISPLINGS) as WisplingId[]).filter(id => game.wisplings[id].found);
  const foods: ItemId[] = ['apple', 'berry', 'bread', 'berry pie', 'blue flower', 'red flower', 'yellow flower'];

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-slate-900 text-slate-900 select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" onPointerDown={onCanvasPointer} aria-label="Sakura Valley map" />

      {/* topo */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[15] flex flex-wrap items-start gap-2 p-2">
        <div className="pointer-events-auto rounded-2xl bg-white/90 px-3 py-1.5 font-black shadow">🐺 {game.nickname} · 🪙 {game.petals} {game.petals === 1 ? 'coin' : 'coins'}</div>
        <button type="button" onClick={() => sayAloud(mpObjective ?? pilotGoal?.en ?? objective(game))} className="pointer-events-auto max-w-[min(560px,calc(100vw-1rem))] rounded-2xl bg-amber-100/95 px-3 py-1.5 text-left text-sm font-bold shadow sm:text-base">📜 {mpObjective ?? pilotGoal?.en ?? objective(game)} {!mpObjective && pilotGoal && <span className="block text-xs text-amber-800" lang="pt-BR">{pilotGoal.pt}</span>}<span aria-hidden>🔊</span></button>
        <div className="pointer-events-auto ml-auto flex gap-1.5">
          {isTeacher && <button type="button" aria-label="Modo professor" onClick={() => { setActivity(false); setChestId(null); setTalk(null); setPanel('teacher'); }} className="rounded-xl bg-sky-400 px-3 py-2 font-black shadow">🧑‍🏫</button>}
          {isTeacher && <button type="button" onClick={() => setPaused(p => !p)} className="rounded-xl bg-white/90 px-3 py-2 font-black shadow">{paused ? '▶' : '⏸'}</button>}
          <button type="button" onClick={() => setPanel('settings')} className="rounded-xl bg-white/90 px-3 py-2 shadow" aria-label="Settings">⚙️</button>
        </div>
      </div>
      {saveStatus === 'conflict' && <div className="absolute left-1/2 top-14 -translate-x-1/2 rounded-xl bg-rose-500 px-4 py-2 text-sm font-bold text-white">Use the other window. / Use a outra janela. This window is not saving. / Esta janela não está salvando.</div>}
      {toast && <div className="absolute left-1/2 top-28 z-20 max-w-[90vw] -translate-x-1/2 rounded-2xl bg-white px-5 py-2 text-center text-lg font-black shadow-xl">{toast}</div>}

      {/* botões da direita */}
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 flex-col gap-2">
        {([['bag', '🎒', 'Bag'], ['wisplings', '🐾', 'Wisplings'], ['chat', '💬', 'Chat'], ['missions', '📜', 'Missions'], ...(token ? [['together', '👫', mpRoom ? mpRoom.code : 'Together'] as const] : [])] as const).map(([id, icon, label]) => (
          <button key={id} type="button" onClick={() => { audio.play('click'); if (id === 'together') mp.connect(); setPanel(id); }} className="flex h-14 w-14 flex-col items-center justify-center rounded-2xl bg-white/90 text-xl shadow-lg" aria-label={label}>{icon}<span className="text-[9px] font-black">{label}</span></button>
        ))}
      </div>

      {/* controles de toque */}
      <div className="absolute bottom-4 left-4 grid grid-cols-3 gap-1 sm:bottom-6 sm:left-6" aria-label="move">
        {([['', ''], ['up', '▲'], ['', ''], ['left', '◀'], ['', ''], ['right', '▶'], ['', ''], ['down', '▼'], ['', '']] as const).map(([d, icon], i) => d ? (
          <button key={i} type="button" onPointerDown={() => { padRef.current = d as Dir; pathRef.current = []; }} onPointerUp={() => { padRef.current = null; }} onPointerLeave={() => { padRef.current = null; }} onPointerCancel={() => { padRef.current = null; }} className="h-14 w-14 rounded-2xl bg-white/70 text-xl font-black shadow active:bg-white" aria-label={`move ${d}`}>{icon}</button>
        ) : <span key={i} />)}
      </div>
      {prompt && !talk && !activity && <button type="button" onClick={() => tryInteract()} className="absolute bottom-6 right-4 rounded-full border-b-4 border-teal-800 bg-teal-400 px-6 py-4 text-xl font-black shadow-xl sm:right-24">💬 {prompt}</button>}

      {/* conversa */}
      {talk && line && (
        <div className="absolute inset-x-2 bottom-2 mx-auto max-w-3xl rounded-3xl border-4 border-white bg-white/95 p-4 shadow-2xl sm:bottom-6" role="dialog" aria-label="conversation">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-black uppercase tracking-widest text-pink-600">{line.who === 'WISE' ? '🐺 WISE' : line.who}</p>
            <button type="button" onClick={() => sayAloud(line.text)} className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold">Listen again</button>
          </div>
          <p className="mt-1 text-xl font-bold leading-snug sm:text-2xl" lang="en">{line.text}</p>
          {line.pt && <p className="text-base font-bold text-slate-500" lang="pt-BR">{line.pt}</p>}
          {showChoices ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">{talk.choices!.map(c => <button key={c.text} type="button" onClick={() => choose(c)} className="rounded-2xl border-b-4 border-violet-800 bg-violet-500 px-4 py-3 text-left text-lg font-black text-white">💬 “{c.text}”</button>)}</div>
          ) : (
            <button type="button" onClick={nextLine} className="mt-3 rounded-2xl bg-teal-500 px-6 py-2 text-lg font-black text-white">{talk.index + 1 < talk.lines.length ? 'Next ▶' : 'OK'}</button>
          )}
        </div>
      )}

      {/* missão em dados (M01) */}
      {activity && !talk && current && !current.progress.done && (
        <MissionActivity key={current.def.id} mission={current.def} progress={current.progress} nickname={game.nickname} speak={speakPilot} onChange={onActivityChange} onClose={() => { setActivity(false); setChestId(null); void persist(); }} />
      )}

      {/* painéis */}
      {panel && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/50 p-3" onClick={() => setPanel(null)}>
          <div className="max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-2xl font-black">{{ bag: '🎒 Your bag', wisplings: '🐾 Your Wisplings', chat: '💬 Talk to your team', missions: '📜 Missions', settings: '⚙️ Settings', teacher: '🧑‍🏫 Teacher mode', together: '👫 Play together' }[panel]}</h2>
              <button type="button" onClick={() => setPanel(null)} className="rounded-xl bg-slate-100 px-3 py-1.5 font-bold">Close</button>
            </div>

            {panel === 'bag' && (
              <>
                {pilotOf(game).done && <div className="mb-2 flex items-center gap-3 rounded-2xl bg-emerald-50 p-3"><img src={PASS_IMAGE.stamped} alt="" className="h-14 w-auto" /><p className="font-black">Explorer pass · stamped <span className="block text-sm font-bold text-slate-500">Passe de explorador · carimbado</span></p></div>}
                {keepsakes(game).length > 0 && (
                  <div className="mb-3">
                    <h3 className="text-lg font-black">Treasures <span className="text-sm font-bold text-slate-500">/ Achados da aventura</span></h3>
                    <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-4">{keepsakes(game).map(k => <button key={k.id} type="button" onClick={() => sayAloud(k.label.en)} className="rounded-2xl bg-emerald-50 p-2 text-center"><img src={k.image} alt="" className="mx-auto h-14 w-14 object-contain" /><span className="block text-sm font-black">{k.label.en}</span><span className="block text-xs font-bold text-slate-500" lang="pt-BR">{k.label.pt}</span></button>)}</div>
                  </div>
                )}
                {Object.keys(game.inventory).length === 0 ? <p className="text-lg font-bold text-slate-500">Your bag is empty. Pick apples, berries and flowers!</p> : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{(Object.keys(game.inventory) as ItemId[]).filter(i => ITEMS[i]).map(i => <button key={i} type="button" onClick={() => sayAloud(`${ITEMS[i].text}`)} className="rounded-2xl bg-amber-50 p-3 text-center"><span className="text-3xl">{ITEMS[i].emoji}</span><span className="block text-sm font-black">{i}</span><span className="text-xs font-bold text-slate-500">× {game.inventory[i]}</span></button>)}</div>
                )}
                <h3 className="mt-5 text-lg font-black">Make things</h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">{RECIPES.map(r => (
                  <button key={r.make} type="button" onClick={() => { const out = craft(game, r.make); gameRef.current = out.state; setGame(out.state); audio.play(out.ok ? 'chest' : 'gentle'); setToast(out.text); sayAloud(out.text); window.setTimeout(() => setToast(null), 2500); if (out.ok) { dirtyRef.current = true; } }} className="rounded-2xl bg-violet-50 p-3 text-left">
                    <b>{ITEMS[r.make].emoji} Make a {r.make}</b>
                    <span className="block text-sm text-slate-600">{(Object.keys(r.needs) as ItemId[]).map(i => `${r.needs[i]} ${ITEMS[i].emoji} ${r.needs[i] === 1 ? i : pluralOf(i)}`).join(' + ')}</span>
                  </button>
                ))}</div>
              </>
            )}

            {panel === 'wisplings' && (
              <div className="space-y-3">
                {(Object.keys(WISPLINGS) as WisplingId[]).map(id => {
                  const w = WISPLINGS[id], st = game.wisplings[id];
                  if (!st.found) return <div key={id} className="rounded-2xl bg-slate-100 p-3 font-bold text-slate-400">??? — a Wispling you haven’t met yet.</div>;
                  return (
                    <div key={id} className={`rounded-2xl p-3 ${game.companion === id ? 'bg-violet-100' : 'bg-slate-50'}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-xl">{w.name}</b><span className="text-sm text-slate-600">{w.kind} · {w.personality} · home: {w.habitat}</span>
                        <span className="ml-auto text-rose-500">{'♥'.repeat(st.hearts)}{'♡'.repeat(MAX_HEARTS - st.hearts)}</span>
                      </div>
                      <p className="text-sm">{w.ability} Likes <b>{w.loves}</b>.</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => { const r = pet(game, id, Date.now()); gameRef.current = r.state; setGame(r.state); sayAloud(r.text); setToast(r.text); window.setTimeout(() => setToast(null), 2000); dirtyRef.current = true; }} className="rounded-xl bg-pink-200 px-3 py-1.5 font-bold">🤚 Pet</button>
                        {foods.filter(f => (game.inventory[f] ?? 0) > 0).map(f => <button key={f} type="button" onClick={() => { const r = feed(game, id, f); gameRef.current = r.state; setGame(r.state); audio.play('coin'); sayAloud(r.text); setToast(r.text); window.setTimeout(() => setToast(null), 2000); dirtyRef.current = true; }} className="rounded-xl bg-amber-100 px-3 py-1.5 font-bold">Give {ITEMS[f].emoji}</button>)}
                        {game.companion !== id && <button type="button" onClick={() => { const s = { ...game, companion: id }; gameRef.current = s; setGame(s); sayAloud(`${w.name}, follow me!`); dirtyRef.current = true; }} className="rounded-xl bg-violet-500 px-3 py-1.5 font-bold text-white">“{w.name}, follow me!”</button>}
                        {['#f43f5e', '#0ea5e9', '#22c55e', '#f59e0b'].map(c => <button key={c} type="button" aria-label={`${colorName(c)} scarf`} onClick={() => { const s = { ...game, wisplings: { ...game.wisplings, [id]: { ...st, scarf: c } } }; gameRef.current = s; setGame(s); dirtyRef.current = true; }} className={`h-8 w-8 rounded-full border-4 ${st.scarf === c ? 'border-slate-900' : 'border-white'}`} style={{ background: c }} />)}
                      </div>
                    </div>
                  );
                })}
                <p className="text-xs text-slate-500">You found {['zero', 'one', 'two', 'three'][companionsFound.length] ?? companionsFound.length} of three Wisplings.</p>
              </div>
            )}

            {panel === 'chat' && (
              <>
                <p className="mb-3 text-sm text-slate-600">{mpRoom && mpRoom.players.length > 1 ? 'Choose what to say. Your friend will hear it!' : 'Choose what to say. WISE and your Wisplings are listening!'}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{QUICK_PHRASES.map(p => <button key={p.text} type="button" onClick={() => { setPanel(null); audio.play('click'); if (mpRoom && mpRoom.players.length > 1) { mp.say(p.text); return; } sayAloud(p.text); window.setTimeout(() => openTalk(quickChat(gameRef.current!, p.text)), 600); }} className="rounded-2xl border-b-4 border-teal-700 bg-teal-400 px-3 py-3 text-left font-black">{p.text}{p.level === 'A2' && <span className="ml-1 text-[10px] opacity-60">A2</span>}</button>)}</div>
              </>
            )}

            {panel === 'together' && (
              <div className="space-y-3">
                {mp.status === 'connecting' && <p className="text-lg font-bold">Connecting… 🌸</p>}
                {mp.status === 'error' && <p className="font-bold text-rose-600">We can’t connect now. We will try again.</p>}
                {mp.error && <p className="rounded-xl bg-rose-50 px-3 py-2 font-bold text-rose-700">{mp.error}</p>}
                {mp.status === 'ready' && !mpRoom && !mp.waiting && (
                  <>
                    <p className="text-slate-700">Play with a friend from your school! Create a room and tell your friend the code — or type your friend’s code.</p>
                    <button type="button" onClick={() => mp.create()} className="w-full rounded-2xl border-b-4 border-teal-800 bg-teal-500 py-3 text-xl font-black text-white">🏠 Create a room</button>
                    <div className="flex gap-2">
                      <input aria-label="Room code" value={joinCode} maxLength={4} onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} placeholder="CODE" className="w-36 rounded-2xl border-4 border-violet-300 px-3 text-center text-2xl font-black tracking-widest text-slate-900" />
                      <button type="button" disabled={joinCode.length !== 4} onClick={() => mp.join(joinCode)} className="flex-1 rounded-2xl bg-violet-500 py-3 text-lg font-black text-white disabled:opacity-40">🚪 Join</button>
                    </div>
                  </>
                )}
                {mp.waiting && !mpRoom && <p className="text-lg font-bold">Waiting for your friend to let you in. Code: {mp.waiting}</p>}
                {mpRoom && (
                  <>
                    <p className="text-lg">Room code: <b className="rounded-lg bg-amber-100 px-2 text-2xl tracking-widest">{mpRoom.code}</b></p>
                    <ul className="space-y-1">{mpRoom.players.map(p => <li key={p.id} className="font-bold">{p.id === mpRoom.hostId ? '👑' : '🙂'} {p.nickname}{p.id === mpRoom.you ? ' (you)' : ''}{p.role ? ` · ${p.role === 'map' ? '🗺️ knows the way' : '🗝️ has the key'}` : ''}{p.connected ? '' : ' · reconnecting…'}</li>)}</ul>
                    {mpRoom.players.length < 2 && <p className="text-sm text-slate-600">Tell your friend the code. When your friend asks to join, you decide.</p>}
                    {mpRoom.pending.map(p => (
                      <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 p-3">
                        <b>{p.nickname} wants to join.</b>
                        <button type="button" onClick={() => mp.decide(p.id, true)} className="rounded-xl bg-teal-500 px-3 py-1.5 font-black text-white">Yes, come in!</button>
                        <button type="button" onClick={() => mp.decide(p.id, false)} className="rounded-xl bg-slate-200 px-3 py-1.5 font-bold">No, thank you</button>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2 border-t pt-3">
                      <button type="button" onClick={() => mp.leave()} className="rounded-xl bg-slate-100 px-3 py-2 font-bold">🚪 Leave the room</button>
                      {mpRoom.players.length > 1 && <>
                        <button type="button" onClick={() => { if (window.confirm('Tell your school about this player?')) mp.report('unkind'); }} className="rounded-xl bg-amber-100 px-3 py-2 font-bold">🚩 Report</button>
                        {mpRoom.hostId === mpRoom.you && <button type="button" onClick={() => { if (window.confirm('Remove this player from your room?')) mp.block(); }} className="rounded-xl bg-rose-100 px-3 py-2 font-bold">⛔ Remove and block</button>}
                      </>}
                    </div>
                    <p className="text-xs text-slate-500">Use the chat bubbles. Keep your real name, school name and phone number private.</p>
                  </>
                )}
              </div>
            )}

            {panel === 'missions' && (
              <div className="space-y-2">
                <div className={`rounded-2xl p-3 ${pilotOf(game).done ? 'bg-emerald-50' : 'bg-amber-100'}`}><b>{pilotOf(game).done ? '✅' : '⭐'} 🎫 {M01.title.en}</b> <span className="text-xs font-bold text-slate-500">A1{pilotOf(game).review ? ' · review' : ''}</span><p className="text-sm" lang="pt-BR">{M01.title.pt} — {M01.objective.pt}</p>{pilotGoal && <p className="text-sm font-bold">{pilotGoal.en} / {pilotGoal.pt}</p>}</div>
                {CAMPAIGN.slice(1).map((m, i) => {
                  const p = progressOf(game, m.id);
                  const prev = CAMPAIGN[i];
                  const unlocked = progressOf(game, prev.id).done || (prev.id === 'M01' && pilotOf(game).done);
                  const done = p.done && p.rewarded;
                  return <div key={m.id} className={`rounded-2xl p-3 ${done ? 'bg-emerald-50' : unlocked ? 'bg-amber-100' : 'bg-slate-50 opacity-70'}`}><b>{done ? '✅' : unlocked ? '⭐' : '🔒'} {m.id} · {m.title.en}</b> <span className="text-xs font-bold text-slate-500">A1</span><p className="text-sm" lang="pt-BR">{m.title.pt}{unlocked ? ` — ${m.objective.pt}` : ` — termine a ${prev.id} para abrir`}</p></div>;
                })}
                <h3 className="pt-2 text-lg font-black">🗺️ Adventure map <span className="text-sm font-bold text-slate-500">/ Mapa da aventura</span></h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{REGIONS.map(r => {
                  const open = regionOpen(game, r); const o = opener(r);
                  return <div key={r.id} className={`overflow-hidden rounded-2xl border-2 ${open ? 'border-emerald-300' : 'border-slate-200'}`}><img src={regionImage(game, r)} alt="" loading="lazy" className={`h-16 w-full object-cover ${open ? '' : 'grayscale opacity-40'}`} /><p className="p-1.5 text-xs font-black">{open ? '' : '🔒 '}{r.name.en}<span className="block font-bold text-slate-500" lang="pt-BR">{r.name.pt}{!open && o ? ` · abre com a ${o.id}` : ''}</span></p></div>;
                })}</div>
                {chestsReady(game).map(c => <button key={c.id} type="button" onClick={() => { const s1 = ensureStarted(game, c); gameRef.current = s1; setGame(s1); dirtyRef.current = true; setPanel(null); setChestId(c.id); setActivity(true); }} className="flex w-full items-center gap-3 rounded-2xl border-b-4 border-amber-500 bg-amber-200 p-3 text-left font-black">🧰 {c.title.en}<span className="text-sm font-bold text-amber-900" lang="pt-BR">{c.title.pt} · ouça a pista (+{c.reward.coins} moedas)</span></button>)}
                {MISSIONS.map(m => {
                const done = game.done.includes(m.id), active = game.active === m.id;
                return <div key={m.id} className={`rounded-2xl p-3 ${active ? 'bg-amber-100' : done ? 'bg-emerald-50' : 'bg-slate-50'}`}><b>{done ? '✅' : active ? '⭐' : '🔒'} {m.title}</b> <span className="text-xs font-bold text-slate-500">{m.level}{m.cooperative ? ' · team' : ''}</span>{active && <p className="text-sm">{objective(game)}</p>}</div>;
              })}</div>
            )}

            {panel === 'settings' && (
              <div className="space-y-4">
                <label className="flex items-center justify-between font-bold">Sound <input type="checkbox" checked={!muted} onChange={e => setMuted(!e.target.checked)} className="h-6 w-6" /></label>
                <label className="flex items-center justify-between font-bold">Show the yellow arrow <input type="checkbox" checked={showArrow} onChange={e => setShowArrow(e.target.checked)} className="h-6 w-6" /></label>
                <label className="block font-bold">Voice speed<input type="range" min={0.6} max={1.2} step={0.05} value={voice.rate} onChange={e => setVoice(v => ({ ...v, rate: Number(e.target.value) }))} className="w-full" /></label>
                {mode === 'student' && <button type="button" onClick={() => { setToast('Saving… / Salvando…'); void persist().then(ok => setToast(ok ? 'Saved! See you soon. / Jogo salvo! Até logo.' : 'Not saved. Try again. / Não salvou. Tente de novo.')); window.setTimeout(() => setToast(null), 2500); setPanel(null); }} className="w-full rounded-2xl bg-teal-500 py-3 text-lg font-black text-white">💾 Save and rest</button>}
                <p className="text-xs text-slate-500">{mode === 'student' ? (saveStatus === 'saved' ? 'Your adventure is saved.' : saveStatus === 'error' ? 'We could not save. We will try again.' : 'The game saves your progress.') : 'Teacher mode does not save.'}</p>
              </div>
            )}

            {panel === 'teacher' && (
              <div className="space-y-3">
                <RealmsLinkCard inGame />
                <p className="text-sm text-slate-600">Choose a mission to show in class. The game has English and Portuguese instructions. Teacher mode does not save.</p>
                {CAMPAIGN.map(mission => (
                  <div key={mission.id} className="rounded-2xl bg-amber-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <b>{mission.id} · {mission.title.en} / {mission.title.pt}</b>
                      <button type="button" aria-label={`Começar ${mission.id}`} onClick={() => {
                        const state = teacherStartCampaign(mission);
                        posRef.current = { ...state.pos };
                        trailRef.current = [];
                        gameRef.current = state;
                        setGame(state);
                        setPanel(null);
                        setPaused(false);
                        setChestId(null);
                        setActivity(true);
                      }} className="ml-auto rounded-xl bg-violet-600 px-3 py-1.5 text-sm font-black text-white">Começar ▶</button>
                    </div>
                    <p className="mt-1 text-xs"><b>Objetivo</b> · {mission.objective.pt}</p>
                  </div>
                ))}
                {MISSIONS.map(m => (
                  <div key={m.id} className="rounded-2xl bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-2"><b>{m.title}</b><span className="rounded-full bg-violet-100 px-2 text-xs font-black">{m.level}</span><span className="text-xs text-slate-500">~{m.minutes} min{m.cooperative ? ' · cooperativa (solo com o WISE nesta versão)' : ''}</span>
                      <button type="button" onClick={() => { const s = teacherStart(m.id); posRef.current = { ...s.pos }; trailRef.current = []; gameRef.current = s; setGame(s); setPanel(null); setPaused(false); }} className="ml-auto rounded-xl bg-violet-600 px-3 py-1.5 text-sm font-black text-white">Começar ▶</button></div>
                    <p className="mt-1 text-xs"><b>Gramática:</b> {m.grammar.join(' · ')}</p>
                    <p className="text-xs"><b>Vocabulário:</b> {m.vocabulary.join(', ')}</p>
                    <p className="text-xs"><b>Pergunte:</b> {m.prompts.map(p => `“${p}”`).join(' ')}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {paused && <button type="button" onClick={() => setPaused(false)} className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/60 text-4xl font-black text-white">⏸ Paused<span className="mt-2 text-lg font-bold">Tap to continue</span></button>}

      {breakTime && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
            <p className="text-5xl">🐺🌸</p>
            <p className="mt-2 text-2xl font-black">Well played!</p>
            <p className="text-lg font-bold text-slate-600">Time for a break?</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => { void persist(); setBreakTime(false); setPaused(true); }} className="rounded-2xl bg-teal-500 px-5 py-3 font-black text-white">💾 Save and rest</button>
              <button type="button" onClick={() => setBreakTime(false)} className="rounded-2xl bg-slate-100 px-5 py-3 font-bold">Keep playing</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RealmsGame;
