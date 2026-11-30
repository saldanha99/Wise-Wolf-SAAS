// Área de jogos (/jogos): escolha do jogo com 1–2 toques, em cards grandes,
// abas Kids e Teens, jogador do aparelho (o mesmo perfil do iZolve Kids) e o
// roteamento para os jogos 3D (/jogos/casa, /jogos/cidade). Público, sem login.
// Os jogos 3D carregam só quando abertos (Three.js fica fora desta tela).

import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Gem, Play, Sparkles, UserRound, X } from 'lucide-react';
import type { KidsLevel } from '../../lib/kids/content';
import { loadProfiles, saveProfile, type KidsProfile } from '../../lib/kids/profile';
import { sanitizeName } from '../../lib/kids/speech';
import { FAVORITE_COLORS } from '../../lib/kids/profile';
import {
  GAME_CARDS, cardsFor, choosePlayer, createPlayer, currentPlayer, lastGame, levelFromQuery, rememberGame, stageLabel,
  type GameCard, type Track,
} from '../../lib/games3d/catalog';
import { Loading3D } from './ui';

const HouseGame = lazy(() => import('./HouseGame'));
const CityGame = lazy(() => import('./CityGame'));

function go(href: string) {
  const keep = new URLSearchParams(window.location.search);
  const target = new URL(href, window.location.origin);
  for (const k of ['nivel', 'tema', 'modo', 'fps']) if (keep.get(k) && !target.searchParams.has(k)) target.searchParams.set(k, keep.get(k)!);
  if (href.startsWith('/jogos')) {
    window.history.pushState({}, '', target.pathname + target.search);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } else {
    window.location.href = target.pathname + target.search;
  }
}

export default function GamesArea() {
  const [path, setPath] = useState(() => window.location.pathname.replace(/\/+$/, '') || '/jogos');
  const [player, setPlayer] = useState<KidsProfile | null>(() => currentPlayer());
  const queryLevel = useMemo(() => levelFromQuery(window.location.search), [path]);
  const level: KidsLevel = queryLevel ?? player?.level ?? 1;

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname.replace(/\/+$/, '') || '/jogos');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.title = 'Jogos · Wise Wolf';
  }, []);

  const back = () => go('/jogos');

  if (path === '/jogos/casa') {
    return <Suspense fallback={<Loading3D label="Abrindo a casa…" />}><HouseGame player={player} level={level} onBack={back} onPlayerChange={setPlayer} /></Suspense>;
  }
  if (path === '/jogos/cidade') {
    return <Suspense fallback={<Loading3D label="Abrindo a cidade…" />}><CityGame player={player} level={level} onBack={back} onPlayerChange={setPlayer} /></Suspense>;
  }
  return <GamesHome player={player} level={level} queryLevel={queryLevel} onPlayer={setPlayer} />;
}

