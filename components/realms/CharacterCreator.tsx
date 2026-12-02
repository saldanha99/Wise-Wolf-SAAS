// Criação do personagem — tudo em inglês, com prévia ao vivo.
import React, { useEffect, useRef, useState } from 'react';
import { ACCESSORIES, CLASSES, colorName, EYE_COLORS, HAIR_COLORS, HAIR_STYLE_LABELS, HAIR_STYLES, OUTFITS, SKIN_TONES, pluralOf, WISPLINGS, type Avatar, type WisplingId } from '../../lib/realms/data';
import { drawHero, drawWispling, drawWolf } from './realmsArt';
import { PILOT_NAMES } from '../../lib/realms/missions/m01';

const Preview: React.FC<{ avatar: Avatar; companion: WisplingId }> = ({ avatar, companion }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const loop = (t: number) => {
      const c = ref.current; if (!c) return;
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      ctx.fillStyle = '#a7d987'; ctx.fillRect(0, 44, 120, 30);
      drawWolf(ctx, 24, 44, '#94a3b8', t / 300, '#14b8a6');
      drawHero(ctx, avatar, 60, 42, t / 200, 'down');
      drawWispling(ctx, companion, 94, 48, t, '#f43f5e');
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [avatar, companion]);
  return <canvas ref={ref} width={360} height={210} className="mx-auto w-full max-w-[360px] rounded-3xl bg-gradient-to-b from-sky-200 to-sky-100" aria-label="your character with WISE and your Wispling" />;
};

const Swatches: React.FC<{ label: string; values: string[]; value: string; onPick: (v: string) => void }> = ({ label, values, value, onPick }) => (
  <div>
    <p className="mb-1 text-sm font-black text-slate-700">{label}</p>
    <div className="flex flex-wrap gap-2">{values.map(v => <button key={v} type="button" aria-label={`${label}: ${colorName(v)}`} onClick={() => onPick(v)} className={`h-9 w-9 rounded-full border-4 ${value === v ? 'border-slate-900' : 'border-white'}`} style={{ background: v }} />)}</div>
  </div>
);

const Chips = <T extends string,>({ label, values, value, onPick, render }: { label: string; values: readonly T[]; value: T; onPick: (v: T) => void; render?: (v: T) => string }) => (
  <div>
    <p className="mb-1 text-sm font-black text-slate-700">{label}</p>
    <div className="flex flex-wrap gap-2">{values.map(v => <button key={v} type="button" onClick={() => onPick(v)} className={`rounded-full px-3 py-1.5 text-sm font-bold ${value === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-800'}`}>{render ? render(v) : v}</button>)}</div>
  </div>
);

export const CharacterCreator: React.FC<{ firstName: string; onDone: (nickname: string, avatar: Avatar, companion: WisplingId) => void; onSpeak: (t: string) => void }> = ({ firstName, onDone, onSpeak }) => {
  // Apelido de jogo fictício (doc 04): nada de nome real da criança no jogo. `firstName` só personaliza o cumprimento.
  void firstName;
  const [nickname, setNickname] = useState(PILOT_NAMES[0]);
  const [avatar, setAvatar] = useState<Avatar>({ hair: 'short', hairColor: HAIR_COLORS[1], eyes: EYE_COLORS[0], skin: SKIN_TONES[1], outfit: OUTFITS[0], accessory: 'none', cls: 'explorer' });
  const [companion, setCompanion] = useState<WisplingId>('lumi');
  const patch = (p: Partial<Avatar>) => setAvatar(a => ({ ...a, ...p }));
  const clean = nickname.replace(/[^\p{L}\s'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-4 lg:grid-cols-[380px_1fr]">
      <div className="space-y-3">
        <Preview avatar={avatar} companion={companion} />
        <div className="rounded-3xl bg-white/90 p-4 text-center shadow">
          <p className="text-lg font-black text-slate-800">What is your game name?</p>
          <p className="text-sm font-bold text-slate-500">Qual é o seu apelido no jogo?</p>
          <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Your game name / Seu apelido no jogo">
            {PILOT_NAMES.map(n => <button key={n} type="button" role="radio" aria-checked={nickname === n} onClick={() => { setNickname(n); onSpeak(`My name is ${n}.`); }} className={`min-h-[52px] rounded-2xl border-b-4 text-xl font-black ${nickname === n ? 'border-teal-800 bg-teal-500 text-white' : 'border-slate-300 bg-white text-slate-900'}`}>🪪 {n}</button>)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Choose a game name. / Escolha um apelido para o jogo.</p>
        </div>
      </div>
      <div className="space-y-4 rounded-3xl bg-white/80 p-4 shadow">
        <Chips label="Hairstyle" values={HAIR_STYLES} value={avatar.hair} onPick={v => patch({ hair: v })} render={v => HAIR_STYLE_LABELS[v] ?? v} />
        <Swatches label="Hair color" values={HAIR_COLORS} value={avatar.hairColor} onPick={v => patch({ hairColor: v })} />
        <Swatches label="Eye color" values={EYE_COLORS} value={avatar.eyes} onPick={v => patch({ eyes: v })} />
        <Swatches label="Skin" values={SKIN_TONES} value={avatar.skin} onPick={v => patch({ skin: v })} />
        <Swatches label="Clothes" values={OUTFITS} value={avatar.outfit} onPick={v => patch({ outfit: v })} />
        <Chips label="Accessory" values={ACCESSORIES} value={avatar.accessory} onPick={v => patch({ accessory: v })} />
        <div>
          <p className="mb-1 text-sm font-black text-slate-700">Choose a role</p>
          <div className="grid gap-2 sm:grid-cols-2">{CLASSES.map(c => <button key={c.id} type="button" onClick={() => { patch({ cls: c.id }); onSpeak(`${c.name}. ${c.text}`); }} className={`rounded-2xl px-3 py-2 text-left ${avatar.cls === c.id ? 'bg-teal-600 text-white' : 'bg-white text-slate-800'}`}><b>{c.name}</b><span className="block text-xs opacity-80">{c.text}</span></button>)}</div>
        </div>
        <div>
          <p className="mb-1 text-sm font-black text-slate-700">Choose your first Wispling</p>
          <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(WISPLINGS) as WisplingId[]).map(id => { const w = WISPLINGS[id]; return <button key={id} type="button" onClick={() => { setCompanion(id); onSpeak(`${w.name} is ${w.kind}. ${w.ability}`); }} className={`rounded-2xl px-3 py-2 text-left ${companion === id ? 'bg-violet-600 text-white' : 'bg-white text-slate-800'}`}><b>{w.name}</b><span className="block text-xs opacity-80">{w.kind}. {w.ability} Likes {pluralOf(w.loves)}.</span></button>; })}</div>
        </div>
        <button type="button" disabled={!clean} onClick={() => onDone(clean, avatar, companion)} className="w-full rounded-2xl border-b-4 border-teal-800 bg-teal-500 py-3 text-2xl font-black text-white shadow-lg disabled:opacity-40">Start the adventure! ▶</button>
      </div>
    </div>
  );
};
