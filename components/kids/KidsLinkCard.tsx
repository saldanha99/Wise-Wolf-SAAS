// Cartão no painel do professor: copia ou abre o link do iZolve Kids no nível
// escolhido. O link não leva nome nem dado do aluno — a criança digita o nome.
import React, { useState } from 'react';
import { LEVELS, type KidsLevel } from '../../lib/kids/content';
import { stageOfLevel, stageStep, topicsForStage, type TopicId } from '../../lib/kids/topics';
import { IzolveCrystal } from './KidsArt';

export const kidsLink = (origin: string, level: KidsLevel, game: '' | 'chef' | 'sneak' = '', topics: TopicId[] = [], solo = false) => {
  const extra = game ? '' : `${topics.length ? `&tema=${topics.join(',')}` : ''}${solo ? '&solo=1' : ''}`;
  return `${origin}/kids${game ? `/${game}` : ''}?nivel=${level}${extra}`;
};

const KidsLinkCard: React.FC = () => {
  const [level, setLevel] = useState<KidsLevel>(1);
  const [game, setGame] = useState<'' | 'chef' | 'sneak'>('');
  const [copied, setCopied] = useState(false);
  const [topics, setTopics] = useState<TopicId[]>([]);
  const [solo, setSolo] = useState(false);
  const url = kidsLink(window.location.origin, level, game, topics, solo);
  const stageTopics = topicsForStage(stageOfLevel(level));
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
        <select id="kids-level" value={level} onChange={e => { const l = Number(e.target.value) as KidsLevel; if (stageOfLevel(l) !== stageOfLevel(level)) setTopics([]); setLevel(l); }} className="rounded-lg bg-white/15 px-2 py-1.5 text-sm font-bold">
          {([1, 2, 3, 4, 5] as KidsLevel[]).map(l => <option key={l} value={l} className="text-slate-900">{stageOfLevel(l)} · etapa {stageStep(l)} · {LEVELS[l].name}</option>)}
        </select>
        <select aria-label="Atividade" value={game} onChange={e => setGame(e.target.value as '' | 'chef' | 'sneak')} className="rounded-lg bg-white/15 px-2 py-1.5 text-sm font-bold">
          <option value="" className="text-slate-900">Aula de 30 min</option>
          <option value="chef" className="text-slate-900">🍕 Little Chef (pizzaria)</option>
          <option value="sneak" className="text-slate-900">🌙 Shadow Sneak (stealth)</option>
        </select>
        <button type="button" onClick={copy} className="rounded-lg bg-teal-300 px-3 py-1.5 text-sm font-black text-slate-900">{copied ? 'Copiado ✓' : 'Copiar link'}</button>
        <a href={url} target="_blank" rel="noreferrer" className="rounded-lg bg-white/15 px-3 py-1.5 text-sm font-bold">Abrir</a>
      </div>
      {game === '' && (
        <div className="mt-3 space-y-2" data-tour="kids-topics">
          <p className="text-xs font-bold text-white/80">Temas do livro ({stageOfLevel(level)}) · vazio = o nível inteiro</p>
          <div className="flex flex-wrap gap-1">
            {stageTopics.map(t => (
              <button key={t.id} type="button" aria-pressed={topics.includes(t.id)} onClick={() => setTopics(o => o.includes(t.id) ? o.filter(x => x !== t.id) : [...o, t.id])} className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-bold ${topics.includes(t.id) ? 'bg-amber-300 text-slate-900' : 'bg-white/15'}`}>{t.emoji} {t.pt}</button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-white/80"><input type="checkbox" checked={solo} onChange={e => setSolo(e.target.checked)} className="h-5 w-5 accent-teal-400" /> Aluno joga sozinho (na Roda das Perguntas o WISE responde)</label>
        </div>
      )}
    </div>
  );
};

export default KidsLinkCard;
