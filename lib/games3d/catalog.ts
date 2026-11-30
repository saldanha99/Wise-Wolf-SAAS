// Área de jogos 3D: catálogo dos cards, jogador (perfil do iZolve Kids, no
// aparelho) e o registro do progresso por habilidade, o mesmo que o iZolve Kids
// usa (`withObservation` + `saveProfile`). Nada vai ao servidor.

import type { KidsLevel, SkillId } from '../kids/content';
import { stageOfLevel, type KidsStage } from '../kids/topics';
import { loadProfiles, newProfile, saveProfile, withObservation, type KidsProfile } from '../kids/profile';
import type { Support } from '../kids/mastery';

export type Track = 'kids' | 'teens';

export interface GameCard {
  id: string;
  track: Track;
  title: string;
  subtitlePt: string;
  /** Rota que abre o jogo. */
  href: string;
  stages: KidsStage[];
  /** Tipo visual do card. */
  art: 'house' | 'city' | 'temple' | 'pizza' | 'sneak' | 'realms' | 'soon-zoo' | 'soon-market';
  is3d: boolean;
  minutes: string;
  status: 'new' | 'live' | 'soon' | 'teacher-link';
  topics: string[];
}

export const GAME_CARDS: GameCard[] = [
  { id: 'casa', track: 'kids', title: "Wolfie's House", subtitlePt: 'Ande pela casa, ouça e ache os objetos', href: '/jogos/casa', stages: ['A1', 'A2'], art: 'house', is3d: true, minutes: '5–8 min', status: 'new', topics: ['house', 'my_things'] },
  { id: 'izolve', track: 'kids', title: 'iZolve Kids', subtitlePt: 'Memory Temple, Roda das Perguntas e Crystal Bridge', href: '/kids', stages: ['A1', 'A2'], art: 'temple', is3d: false, minutes: '10–30 min', status: 'live', topics: [] },
  { id: 'chef', track: 'kids', title: 'Little Chef', subtitlePt: 'Ouça o pedido e monte a pizza', href: '/kids/chef', stages: ['A1'], art: 'pizza', is3d: false, minutes: '5 min', status: 'live', topics: ['food'] },
  { id: 'sneak', track: 'kids', title: 'Shadow Sneak', subtitlePt: 'Os botões são verbos: passe pelo guarda', href: '/kids/sneak', stages: ['A1', 'A2'], art: 'sneak', is3d: false, minutes: '5 min', status: 'live', topics: [] },
  { id: 'zoo', track: 'kids', title: 'Safari Park', subtitlePt: 'Em breve: animais, cores e números', href: '', stages: ['A1'], art: 'soon-zoo', is3d: true, minutes: '', status: 'soon', topics: ['animals', 'colors_numbers'] },
  { id: 'cidade', track: 'teens', title: 'Downtown Mission', subtitlePt: 'Fale com os moradores e cumpra a missão', href: '/jogos/cidade', stages: ['A1', 'A2'], art: 'city', is3d: true, minutes: '6–10 min', status: 'new', topics: ['free_time', 'time', 'food'] },
  { id: 'realms', track: 'teens', title: 'The Forgotten Realms', subtitlePt: 'RPG em inglês, com sala de 2 jogadores', href: '/realms', stages: ['A1', 'A2'], art: 'realms', is3d: false, minutes: '15+ min', status: 'teacher-link', topics: [] },
  { id: 'market', track: 'teens', title: 'Night Market', subtitlePt: 'Em breve: comprar, pechinchar e pedir', href: '', stages: ['A2'], art: 'soon-market', is3d: true, minutes: '', status: 'soon', topics: ['food', 'free_time'] },
];

export function cardsFor(track: Track): GameCard[] {
  return GAME_CARDS.filter(c => c.track === track);
}

/** Lê `?nivel=A1|A2|1..5` do link do professor. */
export function levelFromQuery(search: string): KidsLevel | null {
  const raw = new URLSearchParams(search).get('nivel')?.trim().toUpperCase();
  if (!raw) return null;
  if (raw === 'A1') return 1;
  if (raw === 'A2') return 4;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? (n as KidsLevel) : null;
}

export const stageLabel = (level: KidsLevel) => {
  const stage = stageOfLevel(level);
  const step = stage === 'A1' ? level : level - 3;
  return `${stage} · etapa ${step}`;
};

const LAST_KEY = 'wisewolf.jogos.last.v1';

export function currentPlayer(): KidsProfile | null {
  const profiles = loadProfiles();
  if (!profiles.length) return null;
  let lastId: string | null = null;
  try { lastId = window.localStorage.getItem(`${LAST_KEY}:player`); } catch { /* sem storage */ }
  return profiles.find(p => p.id === lastId) ?? profiles[0];
}

export function choosePlayer(id: string) {
  try { window.localStorage.setItem(`${LAST_KEY}:player`, id); } catch { /* sem storage */ }
}

export function createPlayer(name: string, level: KidsLevel): KidsProfile {
  const p = newProfile(name, level);
  saveProfile(p);
  choosePlayer(p.id);
  return p;
}

export function lastGame(): string | null {
  try { return window.localStorage.getItem(`${LAST_KEY}:game`); } catch { return null; }
}

export function rememberGame(id: string) {
  try { window.localStorage.setItem(`${LAST_KEY}:game`, id); } catch { /* sem storage */ }
}

/**
 * Registra uma resposta no domínio por habilidade e soma cristal no acerto
 * sozinho. Devolve o perfil novo (já salvo). Sem jogador, não grava nada.
 */
export function recordGameAnswer(
  profile: KidsProfile | null,
  args: { skills: SkillId[]; correct: boolean; support: Support; mechanic: string; sessionId: string },
): KidsProfile | null {
  if (!profile) return null;
  const at = Date.now();
  let next = profile;
  for (const skill of args.skills) {
    next = withObservation(next, skill, { at, correct: args.correct, support: args.support, mechanic: args.mechanic, lessonId: args.sessionId });
  }
  next = {
    ...next,
    crystals: next.crystals + (args.correct && args.support === 'independent' ? 1 : 0),
    lastPlayedAt: at,
  };
  saveProfile(next);
  return next;
}

/** Conclui a sessão: conta uma "aula" e a missão (uma vez por id). */
export function finishGameSession(profile: KidsProfile | null, missionId: string): KidsProfile | null {
  if (!profile) return null;
  const next: KidsProfile = {
    ...profile,
    lessons: profile.lessons + 1,
    completedMissions: profile.completedMissions.includes(missionId) ? profile.completedMissions : [...profile.completedMissions, missionId],
    lastPlayedAt: Date.now(),
  };
  saveProfile(next);
  return next;
}
