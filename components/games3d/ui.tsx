// Interface por cima do 3D (HTML): joystick, barra do topo, legenda com o
// inglês + português, telas de início e de fim. Tudo com toque de 44 px+.

import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { ArrowLeft, Gem, Volume2, VolumeX, Languages, Lightbulb, Layers } from 'lucide-react';
import type { MoveInput } from './games3dInput';
import { setGameVoiceVolume } from '../../lib/games3d/voice';

export function Joystick({ input }: { input: MutableRefObject<MoveInput> }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);
  const pointer = useRef<number | null>(null);

  const update = (clientX: number, clientY: number) => {
    const el = base.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    let dx = (clientX - cx) / (r.width / 2); let dy = (clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    input.current.x = Math.abs(dx) < 0.15 ? 0 : dx;
    input.current.z = Math.abs(dy) < 0.15 ? 0 : dy;
    input.current.target = null;
    setKnob({ x: dx, y: dy });
  };
  const end = () => { pointer.current = null; input.current.x = 0; input.current.z = 0; setKnob(null); };

  return (
    <div
      ref={base}
      aria-label="Joystick: arraste para andar"
      className="absolute bottom-5 left-5 z-20 h-28 w-28 touch-none select-none rounded-full border-2 border-white/60 bg-black/20 backdrop-blur-sm"
      onPointerDown={e => { pointer.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); update(e.clientX, e.clientY); }}
      onPointerMove={e => { if (pointer.current === e.pointerId) update(e.clientX, e.clientY); }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div
        className="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white/90 shadow-lg"
        style={{ transform: `translate(calc(-50% + ${(knob?.x ?? 0) * 34}px), calc(-50% + ${(knob?.y ?? 0) * 34}px))` }}
      />
    </div>
  );
}

