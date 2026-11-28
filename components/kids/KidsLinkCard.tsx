// Cartão no painel do professor: copia ou abre o link do iZolve Kids no nível
// escolhido. O link não leva nome nem dado do aluno — a criança digita o nome.
import React, { useState } from 'react';
import { LEVELS, type KidsLevel } from '../../lib/kids/content';
import { IzolveCrystal } from './KidsArt';

export const kidsLink = (origin: string, level: KidsLevel, game: '' | 'chef' | 'sneak' = '') => `${origin}/kids${game ? `/${game}` : ''}?nivel=${level}`;

const KidsLinkCard: React.FC = () => {
  const [level, setLevel] = useState<KidsLevel>(1);
  const [game, setGame] = useState<'' | 'chef' | 'sneak'>('');
  const [copied, setCopied] = useState(false);
  const url = kidsLink(window.location.origin, level, game);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { window.prompt('Copie o link:', url); }
  };
  return (
    <div data-tour="kids-link" className="rounded-2xl border border-brand-border bg-gradient-to-r from-indigo-950 to-violet-900 p-5 text-white">
      <div className="flex flex-wrap items-center gap-3">
        <IzolveCrystal size={32} />
        <div className="min-w-0 flex-1">
          <p className="font-black">iZolve Kids · aula infantil no Meet</p>
          <p className="text-xs text-white/70">Jogo de inglês para 7–9 anos, sem login. Mande o link no chat do Meet; a criança escreve o primeiro nome e joga. O progresso fica no aparelho dela.</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs font-bold text-white/80" htmlFor="kids-level">Nível</label>
        <select id="kids-level" value={level} onChange={e => setLevel(Number(e.target.value) as KidsLevel)} className="rounded-lg bg-white/15 px-2 py-1.5 text-sm font-bold">
          {([1, 2, 3, 4, 5] as KidsLevel[]).map(l => <option key={l} value={l} className="text-slate-900">{l} · {LEVELS[l].name}</option>)}
        </select>
        <select aria-label="Atividade" value={game} onChange={e => setGame(e.target.value as '' | 'chef' | 'sneak')} className="rounded-lg bg-white/15 px-2 py-1.5 text-sm font-bold">
          <option value="" className="text-slate-900">Aula de 30 min</option>
          <option value="chef" className="text-slate-900">🍕 Little Chef (pizzaria)</option>
          <option value="sneak" className="text-slate-900">🌙 Shadow Sneak (stealth)</option>
        </select>
        <button type="button" onClick={copy} className="rounded-lg bg-teal-300 px-3 py-1.5 text-sm font-black text-slate-900">{copied ? 'Copiado ✓' : 'Copiar link'}</button>
        <a href={url} target="_blank" rel="noreferrer" className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-bold">Abrir</a>
      </div>
    </div>
  );
};

export default KidsLinkCard;