function GamesHome({ player, level, queryLevel, onPlayer }: { player: KidsProfile | null; level: KidsLevel; queryLevel: KidsLevel | null; onPlayer: (p: KidsProfile | null) => void }) {
  const [track, setTrack] = useState<Track>(() => {
    const t = new URLSearchParams(window.location.search).get('faixa');
    return t === 'teens' ? 'teens' : 'kids';
  });
  const [pending, setPending] = useState<GameCard | null>(null);
  const [editing, setEditing] = useState(false);
  const last = useMemo(() => GAME_CARDS.find(c => c.id === lastGame()), []);

  const open = (card: GameCard) => {
    if (card.status === 'soon') return;
    if (!player && card.is3d) { setPending(card); return; }
    rememberGame(card.id);
    go(card.href);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-violet-900 to-indigo-900 pb-10 text-white">
      <header className="sticky top-0 z-20 bg-indigo-950/85 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-orange-500 text-2xl" aria-hidden>🐺</div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-black leading-tight">Wise Wolf Games</p>
            <p className="text-xs font-semibold text-indigo-200">Jogue e aprenda inglês</p>
          </div>
          <button onClick={() => setEditing(true)} className="flex h-11 items-center gap-2 rounded-2xl bg-white/10 px-3 text-sm font-extrabold" aria-label="Trocar jogador">
            {player ? (
              <>
                <span className="h-6 w-6 rounded-full border-2 border-white" style={{ background: player.color }} aria-hidden />
                <span className="max-w-[6rem] truncate">{player.name}</span>
                <span className="flex items-center gap-0.5 text-amber-300"><Gem size={14} />{player.crystals}</span>
              </>
            ) : (<><UserRound size={18} /> Entrar</>)}
          </button>
        </div>
        <div className="mx-auto mt-3 grid max-w-3xl grid-cols-2 gap-2 rounded-2xl bg-white/10 p-1" role="tablist">
          {(['kids', 'teens'] as Track[]).map(t => (
            <button key={t} role="tab" aria-selected={track === t} onClick={() => setTrack(t)}
              className={`h-11 rounded-xl text-base font-black ${track === t ? 'bg-white text-indigo-900 shadow' : 'text-white/80'}`}>
              {t === 'kids' ? '🧸 Kids' : '🎧 Teens'}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4">
        <p className="mt-3 text-xs font-bold text-indigo-200">
          Nível: <span className="rounded-full bg-white/15 px-2 py-0.5 text-white">{stageLabel(level)}</span>
          {queryLevel ? ' (escolhido pelo professor)' : ''}
        </p>

        {last && last.track === track && last.status !== 'soon' && (
          <button onClick={() => open(last)} className="mt-3 flex w-full items-center gap-3 rounded-3xl bg-gradient-to-r from-emerald-500 to-teal-500 p-3 text-left shadow-lg active:scale-[0.99]">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20"><Play size={24} fill="white" /></div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold uppercase tracking-wide text-white/80">Continuar</p>
              <p className="truncate text-lg font-black">{last.title}</p>
            </div>
          </button>
        )}

        <h2 className="mt-5 flex items-center gap-2 text-base font-black"><Sparkles size={18} className="text-amber-300" /> {track === 'kids' ? 'Para crianças · A1/A2' : 'Para jovens · A1/A2'}</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {cardsFor(track).map(card => <GameTile key={card.id} card={card} onOpen={() => open(card)} />)}
        </div>
        <p className="mt-6 text-center text-xs text-indigo-200/80">O progresso fica guardado neste aparelho. Nada é enviado.</p>
      </main>

      {(pending || editing) && (
        <PlayerSheet
          defaultLevel={queryLevel ?? player?.level ?? 1}
          current={player}
          onClose={() => { setPending(null); setEditing(false); }}
          onReady={p => {
            onPlayer(p);
            setEditing(false);
            if (pending) { const c = pending; setPending(null); rememberGame(c.id); go(c.href); }
          }}
        />
      )}
    </div>
  );
}

function GameTile({ card, onOpen }: { card: GameCard; onOpen: () => void }) {
  const soon = card.status === 'soon';
  return (
    <button onClick={onOpen} disabled={soon} aria-label={`${card.title}: ${card.subtitlePt}`}
      className={`group overflow-hidden rounded-3xl bg-white text-left text-slate-900 shadow-xl transition active:scale-[0.98] ${soon ? 'opacity-60' : ''}`}>
      <div className="relative aspect-square w-full overflow-hidden">
        <CardArt art={card.art} />
        <div className="absolute left-2 top-2 flex gap-1">
          {card.is3d && <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-black text-white">3D</span>}
          {card.status === 'new' && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-amber-950">NOVO</span>}
          {card.status === 'soon' && <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">EM BREVE</span>}
          {card.status === 'teacher-link' && <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-black text-white">LINK DO PROFESSOR</span>}
        </div>
        {!soon && <div className="absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 shadow-lg"><Play size={20} fill="white" className="text-white" /></div>}
      </div>
      <div className="p-3">
        <p className="truncate text-base font-black">{card.title}</p>
        <p className="mt-0.5 line-clamp-2 text-xs font-semibold text-slate-500">{card.subtitlePt}</p>
        <p className="mt-1 text-[11px] font-bold text-violet-600">{card.stages.join(' · ')}{card.minutes ? ` · ${card.minutes}` : ''}</p>
      </div>
    </button>
  );
}

/** Capas desenhadas em CSS/emoji (originais, sem imagem gerada). */
function CardArt({ art }: { art: GameCard['art'] }) {
  const scenes: Record<GameCard['art'], { bg: string; items: Array<[string, string]> }> = {
    house: { bg: 'linear-gradient(160deg,#7dd3fc 0%,#a7f3d0 60%,#86efac 100%)', items: [['🏠', 'left-[18%] top-[22%] text-7xl'], ['🐺', 'right-[12%] bottom-[14%] text-5xl'], ['🛏️', 'left-[10%] bottom-[10%] text-3xl'], ['🛋️', 'right-[18%] top-[16%] text-3xl']] },
    city: { bg: 'linear-gradient(160deg,#c4b5fd 0%,#93c5fd 55%,#cbd5e1 100%)', items: [['🏙️', 'left-[14%] top-[16%] text-7xl'], ['🚌', 'right-[10%] bottom-[16%] text-4xl'], ['🥐', 'left-[12%] bottom-[12%] text-3xl'], ['💬', 'right-[14%] top-[14%] text-4xl']] },
    temple: { bg: 'linear-gradient(160deg,#312e81 0%,#0f766e 100%)', items: [['🏛️', 'left-[20%] top-[18%] text-7xl'], ['💎', 'right-[14%] bottom-[16%] text-4xl'], ['🃏', 'left-[12%] bottom-[12%] text-3xl']] },
    pizza: { bg: 'linear-gradient(160deg,#fed7aa 0%,#fecaca 100%)', items: [['🍕', 'left-[20%] top-[18%] text-7xl'], ['👩‍🍳', 'right-[12%] bottom-[14%] text-4xl'], ['🍅', 'left-[12%] bottom-[12%] text-3xl']] },
    sneak: { bg: 'linear-gradient(160deg,#1e1b4b 0%,#4c1d95 100%)', items: [['🥷', 'left-[22%] top-[20%] text-7xl'], ['🔦', 'right-[14%] bottom-[16%] text-4xl'], ['🌙', 'right-[14%] top-[12%] text-3xl']] },
    realms: { bg: 'linear-gradient(160deg,#fbcfe8 0%,#a78bfa 100%)', items: [['🏰', 'left-[20%] top-[18%] text-7xl'], ['🗡️', 'right-[14%] bottom-[16%] text-4xl'], ['👥', 'left-[12%] bottom-[12%] text-3xl']] },
    'soon-zoo': { bg: 'linear-gradient(160deg,#fde68a 0%,#bbf7d0 100%)', items: [['🦒', 'left-[20%] top-[18%] text-7xl'], ['🐘', 'right-[12%] bottom-[14%] text-4xl']] },
    'soon-market': { bg: 'linear-gradient(160deg,#0f172a 0%,#7c2d12 100%)', items: [['🏮', 'left-[20%] top-[18%] text-7xl'], ['🛍️', 'right-[12%] bottom-[14%] text-4xl']] },
  };
  const s = scenes[art];
  return (
    <div className="absolute inset-0" style={{ background: s.bg }} aria-hidden>
      {s.items.map(([e, cls], i) => <span key={i} className={`absolute drop-shadow-lg ${cls} ${i === 0 ? 'transition-transform group-hover:scale-110' : ''}`}>{e}</span>)}
    </div>
  );
}

function PlayerSheet({ defaultLevel, current, onClose, onReady }: { defaultLevel: KidsLevel; current: KidsProfile | null; onClose: () => void; onReady: (p: KidsProfile) => void }) {
  const profiles = useMemo(loadProfiles, []);
  const [name, setName] = useState('');
  const [stage, setStage] = useState<'A1' | 'A2'>(defaultLevel >= 4 ? 'A2' : 'A1');
  const [color, setColor] = useState(FAVORITE_COLORS[5]);
  const clean = sanitizeName(name);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label="Quem vai jogar?">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[2rem] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-900 sm:rounded-[2rem]">
        <div className="flex items-center">
          <h3 className="flex-1 text-xl font-black">Quem vai jogar?</h3>
          <button onClick={onClose} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100"><X size={20} /></button>
        </div>
        {profiles.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {profiles.map(p => (
              <button key={p.id} onClick={() => { choosePlayer(p.id); onReady(p); }}
                className={`flex h-12 items-center gap-2 rounded-2xl px-3 font-extrabold ${current?.id === p.id ? 'bg-violet-600 text-white' : 'bg-slate-100'}`}>
                <span className="h-6 w-6 rounded-full border-2 border-white" style={{ background: p.color }} aria-hidden /> {p.name}
              </button>
            ))}
          </div>
        )}
        <p className="mt-4 text-sm font-extrabold text-slate-600">{profiles.length ? 'Ou crie um novo jogador' : 'Seu primeiro nome ou apelido'}</p>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={20} placeholder="Ex.: Ana" autoComplete="off"
          className="mt-2 h-12 w-full rounded-2xl border-2 border-slate-200 px-4 text-lg font-bold outline-none focus:border-violet-500" />
        <p className="mt-3 text-sm font-extrabold text-slate-600">Nível do livro</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(['A1', 'A2'] as const).map(s => (
            <button key={s} onClick={() => setStage(s)} className={`h-12 rounded-2xl text-lg font-black ${stage === s ? 'bg-violet-600 text-white' : 'bg-slate-100'}`}>{s}</button>
          ))}
        </div>
        <p className="mt-3 text-sm font-extrabold text-slate-600">Cor do personagem</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {FAVORITE_COLORS.map(c => (
            <button key={c} onClick={() => setColor(c)} aria-label={`Cor ${c}`} aria-pressed={color === c}
              className={`h-11 w-11 rounded-full border-4 ${color === c ? 'border-slate-900' : 'border-white'}`} style={{ background: c }} />
          ))}
        </div>
        <button disabled={!clean} onClick={() => {
          const lvl: KidsLevel = stage === 'A2' ? (defaultLevel >= 4 ? defaultLevel : 4) : (defaultLevel <= 3 ? defaultLevel : 1);
          const p = createPlayer(clean, lvl);
          const colored = { ...p, color };
          saveProfile(colored);
          onReady(colored);
        }} className="mt-5 h-14 w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-xl font-black text-white disabled:opacity-40">
          ▶ Jogar
        </button>
        <p className="mt-2 text-center text-xs text-slate-500">Só o primeiro nome, guardado neste aparelho.</p>
      </div>
    </div>
  );
}
