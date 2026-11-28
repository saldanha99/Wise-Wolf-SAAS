// Perfil do aluno no iZolve Kids, guardado NESTE aparelho (localStorage).
//
// Entrada sem login: o aluno digita o primeiro nome ou apelido. Nada além disso
// é pedido (sem sobrenome, e-mail, telefone ou data de nascimento). O vínculo com
// a ficha do aluno na plataforma ainda não existe — o progresso fica no aparelho.

import type { KidsLevel, SkillId } from './content';
import { emptyRecord, recordObservation, type Observation, type SkillRecord } from './mastery';

export type AvatarId = 'ranger' | 'mage' | 'knight' | 'explorer';
export type CompanionId = 'wise' | 'ember' | 'glim' | 'pip';

export interface KidsProfile {
  id: string;
  name: string;
  /** Como a voz deve falar o nome (o professor ajusta). Vazio = igual ao nome. */
  spokenName: string;
  avatar: AvatarId;
  color: string;
  companion: CompanionId;
  level: KidsLevel;
  gameLevel: number;
  crystals: number;
  achievements: string[];
  completedMissions: string[];
  records: Partial<Record<SkillId, SkillRecord>>;
  objectives: SkillId[];
  lessons: number;
  createdAt: number;
  lastPlayedAt: number;
}

const KEY = 'izolve.kids.profiles.v1';

export const FAVORITE_COLORS = ['#e11d48', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];

function storage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}

export function loadProfiles(): KidsProfile[] {
  const s = storage();
  if (!s) return [];
  try {
    const parsed: unknown = JSON.parse(s.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as KidsProfile[]).filter(p => p && typeof p.id === 'string' && typeof p.name === 'string') : [];
  } catch { return []; }
}

export function saveProfile(profile: KidsProfile) {
  const s = storage();
  if (!s) return;
  const others = loadProfiles().filter(p => p.id !== profile.id);
  try { s.setItem(KEY, JSON.stringify([profile, ...others].slice(0, 12))); } catch { /* cheio: segue sem salvar */ }
}

export function deleteProfile(id: string) {
  const s = storage();
  if (!s) return;
  s.setItem(KEY, JSON.stringify(loadProfiles().filter(p => p.id !== id)));
}

export function newProfile(name: string, level: KidsLevel): KidsProfile {
  const now = Date.now();
  return {
    id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p-${now}-${Math.random().toString(36).slice(2)}`,
    name, spokenName: '', avatar: 'ranger', color: FAVORITE_COLORS[5], companion: 'wise', level,
    gameLevel: 1, crystals: 0, achievements: [], completedMissions: [], records: {}, objectives: [], lessons: 0,
    createdAt: now, lastPlayedAt: now,
  };
}

export function withObservation(profile: KidsProfile, skill: SkillId, obs: Observation): KidsProfile {
  const current = profile.records[skill] ?? emptyRecord(skill);
  return { ...profile, records: { ...profile.records, [skill]: recordObservation(current, obs) } };
}
