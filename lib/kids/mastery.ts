// Domínio por habilidade do iZolve Kids.
//
// Regras pedagógicas (não de velocidade):
// - uma resposta certa nunca basta para "dominado";
// - certo sozinho vale mais que certo com dica, com ajuda do professor ou depois
//   de várias tentativas;
// - "dominado" exige várias observações, em mecânicas diferentes e em mais de uma aula;
// - tempo de reação não entra na conta.

import type { KidsLevel, SkillId } from './content';
import { LEVELS } from './content';

export type Support = 'independent' | 'hint' | 'teacher' | 'retries';

export interface Observation {
  at: number;
  correct: boolean;
  support: Support;
  mechanic: string;
  lessonId: string;
}

export interface SkillRecord {
  skill: SkillId;
  observations: Observation[];
  masteredAt: number | null;
}

export type SkillState = 'not_introduced' | 'learning' | 'practicing' | 'developing' | 'mastered' | 'review';

export const STATE_LABELS: Record<SkillState, { en: string; pt: string }> = {
  not_introduced: { en: 'Not introduced', pt: 'Não apresentado' },
  learning: { en: 'Learning', pt: 'Aprendendo' },
  practicing: { en: 'Practicing', pt: 'Praticando' },
  developing: { en: 'Developing independence', pt: 'Ganhando autonomia' },
  mastered: { en: 'Demonstrated mastery', pt: 'Domínio demonstrado' },
  review: { en: 'Review recommended', pt: 'Revisar' },
};

const WEIGHT: Record<Support, number> = { independent: 1, hint: 0.6, retries: 0.5, teacher: 0.4 };
const WINDOW = 12;
const KEEP = 40;
const REVIEW_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

export const emptyRecord = (skill: SkillId): SkillRecord => ({ skill, observations: [], masteredAt: null });

function recent(record: SkillRecord): Observation[] {
  return record.observations.slice(-WINDOW);
}

/** Pontuação 0–1 ponderada pelo apoio recebido. */
export function skillScore(record: SkillRecord): number {
  const obs = recent(record);
  if (!obs.length) return 0;
  return obs.reduce((sum, o) => sum + (o.correct ? WEIGHT[o.support] : 0), 0) / obs.length;
}

function meetsMastery(record: SkillRecord): boolean {
  const obs = recent(record);
  if (obs.length < 6) return false;
  const independent = obs.filter(o => o.correct && o.support === 'independent').length;
  const mechanics = new Set(obs.filter(o => o.correct).map(o => o.mechanic)).size;
  const lessons = new Set(obs.map(o => o.lessonId)).size;
  return independent / obs.length >= 0.8 && mechanics >= 3 && lessons >= 2;
}

export function skillState(record: SkillRecord | undefined, now: number = Date.now()): SkillState {
  if (!record || record.observations.length === 0) return 'not_introduced';
  const obs = recent(record);
  const last = obs[obs.length - 1];
  if (record.masteredAt) {
    const lastTwo = obs.slice(-2);
    const slipped = lastTwo.length === 2 && lastTwo.every(o => !o.correct);
    if (now - last.at > REVIEW_AFTER_MS || slipped) return 'review';
    if (meetsMastery(record)) return 'mastered';
  }
  if (meetsMastery(record)) return 'mastered';
  if (obs.length < 3) return 'learning';
  const score = skillScore(record);
  const independent = obs.filter(o => o.correct && o.support === 'independent').length;
  if (score >= 0.7 && independent >= 3) return 'developing';
  if (score >= 0.4) return 'practicing';
  return 'learning';
}

/** Grava uma observação sem mutar o registro original. */
export function recordObservation(record: SkillRecord, observation: Observation): SkillRecord {
  const next: SkillRecord = {
    ...record,
    observations: [...record.observations, observation].slice(-KEEP),
  };
  if (!next.masteredAt && meetsMastery(next)) next.masteredAt = observation.at;
  return next;
}

/** Converte o histórico da tentativa no tipo de apoio (o mais forte vence). */
export function supportFrom(attempts: number, usedHint: boolean, teacherHelped: boolean): Support {
  if (teacherHelped) return 'teacher';
  if (usedHint) return 'hint';
  if (attempts > 1) return 'retries';
  return 'independent';
}

/** Habilidades do nível que mais precisam de reforço, em ordem. */
export function skillsNeedingWork(level: KidsLevel, records: Partial<Record<SkillId, SkillRecord>>, now = Date.now()): SkillId[] {
  const order: Record<SkillState, number> = { review: 0, learning: 1, practicing: 2, not_introduced: 3, developing: 4, mastered: 5 };
  return [...LEVELS[level].skills]
    .filter(s => s !== 'speaking' && s !== 'listening')
    .sort((a, b) => order[skillState(records[a], now)] - order[skillState(records[b], now)]);
}

/** Sugere o próximo nível ao professor (nunca muda sozinho). */
export function suggestNextLevel(level: KidsLevel, records: Partial<Record<SkillId, SkillRecord>>, now = Date.now()): boolean {
  if (level === 5) return false;
  const skills = LEVELS[level].skills.filter(s => s !== 'speaking');
  const ready = skills.filter(s => ['developing', 'mastered'].includes(skillState(records[s], now))).length;
  return ready / skills.length >= 0.7;
}
