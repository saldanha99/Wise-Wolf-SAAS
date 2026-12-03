// Campanha de missões em dados (M01 → M02 → …): quem fala, destino do diário, seta, portão e recompensa única.
// Nome do arquivo mantido (era só o piloto M01); a regra agora vale para qualquer missão da CAMPAIGN.
import { NPCS, SPOTS, type NpcId, type Point } from '../data';
import { completeMission, give, has, isDone, setFlag, type GameState } from '../state';
import { currentNpc, currentStep, fillBi, newProgress } from './engine';
import { M01 } from './m01';
import { M02 } from './m02';
import { M03 } from './m03';
import { M04 } from './m04';
import { M05 } from './m05';
import { M06 } from './m06';
import { M07 } from './m07';
import { M08 } from './m08';
import { M09 } from './m09';
import { CHESTS } from './chests';
import type { Bi, MissionDef, MissionKey, MissionProgress } from './types';

/** Ordem do currículo (doc 02). Missão nova entra aqui. Cada uma só abre com a anterior concluída. */
export const CAMPAIGN: MissionDef[] = [M01, M02, M03, M04, M05, M06, M07, M08, M09];
export const missionDef = (id: MissionKey) => (CAMPAIGN.find(m => m.id === id) ?? CHESTS.find(m => m.id === id))!;

export const npcName = (id: NpcId) => NPCS.find(n => n.id === id)!.name;

export function progressOf(s: GameState, id: MissionKey): MissionProgress {
  return s.missions?.[id] ?? newProgress(id, id === 'M01' && isDone(s, 'm1'));
}
export const withProgress = (s: GameState, p: MissionProgress): GameState => ({ ...s, rev: 2, missions: { ...(s.missions ?? {}), [p.id]: p } });

/** Compatibilidade: o piloto M01. */
export const pilotOf = (s: GameState) => progressOf(s, 'M01');
export const withPilot = withProgress;

/**
 * Missão em jogo. Save antigo que ainda não abriu a revisão da M01: nenhuma (as missões antigas seguem).
 * Depois da M01, a primeira missão da campanha ainda não concluída.
 */
export function activeMission(s: GameState): { def: MissionDef; progress: MissionProgress } | null {
  const p1 = pilotOf(s);
  if (!p1.done) return p1.review && !p1.started ? null : { def: M01, progress: p1 };
  for (const def of CAMPAIGN.slice(1)) {
    const p = progressOf(s, def.id);
    if (!p.done || !p.rewarded) return { def, progress: p };
  }
  return null;
}

