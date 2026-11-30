// Arte original do iZolve Kids, toda em SVG no código (sem imagem de terceiros).
// WISE é um lobo-guia de pelo azul-prateado, cachecol turquesa e um cristal de
// três pontas no peito — o símbolo do iZolve.
import React from 'react';
import type { AvatarId, CompanionId } from '../../lib/kids/profile';
import type { RegionId } from '../../lib/kids/lesson';

export type WiseMood = 'greeting' | 'listening' | 'thinking' | 'encouraging' | 'celebrating' | 'curious' | 'surprised' | 'explaining';

export const IzolveCrystal: React.FC<{ size?: number; className?: string }> = ({ size = 24, className }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
    <path d="M12 2 L17 9 L12 22 L7 9 Z" fill="#5eead4" stroke="#0f766e" strokeWidth="1" />
    <path d="M12 2 L17 9 L12 11 L7 9 Z" fill="#ccfbf1" />
    <path d="M4 8 L7 9 L9 16 Z" fill="#a78bfa" />
    <path d="M20 8 L17 9 L15 16 Z" fill="#f9a8d4" />
  </svg>
);

export const WiseMascot: React.FC<{ mood?: WiseMood; size?: number; className?: string }> = ({ mood = 'greeting', size = 160, className }) => {
  const eyeY = mood === 'thinking' ? 58 : 62;
  const happy = mood === 'celebrating' || mood === 'encouraging' || mood === 'greeting';
  const mouth =
    mood === 'surprised' ? <ellipse cx="80" cy="92" rx="6" ry="8" fill="#1e293b" /> :
    mood === 'explaining' ? <path d="M70 89 Q80 100 90 89 Z" fill="#1e293b" /> :
    mood === 'thinking' || mood === 'curious' ? <path d="M72 92 Q80 90 88 94" stroke="#1e293b" strokeWidth="3" fill="none" strokeLinecap="round" /> :
    <path d="M68 88 Q80 102 92 88" stroke="#1e293b" strokeWidth="3.5" fill={happy ? '#fb7185' : 'none'} strokeLinecap="round" />;
  return (
    <svg viewBox="0 0 160 170" width={size} height={size * 170 / 160} className={className} role="img" aria-label={`WISE ${mood}`}>
      <defs>
        <linearGradient id="wfur" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#cbd5e1" /><stop offset="1" stopColor="#64748b" /></linearGradient>
        <radialGradient id="wglow"><stop offset="0" stopColor="#99f6e4" stopOpacity=".9" /><stop offset="1" stopColor="#99f6e4" stopOpacity="0" /></radialGradient>
      </defs>
      {mood === 'celebrating' && <circle cx="80" cy="90" r="78" fill="url(#wglow)" />}
      {/* corpo e cauda */}
      <path d="M118 140 Q150 128 146 100 Q138 120 116 124 Z" fill="#94a3b8" />
      <ellipse cx="80" cy="138" rx="36" ry="28" fill="url(#wfur)" />
      <ellipse cx="80" cy="144" rx="20" ry="18" fill="#f1f5f9" />
      {/* cachecol + cristal */}
      <path d="M50 112 Q80 126 110 112 L108 122 Q80 136 52 122 Z" fill="#14b8a6" />
      <g transform="translate(70 118) scale(.85)"><path d="M12 2 L17 9 L12 22 L7 9 Z" fill="#5eead4" stroke="#0f766e" strokeWidth="1.2" /><path d="M12 2 L17 9 L12 11 L7 9 Z" fill="#f0fdfa" /></g>
      {/* orelhas */}
      <g transform={mood === 'listening' ? 'rotate(-12 48 30)' : undefined}><path d="M34 52 L44 12 L64 40 Z" fill="#94a3b8" /><path d="M40 46 L46 22 L58 40 Z" fill="#fda4af" /></g>
      <path d="M126 52 L116 12 L96 40 Z" fill="#94a3b8" /><path d="M120 46 L114 22 L102 40 Z" fill="#fda4af" />
      {/* cabeça */}
      <path d="M30 70 Q30 28 80 28 Q130 28 130 70 Q130 108 80 112 Q30 108 30 70 Z" fill="url(#wfur)" />
      <path d="M52 78 Q80 66 108 78 Q108 108 80 110 Q52 108 52 78 Z" fill="#f8fafc" />
      {/* olhos */}
      {happy && mood === 'celebrating' ? (
        <><path d="M54 62 Q62 54 70 62" stroke="#1e293b" strokeWidth="4" fill="none" strokeLinecap="round" /><path d="M90 62 Q98 54 106 62" stroke="#1e293b" strokeWidth="4" fill="none" strokeLinecap="round" /></>
      ) : (
        <>
          <ellipse cx="62" cy={eyeY} rx="8" ry={mood === 'surprised' ? 11 : 9} fill="#0f172a" />
          <ellipse cx="98" cy={eyeY} rx="8" ry={mood === 'surprised' ? 11 : 9} fill="#0f172a" />
          <circle cx={mood === 'thinking' ? 64 : 65} cy={eyeY - 4} r="3" fill="#fff" />
          <circle cx={mood === 'thinking' ? 100 : 101} cy={eyeY - 4} r="3" fill="#fff" />
          <ellipse cx="62" cy={eyeY} rx="8" ry="9" fill="none" stroke="#2dd4bf" strokeWidth="1.5" opacity=".6" />
          <ellipse cx="98" cy={eyeY} rx="8" ry="9" fill="none" stroke="#2dd4bf" strokeWidth="1.5" opacity=".6" />
        </>
      )}
      {mood === 'curious' && <path d="M88 46 Q98 40 108 46" stroke="#334155" strokeWidth="3" fill="none" />}
      <ellipse cx="80" cy="80" rx="7" ry="5" fill="#1e293b" />
      {mouth}
      {(happy) && <><circle cx="50" cy="84" r="5" fill="#fda4af" opacity=".6" /><circle cx="110" cy="84" r="5" fill="#fda4af" opacity=".6" /></>}
      {/* acessórios por estado */}
      {mood === 'greeting' && <g className="kids-wave" style={{ transformOrigin: '128px 128px' }}><ellipse cx="136" cy="112" rx="10" ry="12" fill="#94a3b8" /><circle cx="132" cy="104" r="2.5" fill="#cbd5e1" /><circle cx="138" cy="102" r="2.5" fill="#cbd5e1" /></g>}
      {mood === 'thinking' && <g fill="#e2e8f0"><circle cx="128" cy="30" r="4" /><circle cx="138" cy="20" r="6" /><circle cx="150" cy="8" r="7" /></g>}
      {mood === 'curious' && <text x="132" y="34" fontSize="28" fontWeight="800" fill="#fbbf24">?</text>}
      {mood === 'surprised' && <text x="128" y="34" fontSize="28" fontWeight="800" fill="#fbbf24">!</text>}
      {mood === 'celebrating' && <g fill="#fde047"><path d="M20 30 l4 8 8 2 -8 2 -4 8 -4 -8 -8 -2 8 -2z" /><path d="M140 20 l3 6 6 2 -6 2 -3 6 -3 -6 -6 -2 6 -2z" /><path d="M146 96 l3 6 6 2 -6 2 -3 6 -3 -6 -6 -2 6 -2z" /></g>}
      {mood === 'explaining' && <g><ellipse cx="134" cy="122" rx="9" ry="11" fill="#94a3b8" /><path d="M140 112 L154 96" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" /><circle cx="155" cy="94" r="4" fill="#5eead4" /></g>}
      {mood === 'listening' && <path d="M20 52 Q12 62 20 72 M12 46 Q0 62 12 78" stroke="#5eead4" strokeWidth="3" fill="none" strokeLinecap="round" />}
      {mood === 'encouraging' && <g><ellipse cx="132" cy="118" rx="10" ry="11" fill="#94a3b8" /><rect x="128" y="98" width="7" height="16" rx="3.5" fill="#94a3b8" /></g>}
    </svg>
  );
};

export const HeroAvatar: React.FC<{ avatar: AvatarId; color: string; size?: number }> = ({ avatar, color, size = 72 }) => (
  <svg viewBox="0 0 80 90" width={size} height={size * 90 / 80} role="img" aria-label={`hero ${avatar}`}>
    <path d="M18 86 Q18 56 40 56 Q62 56 62 86 Z" fill={color} />
    {avatar === 'knight' && <path d="M30 60 L40 74 L50 60" stroke="#fde68a" strokeWidth="4" fill="none" />}
    {avatar === 'explorer' && <rect x="22" y="66" width="36" height="6" rx="3" fill="#78350f" />}
    {avatar === 'mage' && <path d="M24 86 L40 60 L56 86" fill="#ffffff22" />}
    <circle cx="40" cy="38" r="20" fill="#fcd9b6" />
    <circle cx="33" cy="38" r="2.8" fill="#1e293b" /><circle cx="47" cy="38" r="2.8" fill="#1e293b" />
    <path d="M34 46 Q40 51 46 46" stroke="#1e293b" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    <circle cx="29" cy="44" r="3" fill="#fda4af" opacity=".7" /><circle cx="51" cy="44" r="3" fill="#fda4af" opacity=".7" />
    {avatar === 'ranger' && <path d="M17 42 Q16 14 40 14 Q64 14 63 42 Q58 26 40 24 Q22 26 17 42 Z" fill={color} stroke="#00000033" />}
    {avatar === 'mage' && <><path d="M18 26 Q40 -6 62 26 Z" fill={color} /><rect x="16" y="24" width="48" height="6" rx="3" fill="#fde68a" /><path d="M40 6 l2 4 4 1 -4 1 -2 4 -2 -4 -4 -1 4 -1z" fill="#fde047" /></>}
    {avatar === 'knight' && <><path d="M19 34 Q19 14 40 14 Q61 14 61 34 L58 30 Q40 22 22 30 Z" fill="#cbd5e1" stroke="#64748b" /><rect x="38" y="6" width="4" height="10" rx="2" fill={color} /></>}
    {avatar === 'explorer' && <><path d="M18 30 Q22 14 40 14 Q58 14 62 30 Z" fill="#a16207" /><rect x="12" y="28" width="56" height="5" rx="2.5" fill="#854d0e" /><circle cx="34" cy="24" r="4" fill="#7dd3fc" stroke="#334155" /><circle cx="46" cy="24" r="4" fill="#7dd3fc" stroke="#334155" /></>}
  </svg>
);

export const CompanionArt: React.FC<{ companion: CompanionId; size?: number }> = ({ companion, size = 48 }) => {
  if (companion === 'ember') return (
    <svg viewBox="0 0 60 60" width={size} height={size} role="img" aria-label="Ember the friendly dragon">
      <path d="M10 30 L2 18 L16 24 Z" fill="#fb923c" /><path d="M50 30 L58 18 L44 24 Z" fill="#fb923c" />
      <ellipse cx="30" cy="38" rx="16" ry="14" fill="#f97316" /><circle cx="30" cy="24" r="13" fill="#fdba74" />
      <path d="M22 12 L24 4 L28 12 M32 12 L36 4 L38 12" fill="#fde68a" stroke="#f59e0b" />
      <circle cx="25" cy="23" r="2.5" fill="#1e293b" /><circle cx="35" cy="23" r="2.5" fill="#1e293b" /><path d="M26 30 Q30 33 34 30" stroke="#1e293b" fill="none" strokeWidth="1.6" />
    </svg>
  );
  if (companion === 'glim') return (
    <svg viewBox="0 0 60 60" width={size} height={size} role="img" aria-label="Glim the crystal fox">
      <path d="M42 44 Q60 40 56 22 Q50 36 40 36 Z" fill="#a78bfa" />
      <ellipse cx="28" cy="42" rx="14" ry="11" fill="#c4b5fd" /><path d="M12 28 Q14 10 28 12 Q42 10 44 28 Q40 40 28 40 Q16 40 12 28 Z" fill="#ddd6fe" />
      <path d="M14 16 L18 2 L24 14 Z M42 16 L38 2 L32 14 Z" fill="#a78bfa" /><circle cx="22" cy="26" r="2.5" fill="#1e293b" /><circle cx="34" cy="26" r="2.5" fill="#1e293b" /><circle cx="28" cy="31" r="2" fill="#1e293b" />
    </svg>
  );
  if (companion === 'pip') return (
    <svg viewBox="0 0 60 60" width={size} height={size} role="img" aria-label="Pip the sky owl">
      <ellipse cx="30" cy="34" rx="18" ry="20" fill="#0ea5e9" /><ellipse cx="30" cy="40" rx="11" ry="12" fill="#e0f2fe" />
      <circle cx="23" cy="26" r="7" fill="#fff" /><circle cx="37" cy="26" r="7" fill="#fff" /><circle cx="23" cy="26" r="3.2" fill="#0f172a" /><circle cx="37" cy="26" r="3.2" fill="#0f172a" />
      <path d="M27 32 L30 37 L33 32 Z" fill="#f59e0b" /><path d="M14 16 L20 20 M46 16 L40 20" stroke="#0369a1" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
  return <WiseMascot mood="encouraging" size={size} />;
};

const REGION_COLORS: Record<RegionId, [string, string, string]> = {
  forest: ['#0f3d3e', '#155e63', '#34d399'],
  islands: ['#1e3a8a', '#3b82f6', '#93c5fd'],
  temple: ['#3b0764', '#7c3aed', '#fbbf24'],
  valley: ['#7c2d12', '#ea580c', '#fde68a'],
  castle: ['#172554', '#4338ca', '#f0abfc'],
};

export const WorldBackdrop: React.FC<{ region: RegionId }> = ({ region }) => {
  const [top, mid, accent] = REGION_COLORS[region];
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs><linearGradient id={`sky-${region}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={top} /><stop offset="1" stopColor={mid} /></linearGradient></defs>
      <rect width="800" height="600" fill={`url(#sky-${region})`} />
      {Array.from({ length: 24 }).map((_, i) => <circle key={i} cx={(i * 137) % 800} cy={(i * 71) % 260} r={(i % 3) + 1} fill="#fff" opacity={0.35 + (i % 4) * 0.12} className="kids-twinkle" style={{ animationDelay: `${i * 0.3}s` }} />)}
      {region === 'islands' && <>
        <g className="kids-float"><ellipse cx="160" cy="200" rx="90" ry="20" fill="#86efac" /><path d="M70 200 Q160 300 250 200 Z" fill="#78716c" /></g>
        <g className="kids-float" style={{ animationDelay: '1.5s' }}><ellipse cx="640" cy="150" rx="70" ry="16" fill="#86efac" /><path d="M570 150 Q640 230 710 150 Z" fill="#78716c" /></g>
      </>}
      {region === 'castle' && <g fill="#1e1b4b" opacity=".8">
        <rect x="520" y="300" width="200" height="200" /><rect x="500" y="240" width="50" height="260" /><rect x="690" y="240" width="50" height="260" />
        <path d="M495 240 L525 190 L555 240 Z M685 240 L715 190 L745 240 Z" fill="#4c1d95" /><rect x="600" y="400" width="40" height="100" rx="20" fill={accent} opacity=".6" />
      </g>}
      {region === 'temple' && <g fill="#2e1065" opacity=".85"><path d="M480 520 L620 300 L760 520 Z" /><rect x="580" y="430" width="80" height="90" fill={accent} opacity=".35" /></g>}
      {region === 'valley' && <g><path d="M0 420 L160 260 L300 420 Z" fill="#9a3412" /><path d="M500 430 L650 250 L800 430 Z" fill="#7c2d12" /></g>}
      {region === 'forest' && <g>{[60, 150, 640, 730].map((x, i) => <g key={x}><rect x={x - 6} y={380 - i * 10} width="12" height="60" fill="#3f2a1d" /><path d={`M${x - 45} ${390 - i * 10} L${x} ${260 - i * 10} L${x + 45} ${390 - i * 10} Z`} fill="#065f46" /></g>)}</g>}
      <path d="M0 470 Q200 430 400 470 T800 460 L800 600 L0 600 Z" fill={accent} opacity=".25" />
      <path d="M0 510 Q240 480 480 515 T800 505 L800 600 L0 600 Z" fill="#0f172a" opacity=".55" />
    </svg>
  );
};

export const KIDS_STYLES = `
@keyframes kids-bounce { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-8px) } }
@keyframes kids-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-12px) } }
@keyframes kids-twinkle { 0%,100% { opacity: .2 } 50% { opacity: .9 } }
@keyframes kids-wave { 0%,100% { transform: rotate(0) } 50% { transform: rotate(-18deg) } }
@keyframes kids-pop { 0% { transform: scale(.6); opacity: 0 } 70% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) } }
@keyframes kids-wobble { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-6px) } 75% { transform: translateX(6px) } }
@keyframes kids-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(94,234,212,.6) } 50% { box-shadow: 0 0 28px 6px rgba(94,234,212,.6) } }
@keyframes kids-gate { from { transform: translateY(-40px) scale(.75); opacity: .3 } to { transform: translateY(0) scale(1); opacity: 1 } }
@keyframes kids-run { 0%,100% { transform: translateY(0) rotate(-3deg) } 50% { transform: translateY(-6px) rotate(3deg) } }
.kids-bounce { animation: kids-bounce 2.4s ease-in-out infinite }
.kids-float { animation: kids-float 6s ease-in-out infinite }
.kids-twinkle { animation: kids-twinkle 3s ease-in-out infinite }
.kids-wave { animation: kids-wave 1s ease-in-out 3 }
.kids-pop { animation: kids-pop .35s ease-out both }
.kids-wobble { animation: kids-wobble .4s ease-in-out }
.kids-glow { animation: kids-glow 1.6s ease-in-out infinite }
.kids-gate { animation: kids-gate .8s ease-out both }
.kids-run { animation: kids-run .5s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .kids-bounce,.kids-float,.kids-twinkle,.kids-wave,.kids-glow,.kids-run { animation: none } }
/* 3D leve (só CSS, sem WebGL): roda bem no celular e com o Meet aberto. */
.kids-scene { perspective: 900px }
.kids-card3d { position: relative; display: block; width: 100%; background: none; border: 0; padding: 0; cursor: pointer }
.kids-card3d-inner { position: relative; display: grid; min-height: 96px; transform-style: preserve-3d; transition: transform .5s cubic-bezier(.2,.8,.2,1) }
.kids-card3d-inner.is-up { transform: rotateY(180deg) }
.kids-card3d-front, .kids-card3d-back { grid-area: 1 / 1; display: flex; align-items: center; justify-content: center; backface-visibility: hidden; -webkit-backface-visibility: hidden }
.kids-card3d-front { transform: rotateY(180deg) }
.kids-card3d:hover .kids-card3d-inner:not(.is-up) { transform: rotateX(8deg) rotateY(-8deg) translateZ(6px) }
.kids-wheel-tilt { transform: rotateX(18deg); transform-style: preserve-3d; filter: drop-shadow(0 18px 14px rgba(0,0,0,.35)) }
.kids-3d-btn { box-shadow: 0 6px 0 rgba(0,0,0,.25), 0 10px 18px rgba(0,0,0,.25); transform: translateZ(0) }
.kids-3d-btn:active { box-shadow: 0 2px 0 rgba(0,0,0,.25), 0 4px 8px rgba(0,0,0,.2); transform: translateY(3px) }
@media (prefers-reduced-motion: reduce) { .kids-card3d-inner { transition: none } .kids-card3d:hover .kids-card3d-inner:not(.is-up) { transform: none } }
`;
