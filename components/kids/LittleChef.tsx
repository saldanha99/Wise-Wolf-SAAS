// Little Chef — pizzaria do iZolve Kids (/kids/chef, sem login).
// O cliente pede em inglês, a criança monta a pizza e entrega com "Here you are!".
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { checkPizza, coinsFor, complaint, DRINKS, emptyPizza, generateOrder, NUMBER_WORDS, TOPPINGS, type Drink, type Order, type PizzaState, type Size, type Topping } from '../../lib/kids/chef';
import { LEVELS, type KidsLevel } from '../../lib/kids/content';
import { supportFrom } from '../../lib/kids/mastery';
import { loadProfiles, saveProfile, withObservation, type KidsProfile } from '../../lib/kids/profile';
import { DEFAULT_MIXER, KidsAudio, type Mixer, type SoundKind } from '../../lib/kids/sound';
import { DEFAULT_VOICE, speak, speechAvailable, type VoiceSettings } from '../../lib/kids/speech';
import { CompanionArt, HeroAvatar, IzolveCrystal, KIDS_STYLES, WiseMascot } from './KidsArt';

const CUSTOMERS_PER_ROUND = 6;

type Customer = { name: string; art: React.ReactNode };
const CAST: Customer[] = [
  { name: 'Ember', art: <CompanionArt companion="ember" size={96} /> },
  { name: 'Glim', art: <CompanionArt companion="glim" size={96} /> },
  { name: 'Pip', art: <CompanionArt companion="pip" size={96} /> },
  { name: 'Mia', art: <HeroAvatar avatar="mage" color="#ec4899" size={88} /> },
  { name: 'Leo', art: <HeroAvatar avatar="explorer" color="#22c55e" size={88} /> },
  { name: 'Ben', art: <HeroAvatar avatar="knight" color="#3b82f6" size={88} /> },
  { name: 'Sofia', art: <HeroAvatar avatar="ranger" color="#f97316" size={88} /> },
];

function readSettings(): { mixer: Mixer; voice: VoiceSettings } {
  try {
    const s = JSON.parse(localStorage.getItem('izolve.kids.settings.v1') ?? '{}') as { mixer?: Mixer; voice?: VoiceSettings };
    return { mixer: s.mixer ?? DEFAULT_MIXER, voice: s.voice ?? DEFAULT_VOICE };
  } catch { return { mixer: DEFAULT_MIXER, voice: DEFAULT_VOICE }; }
}

function initialLevel(profile: KidsProfile | null): KidsLevel {
  const q = new URLSearchParams(window.location.search);
  const n = Number(q.get('nivel') ?? q.get('level'));
  if (n >= 1 && n <= 5) return n as KidsLevel;
  return profile?.level ?? 1;
}


const Pizza: React.FC<{ pizza: PizzaState; size: Size; served?: boolean }> = ({ pizza, size, served }) => {
  const R = size === 'big' ? 108 : 78;
  const pieces: { t: Topping; k: number }[] = [];
  (Object.keys(pizza.toppings) as Topping[]).forEach(t => {
    if (t === 'cheese') return;
    const n = pizza.toppings[t] ?? 0;
    const shown = TOPPINGS[t].counted ? n : n ? 5 : 0;
    for (let k = 0; k < shown; k++) pieces.push({ t, k });
  });
  return (
    <svg viewBox="-125 -125 250 250" className={`mx-auto w-full max-w-[220px] sm:max-w-[300px] transition-transform duration-300 ${served ? 'scale-90' : ''}`} role="img" aria-label="your pizza">
      <circle r={R + 10} fill="#e7e5e4" opacity=".5" />
      <circle r={R} fill="#d97706" />
      <circle r={R - 9} fill="#dc2626" />
      {pizza.toppings.cheese ? <path d={Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; const rr = (R - 14) * (i % 2 ? 0.92 : 1); return `${i ? 'L' : 'M'}${Math.cos(a) * rr} ${Math.sin(a) * rr}`; }).join(' ') + 'Z'} fill="#fde68a" opacity=".95" /> : null}
      {pieces.map(({ t, k }, i) => {
        const n = Math.max(1, pieces.length);
        const r = n === 1 ? 0 : 0.22 + 0.68 * Math.sqrt((i + 0.5) / n);
        const a = i * 2.399963 + 0.6;
        const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
        return <text key={`${t}-${k}`} x={x * (R - 22)} y={y * (R - 22)} fontSize={size === 'big' ? 26 : 21} textAnchor="middle" dominantBaseline="central" className="kids-pop">{TOPPINGS[t].emoji}</text>;
      })}
    </svg>
  );
};