export function TopBar({ title, crystals, onBack, progress, extra }: { title: string; crystals: number; onBack: () => void; progress?: string; extra?: ReactNode }) {
  const [muted, setMuted] = useState(false);
  useEffect(() => { setGameVoiceVolume(muted ? 0 : 1); }, [muted]);
  return (
    <div className="absolute inset-x-0 top-0 z-30 flex items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
      <button onClick={onBack} aria-label="Voltar aos jogos" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/90 text-slate-800 shadow">
        <ArrowLeft size={22} />
      </button>
      <div className="min-w-0 flex-1 truncate rounded-2xl bg-white/90 px-3 py-2 text-sm font-extrabold text-slate-800 shadow">
        {title}{progress ? <span className="ml-2 font-bold text-slate-500">{progress}</span> : null}
      </div>
      {extra}
      <div className="flex h-11 items-center gap-1 rounded-2xl bg-white/90 px-3 font-extrabold text-violet-700 shadow" aria-label={`${crystals} cristais`}>
        <Gem size={18} /> {crystals}
      </div>
      <button onClick={() => setMuted(m => !m)} aria-label={muted ? 'Ligar o som' : 'Desligar o som'} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/90 text-slate-800 shadow">
        {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
    </div>
  );
}

export interface CaptionProps {
  en: string;
  pt?: string;
  tone?: 'neutral' | 'good' | 'retry';
  onReplay?: () => void;
  onHint?: () => void;
  showPtDefault?: boolean;
  children?: ReactNode;
}

/** Legenda: o inglês sempre visível; o português num toque (conta como ajuda). */
export function Caption({ en, pt, tone = 'neutral', onReplay, onHint, showPtDefault, children }: CaptionProps) {
  const [showPt, setShowPt] = useState(!!showPtDefault);
  useEffect(() => { setShowPt(!!showPtDefault); }, [en, showPtDefault]);
  const ring = tone === 'good' ? 'ring-4 ring-emerald-400' : tone === 'retry' ? 'ring-4 ring-amber-400' : '';
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-3">
      <div className={`pointer-events-auto w-full max-w-md rounded-3xl bg-white/95 p-3 shadow-xl ${ring}`}>
        <div className="flex items-start gap-2">
          {onReplay && (
            <button onClick={onReplay} aria-label="Ouvir de novo" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-600 text-white shadow">
              <Volume2 size={22} />
            </button>
          )}
          <p className="min-w-0 flex-1 pt-1 text-lg font-extrabold leading-snug text-slate-900" lang="en">{en}</p>
          {pt && (
            <button onClick={() => setShowPt(s => !s)} aria-label="Ver em português" aria-pressed={showPt} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow ${showPt ? 'bg-sky-600 text-white' : 'bg-sky-100 text-sky-700'}`}>
              <Languages size={20} />
            </button>
          )}
          {onHint && (
            <button onClick={onHint} aria-label="Dica" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 shadow">
              <Lightbulb size={20} />
            </button>
          )}
        </div>
        {pt && showPt && <p className="mt-2 rounded-2xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900">{pt}</p>}
        {children}
      </div>
    </div>
  );
}

export function StartScreen({ title, subtitle, art, onStart, levelText, note }: { title: string; subtitle: string; art: ReactNode; onStart: () => void; levelText: string; note?: string }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-gradient-to-b from-indigo-900/80 to-violet-900/90 p-5">
      <div className="w-full max-w-sm rounded-[2rem] bg-white p-6 text-center shadow-2xl">
        <div className="mb-3 text-6xl" aria-hidden>{art}</div>
        <h1 className="text-2xl font-black text-slate-900">{title}</h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">{subtitle}</p>
        <p className="mt-3 inline-block rounded-full bg-violet-100 px-3 py-1 text-xs font-extrabold text-violet-700">{levelText}</p>
        <button onClick={onStart} className="mt-5 h-14 w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-xl font-black text-white shadow-lg active:scale-95">
          ▶ Play
        </button>
        <p className="mt-3 text-xs text-slate-500">{note ?? 'Ligue o som. Toque no chão para andar ou use o joystick.'}</p>
      </div>
    </div>
  );
}

export function EndScreen({ title, crystals, children, onAgain, onBack }: { title: string; crystals: number; children?: ReactNode; onAgain: () => void; onBack: () => void }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-gradient-to-b from-emerald-800/80 to-teal-900/90 p-5">
      <div className="my-auto w-full max-w-sm rounded-[2rem] bg-white p-6 text-center shadow-2xl">
        <div className="text-6xl" aria-hidden>🏆</div>
        <h2 className="mt-2 text-2xl font-black text-slate-900">{title}</h2>
        <p className="mt-2 flex items-center justify-center gap-1 text-lg font-extrabold text-violet-700"><Gem size={20} /> +{crystals}</p>
        {children}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button onClick={onBack} className="h-12 rounded-2xl bg-slate-100 font-extrabold text-slate-700">Jogos</button>
          <button onClick={onAgain} className="h-12 rounded-2xl bg-emerald-500 font-extrabold text-white">Jogar de novo</button>
        </div>
      </div>
    </div>
  );
}

export function LightModeBanner({ onSwitch, onDismiss }: { onSwitch: () => void; onDismiss: () => void }) {
  return (
    <div className="absolute inset-x-3 bottom-36 z-30 mx-auto flex max-w-md items-center gap-2 rounded-2xl bg-slate-900/90 p-3 text-sm font-semibold text-white shadow-xl">
      <Layers size={18} className="shrink-0" />
      <span className="flex-1">O aparelho está lento no 3D. Quer jogar no modo leve (2D)?</span>
      <button onClick={onSwitch} className="h-10 rounded-xl bg-white px-3 font-extrabold text-slate-900">Modo leve</button>
      <button onClick={onDismiss} aria-label="Continuar no 3D" className="h-10 rounded-xl px-2 text-white/80">×</button>
    </div>
  );
}

export function Loading3D({ label = 'Carregando o mundo…' }: { label?: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-sky-200 to-indigo-200">
      <div className="text-center">
        <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-white border-t-violet-600" />
        <p className="mt-3 font-extrabold text-violet-900">{label}</p>
      </div>
    </div>
  );
}

/** Confete leve (CSS) no acerto. */
export function Burst({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center" aria-hidden>
      <div className="animate-ping text-6xl">✨</div>
    </div>
  );
}