/** Idade FICTÍCIA do cartão (6–9), estável por save e missão. Nunca a idade da criança. */
export function ageCardFor(s: GameState, id: MissionKey): number {
  let h = 7;
  for (const c of `${s.nickname}:${id}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 6 + (h % 4);
}

/** Ao abrir a 1ª atividade: marca começada, copia o apelido e entrega o cartão de idade (M02). */
export function ensureStarted(s: GameState, def: MissionDef): GameState {
  const p = progressOf(s, def.id);
  if (def.id === 'M01') return s;
  if (p.started) return def.ageCard && p.age === undefined ? withProgress(s, { ...p, age: ageCardFor(s, def.id) }) : s;
  return withProgress(s, { ...p, started: true, name: pilotOf(s).name || s.nickname, age: def.ageCard ? ageCardFor(s, def.id) : p.age });
}

export interface BiLine { who: string; text: string; pt?: string }

export type PilotRoute =
  | { kind: 'activity' }
  | { kind: 'offer-review' }
  | { kind: 'lines'; lines: BiLine[] }
  | null;

const destination = (who: NpcId): Bi => (who === 'rowan'
  ? { en: 'Talk to Rowan.', pt: 'Fale com o Rowan.' }
  : { en: `Talk to ${npcName(who)}.`, pt: `Fale com ${who === 'hana' || who === 'aya' || who === 'mei' ? 'a' : 'o'} ${npcName(who)}.` });

/** Morador da etapa atual. Null = a missão acontece num lugar do mapa (`at`), não com um morador. */
const targetOf = (a: { def: MissionDef; progress: MissionProgress }): NpcId | null =>
  a.def.at ? null : (a.progress.started ? currentNpc(a.def, a.progress) : a.def.giver) ?? a.def.giver;

/** Destino do diário quando a missão é num lugar do mapa. */
const spotDestination = (def: MissionDef): Bi => def.startGoTo ?? { en: 'Go to the Crystal Bridge.', pt: 'Vá até a Ponte de Cristal.' };

/** A missão em jogo acontece neste lugar do mapa (M09: a ponte). */
export function spotRoute(s: GameState, spot: string): boolean {
  const a = activeMission(s);
  return !!a && a.def.at === spot;
}

/** O que acontece ao falar com um morador enquanto uma missão em dados está em jogo. Null = conversa de sempre. */
export function pilotRoute(s: GameState, npc: NpcId): PilotRoute {
  const p1 = pilotOf(s);
  if (!p1.done && p1.review && !p1.started) return npc === 'rowan' ? { kind: 'offer-review' } : null;
  const a = activeMission(s);
  if (!a) return null;
  if (npc === targetOf(a)) return { kind: 'activity' };
  const t = targetOf(a);
  const d = pilotObjective(s) ?? (t ? destination(t) : spotDestination(a.def));
  // Morador fora da sequência: diálogo ambiental + destino atual. Não marca prova nem recompensa.
  return { kind: 'lines', lines: [{ who: npcName(npc), text: 'Hello!', pt: 'Olá!' }, { who: 'WISE', text: d.en, pt: d.pt }] };
}

/** Objetivo do diário (EN/PT). Null = objetivo das missões antigas. */
export function pilotObjective(s: GameState): Bi | null {
  const a = activeMission(s);
  if (!a) return pilotOf(s).done && !s.flags.gate_seen && !progressOf(s, 'M02').done ? { en: 'Go to the gate.', pt: 'Vá até o portão.' } : null;
  if (a.def.at) return spotDestination(a.def);
  if (!a.progress.started && a.def.id !== 'M01') return a.def.startGoTo ?? destination(a.def.giver);
  const st = a.progress.started ? currentStep(a.def, a.progress) : null;
  if (st?.goTo && a.progress.variant === 0) return fillBi(st.goTo, a.progress.name, a.progress.age);
  return destination(targetOf(a) ?? a.def.giver);
}

export function pilotTarget(s: GameState): Point | null {
  const a = activeMission(s);
  if (!a) return pilotOf(s).done && !s.flags.gate_seen && !progressOf(s, 'M02').done ? SPOTS.gate : null;
  if (a.def.at) return SPOTS[a.def.at];
  return NPCS.find(n => n.id === targetOf(a))!.pos;
}

/**
 * Conclusão de uma missão: recompensa UMA vez (clique duplo, reabrir o morador ou sincronizar não repetem).
 * M01 em revisão de save antigo: o mapa e as moedas da apresentação antiga não se repetem.
 */
export function finishMission(s: GameState, id: MissionKey): { state: GameState; lines: BiLine[]; rewards: { item?: 'map'; coins: number }[] } {
  const def = missionDef(id);
  const p = progressOf(s, id);
  if (!p.done || p.rewarded) return { state: s, lines: [], rewards: [] };
  let next = s;
  const rewards: { item?: 'map'; coins: number }[] = [];
  // O passe da M01 NÃO vai para o inventário: o jogo antigo quebra a mochila com item que não conhece (Revisor 02/12).
  if (!p.review) {
    if (def.reward.item && !has(next, def.reward.item)) { next = give(next, def.reward.item); rewards.push({ item: def.reward.item, coins: 0 }); }
    next = { ...next, petals: next.petals + def.reward.coins };
    rewards.push({ coins: def.reward.coins });
  }
  // A apresentação antiga (m1) fica cumprida para as missões antigas continuarem.
  if (id === 'M01' && !isDone(next, 'm1')) next = completeMission(next, 'm1', 0);
  // M09: a Ponte de Cristal acorda no mapa (o tile X fica andável) — a mesma marca do jogo antigo.
  if (id === 'M09') next = setFlag(next, 'bridgeAwake');
  next = withProgress(next, { ...p, rewarded: true });
  const closing = id === 'M01' && p.review ? def.closing.filter(c => c.who !== 'rowan') : def.closing; // revisão: sem "Take this map."
  const lines = closing.map(c => { const b = fillBi(c.line, p.name, p.age); return { who: c.who === 'WISE' ? 'WISE' : npcName(c.who), text: b.en, pt: b.pt }; });
  return { state: next, lines, rewards };
}
export const finishPilot = (s: GameState) => finishMission(s, 'M01');

/** Portão: antes da M01, pede o passe; com a M02 em jogo, manda falar com o Kai; depois, continuidade. */
export function gateLines(s: GameState): BiLine[] {
  if (!pilotOf(s).done) return [{ who: 'WISE', text: 'Get your explorer pass first. Talk to Rowan.', pt: 'Primeiro pegue o seu passe de explorador. Fale com o Rowan.' }];
  const m2 = progressOf(s, 'M02');
  if (!m2.done) return [{ who: 'WISE', text: 'The gate is closed. Talk to Kai.', pt: 'O portão está fechado. Fale com o Kai.' }];
  const go = pilotObjective(s);
  if (go) return [{ who: 'WISE', text: `The gate is open. ${go.en}`, pt: `O portão está aberto. ${go.pt}` }];
  return [{ who: 'WISE', text: M09.next.instruction.en, pt: M09.next.instruction.pt }];
}