const LittleChef: React.FC = () => {
  const audio = useMemo(() => new KidsAudio(), []);
  const settings = useMemo(readSettings, []);
  const [profile, setProfile] = useState<KidsProfile | null>(() => loadProfiles()[0] ?? null);
  const [level, setLevel] = useState<KidsLevel>(() => initialLevel(loadProfiles()[0] ?? null));
  const [phase, setPhase] = useState<'start' | 'play' | 'end'>('start');
  const [round, setRound] = useState(0);
  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer>(CAST[0]);
  const [pizza, setPizza] = useState<PizzaState>(emptyPizza);
  const [bubble, setBubble] = useState('');
  const [mood, setMood] = useState<'waiting' | 'happy' | 'oops'>('waiting');
  const [attempts, setAttempts] = useState(1);
  const [showText, setShowText] = useState(false);
  const [hinted, setHinted] = useState(false);
  const [patience, setPatience] = useState(1);
  const [coins, setCoins] = useState(0);
  const [served, setServed] = useState(0);
  const [perfect, setPerfect] = useState(0);
  const [muted, setMuted] = useState(false);
  const [pt, setPt] = useState(false);
  const [ptNote, setPtNote] = useState('');
  const [done, setDone] = useState(false);
  const seedBase = useRef(`${Date.now()}`);

  useEffect(() => { document.title = 'Little Chef — iZolve Kids'; }, []);
  useEffect(() => { audio.setMixer(muted ? { music: 0, sfx: 0, voice: 0, listening: 0 } : settings.mixer); }, [muted, audio, settings.mixer]);
  useEffect(() => () => audio.stopMusic(), [audio]);
  useEffect(() => { if (profile?.name) saveProfile(profile); }, [profile]);

  // A paciência só reduz a gorjeta: o cliente nunca vai embora.
  useEffect(() => {
    if (phase !== 'play' || done) return;
    const total = 40 + level * 10;
    const t = window.setInterval(() => setPatience(p => Math.max(0, p - 1 / total)), 1000);
    return () => window.clearInterval(t);
  }, [phase, done, level, round]);

  const sfx = (k: SoundKind) => audio.play(k);
  const say = (text: string, listening = false) => {
    if (muted) return;
    audio.duck(true);
    void speak(text, settings.voice, listening ? settings.mixer.listening : settings.mixer.voice).then(() => audio.duck(false));
  };

  const nextCustomer = (r: number) => {
    const o = generateOrder(level, `${seedBase.current}-${r}`);
    const c = CAST[(r + Number(seedBase.current.slice(-2))) % CAST.length];
    setOrder(o); setCustomer(c); setPizza(emptyPizza()); setAttempts(1); setShowText(!o.listeningOnly); setHinted(false);
    setPatience(1); setMood('waiting'); setDone(false); setPtNote('');
    setBubble(o.text);
    sfx('move');
    window.setTimeout(() => say(`Hello! ${o.text}`, o.listeningOnly), 250);
  };

  const start = () => {
    audio.unlock();
    audio.startMusic();
    sfx('portal');
    seedBase.current = `${Date.now()}`;
    setRound(0); setCoins(0); setServed(0); setPerfect(0);
    setPhase('play');
    nextCustomer(0);
  };

  const add = (t: Topping) => {
    if (done) return;
    const info = TOPPINGS[t];
    const current = pizza.toppings[t] ?? 0;
    if (!info.counted && current > 0) { say(info.many); return; }
    if (info.counted && current >= 5) { say('That’s a lot!'); return; }
    const n = current + 1;
    setPizza(p => ({ ...p, toppings: { ...p.toppings, [t]: n } }));
    sfx('click');
    say(info.counted ? (n === 1 ? `one ${info.one}` : `${NUMBER_WORDS[n]} ${info.many}`) : info.many);
  };

  const remove = (t: Topping) => {
    if (done) return;
    setPizza(p => {
      const n = (p.toppings[t] ?? 0) - 1;
      const toppings = { ...p.toppings };
      if (n <= 0) delete toppings[t]; else toppings[t] = n;
      return { ...p, toppings };
    });
    sfx('flip');
  };

  const setSize = (s: Size) => { if (done) return; setPizza(p => ({ ...p, size: s })); sfx('click'); say(`A ${s} pizza!`); };
  const setDrink = (d: Drink) => { if (done) return; setPizza(p => ({ ...p, drink: d })); sfx('click'); say(d); };

  const recordResult = (correct: boolean) => {
    if (!profile || !order) return;
    const skill = order.listeningOnly ? 'listening' : 'vocabulary';
    setProfile(p => p && withObservation(p, skill, { at: Date.now(), correct, support: supportFrom(attempts, hinted, false), mechanic: 'chef', lessonId: `chef-${new Date().toISOString().slice(0, 10)}` }));
  };

  const serve = () => {
    if (!order || done) return;
    const problems = checkPizza(order, pizza);
    if (problems.length === 0 || attempts >= 3) {
      const ok = problems.length === 0;
      const earned = ok ? coinsFor(attempts === 1 && !hinted, patience) : 5;
      setCoins(c => c + earned); setServed(s => s + 1); if (ok && attempts === 1) setPerfect(p => p + 1);
      setMood('happy'); setDone(true); setShowText(true);
      const line = ok ? (attempts === 1 ? 'Yummy! It’s perfect! Thank you!' : 'Yummy! Thank you!') : 'That’s OK. Thank you!';
      setBubble(`${line} +${earned} 🪙`);
      setPtNote('');
      sfx(ok ? 'coin' : 'gentle'); window.setTimeout(() => sfx(ok ? 'achievement' : 'click'), 250);
      say(line);
      recordResult(ok);
      return;
    }
    const c = complaint(problems[0]);
    setAttempts(a => a + 1);
    setMood('oops');
    setBubble(c.en);
    setPtNote(c.pt);
    sfx('gentle');
    say(c.en);
  };

  const next = () => {
    const r = round + 1;
    if (r >= CUSTOMERS_PER_ROUND) {
      setPhase('end');
      sfx('victory');
      const crystals = Math.round(coins / 10);
      setProfile(p => p && { ...p, crystals: p.crystals + crystals, lastPlayedAt: Date.now() });
      say(profile?.name ? `Great job, Chef ${profile.name}! The pizzeria is closed. See you next time!` : 'Great job, Chef! The pizzeria is closed. See you next time!');
      return;
    }
    setRound(r);
    nextCustomer(r);
  };

  const chefName = profile?.name ? `Chef ${profile.name}` : 'Chef';
  const counts = (Object.keys(pizza.toppings) as Topping[]).filter(t => pizza.toppings[t]);
  const usableToppings = (Object.keys(TOPPINGS) as Topping[]).filter(t => level > 1 || !TOPPINGS[t].counted);

  return (
    <div className="relative min-h-dvh overflow-hidden bg-gradient-to-b from-amber-100 via-orange-100 to-rose-200 text-slate-900">
      <style>{KIDS_STYLES}</style>
      {/* parede de tijolos e toldo */}
      <div className="pointer-events-none absolute inset-0 opacity-[.13] [background-image:repeating-linear-gradient(0deg,transparent_0_26px,#7c2d12_26px_28px),repeating-linear-gradient(90deg,transparent_0_54px,#7c2d12_54px_56px)]" />
      <div className="relative h-6 w-full bg-[repeating-linear-gradient(90deg,#dc2626_0_36px,#fff7ed_36px_72px)] shadow-md" />

      {phase === 'start' && (
        <main className="relative mx-auto flex min-h-[calc(100dvh-24px)] max-w-2xl flex-col items-center justify-center gap-5 p-6 text-center">
          <h1 className="text-5xl font-black tracking-tight text-rose-700 drop-shadow sm:text-6xl">🍕 Little Chef</h1>
          <div className="relative kids-bounce">
            <WiseMascot mood="greeting" size={150} />
            <svg viewBox="0 0 80 60" width="78" className="absolute left-1/2 top-[-34px] -translate-x-1/2" aria-hidden><ellipse cx="40" cy="48" rx="30" ry="9" fill="#f5f5f4" /><circle cx="22" cy="28" r="16" fill="#fff" /><circle cx="40" cy="20" r="19" fill="#fff" /><circle cx="58" cy="28" r="16" fill="#fff" /><rect x="14" y="34" width="52" height="16" rx="4" fill="#fff" stroke="#e7e5e4" /></svg>
          </div>
          <p className="max-w-md text-lg font-bold">Welcome to WISE’s pizzeria! Listen to the customers and make their pizzas.</p>
          <div>
            <p className="mb-2 text-sm font-black uppercase tracking-widest text-rose-700">Level</p>
            <div className="flex flex-wrap justify-center gap-2">
              {([1, 2, 3, 4, 5] as KidsLevel[]).map(l => (
                <button key={l} type="button" onClick={() => setLevel(l)} className={`min-h-[48px] rounded-2xl px-4 font-black shadow ${level === l ? 'bg-rose-600 text-white' : 'bg-white'}`}>{l}</button>
              ))}
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-600">{LEVELS[level].name} · {level === 1 ? 'one ingredient' : level === 2 ? 'numbers' : level === 3 ? 'sizes and “no …”' : level === 4 ? 'listening only' : 'listening + drinks'}</p>
          </div>
          <button type="button" onClick={start} className="kids-glow min-h-[64px] rounded-3xl border-b-4 border-rose-800 bg-rose-600 px-10 text-2xl font-black text-white shadow-xl">Open the pizzeria! ▶</button>
          {!speechAvailable() && <p className="rounded-xl bg-amber-200 px-3 py-2 text-sm font-semibold">This device has no voice — read the orders on the screen.</p>}
          <a href="/kids" className="text-sm font-bold text-rose-700 underline">← Back to iZolve Kids</a>
        </main>
      )}

      {phase === 'play' && order && (
        <>
          <header className="relative z-10 flex flex-wrap items-center gap-2 px-3 py-2 sm:px-6">
            <span className="rounded-2xl bg-white/80 px-3 py-1.5 font-black shadow">👩‍🍳 {chefName}</span>
            <span className="rounded-2xl bg-white/80 px-3 py-1.5 font-black shadow">🪙 {coins}</span>
            <span className="rounded-2xl bg-white/80 px-3 py-1.5 text-sm font-bold shadow">Customer {round + 1} / {CUSTOMERS_PER_ROUND}</span>
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setPt(v => !v)} className={`min-h-[40px] rounded-xl px-3 text-sm font-bold shadow ${pt ? 'bg-emerald-500 text-white' : 'bg-white/80'}`} title="Ajuda em português (para o teacher ou a família)">🇧🇷</button>
              <button type="button" onClick={() => setMuted(m => !m)} className="min-h-[40px] rounded-xl bg-white/80 px-3 font-bold shadow" aria-label={muted ? 'Sound on' : 'Sound off'}>{muted ? '🔇' : '🔊'}</button>
            </span>
          </header>

          <main className="relative z-10 mx-auto grid max-w-6xl gap-4 px-3 pb-8 sm:px-6 lg:grid-cols-[1.1fr_1fr]">
            <section className="space-y-3">
              {/* cliente e pedido */}
              <div className="flex items-end gap-3">
                <div key={round} className={`shrink-0 ${mood === 'happy' ? 'kids-bounce' : mood === 'oops' ? 'kids-wobble' : 'kids-pop'}`}>{customer.art}<p className="text-center text-xs font-black">{customer.name}</p></div>
                <div className="relative flex-1 rounded-3xl rounded-bl-none border-4 border-white bg-white p-4 shadow-xl" aria-live="polite">
                  {showText || mood !== 'waiting'
                    ? <p className={`text-xl font-extrabold leading-snug sm:text-2xl ${mood === 'oops' ? 'text-rose-700' : mood === 'happy' ? 'text-emerald-700' : ''}`}>{bubble}</p>
                    : <p className="text-xl font-extrabold text-slate-500">🔊 Listen to the order!</p>}
                  {pt && ptNote && <p className="mt-1 text-sm font-semibold text-slate-600">🇧🇷 {ptNote}</p>}
                  {!done && (
                    <div className="mt-2 flex flex-wrap gap-2 text-sm">
                      <button type="button" onClick={() => say(order.text, order.listeningOnly)} className="rounded-full bg-amber-100 px-3 py-1.5 font-bold">🔊 Listen again</button>
                      {order.listeningOnly && !showText && <button type="button" onClick={() => { setShowText(true); setHinted(true); setBubble(order.text); }} className="rounded-full bg-slate-100 px-3 py-1.5 font-bold">💡 Show the order</button>}
                      {mood === 'oops' && <button type="button" onClick={() => { setBubble(order.text); setShowText(true); setMood('waiting'); }} className="rounded-full bg-slate-100 px-3 py-1.5 font-bold">📝 See the order again</button>}
                    </div>
                  )}
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" title="Patience">
                    <div className={`h-full rounded-full transition-all duration-1000 ${patience > 0.5 ? 'bg-emerald-400' : patience > 0.2 ? 'bg-amber-400' : 'bg-rose-400'}`} style={{ width: `${patience * 100}%` }} />
                  </div>
                </div>
              </div>

              {/* pizza */}
              <div className="rounded-3xl bg-white/60 p-3 shadow-inner">
                <Pizza pizza={pizza} size={pizza.size ?? (order.size ? 'small' : 'big')} served={done} />
                {pizza.drink && <p className="text-center text-3xl">{DRINKS[pizza.drink]} <span className="align-middle text-base font-bold">{pizza.drink}</span></p>}
                {counts.length > 0 && (
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                    {counts.map(t => (
                      <button key={t} type="button" onClick={() => remove(t)} disabled={done} className="rounded-full bg-white px-3 py-1 text-sm font-bold shadow" aria-label={`Remove one ${TOPPINGS[t].one}`}>
                        {TOPPINGS[t].emoji} {TOPPINGS[t].counted ? `${pizza.toppings[t]} ` : ''}{TOPPINGS[t].counted && pizza.toppings[t] === 1 ? TOPPINGS[t].one : TOPPINGS[t].many} ✕
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-3">
              {level >= 3 && (
                <div className="flex gap-2">
                  {(['small', 'big'] as Size[]).map(s => (
                    <button key={s} type="button" onClick={() => setSize(s)} className={`flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-2xl border-b-4 text-xl font-black shadow ${pizza.size === s ? 'border-rose-800 bg-rose-600 text-white' : 'border-orange-300 bg-white'}`}>
                      <span className={s === 'small' ? 'text-xl' : 'text-3xl'}>🍕</span>{s}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {usableToppings.map(t => (
                  <button key={t} type="button" onClick={() => add(t)} disabled={done} className="relative flex min-h-[84px] flex-col items-center justify-center rounded-2xl border-b-4 border-amber-300 bg-white shadow transition active:translate-y-0.5 disabled:opacity-60">
                    <span className="text-4xl">{TOPPINGS[t].emoji}</span>
                    <span className="text-sm font-black">{TOPPINGS[t].counted ? TOPPINGS[t].one : TOPPINGS[t].many}</span>
                    {pizza.toppings[t] ? <span className="absolute right-1 top-1 rounded-full bg-rose-600 px-2 text-xs font-black text-white">{TOPPINGS[t].counted ? pizza.toppings[t] : '✓'}</span> : null}
                  </button>
                ))}
              </div>
              {level >= 5 && (
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(DRINKS) as Drink[]).map(d => (
                    <button key={d} type="button" onClick={() => setDrink(d)} disabled={done} className={`flex min-h-[72px] flex-col items-center justify-center rounded-2xl border-b-4 shadow ${pizza.drink === d ? 'border-sky-700 bg-sky-500 text-white' : 'border-sky-200 bg-white'}`}>
                      <span className="text-3xl">{DRINKS[d]}</span><span className="text-xs font-black">{d}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                {!done ? (
                  <>
                    <button type="button" onClick={() => { setPizza(emptyPizza()); sfx('flip'); }} className="min-h-[60px] rounded-2xl bg-white px-4 text-lg font-bold shadow">🗑️ Start again</button>
                    <button type="button" onClick={serve} className="min-h-[60px] flex-1 rounded-2xl border-b-4 border-emerald-800 bg-emerald-500 text-xl font-black text-white shadow-xl">Here you are! 🛎️</button>
                  </>
                ) : (
                  <button type="button" onClick={next} className="kids-glow min-h-[60px] flex-1 rounded-2xl border-b-4 border-rose-800 bg-rose-600 text-xl font-black text-white shadow-xl">{round + 1 >= CUSTOMERS_PER_ROUND ? 'Close the pizzeria 🏁' : 'Next customer ➜'}</button>
                )}
              </div>
            </section>
          </main>
        </>
      )}

      {phase === 'end' && (
        <main className="relative mx-auto flex min-h-[calc(100dvh-24px)] max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
          <WiseMascot mood="celebrating" size={140} />
          <h2 className="text-4xl font-black text-rose-700">Great job, {chefName}!</h2>
          <p className="text-2xl font-black">🪙 {coins} coins</p>
          <p className="text-lg font-bold">{served} pizzas · {perfect} perfect on the first try {'⭐'.repeat(Math.min(3, Math.ceil(perfect / 2)))}</p>
          {profile?.name && <p className="flex items-center gap-1 font-bold">+{Math.round(coins / 10)} <IzolveCrystal size={22} /> for {profile.name}</p>}
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={start} className="min-h-[56px] rounded-2xl bg-rose-600 px-6 text-xl font-black text-white">Play again ▶</button>
            <a href="/kids" className="flex min-h-[56px] items-center rounded-2xl bg-white px-6 text-xl font-bold shadow">iZolve Kids</a>
          </div>
        </main>
      )}
    </div>
  );
};

export default LittleChef;
