// Liga a missão-piloto M01 ao mundo: quem fala, destino do diário, seta, portão e recompensa única.
import { NPCS, SPOTS, type NpcId, type Point } from '../data';
import { completeMission, give, has, isDone, type GameState } from '../state';
import { currentNpc, currentStep, fillBi, newProgress } from './engine';
import { M01 } from './m01';
import type { Bi, MissionProgress } from './types';

export const npcName = (id: NpcId) => NPCS.find(n => n.id === id)!.name;

/** Progresso do piloto, criado na hora se o save ainda não tem (save antigo = revisão). */
export function pilotOf(s: GameState): MissionProgress {
  return s.missions?.M01 ?? newProgress('M01', isDone(s, 'm1'));
}

export const withPilot = (s: GameState, p: MissionProgress): GameState => ({ ...s, rev: 2, missions: { ...(s.missions ?? {}), M01: p } });

/** Partida nova: o piloto é o caminho obrigatório. Save antigo: o piloto fica como revisão opcional. */
export const pilotRequired = (s: GameState) => { const p = pilotOf(s); return !p.done && !p.review; };
export const pilotRunning = (s: GameState) => { const p = pilotOf(s); return p.started && !p.done; };

export interface BiLine { who: string; text: string; pt?: string }

export type PilotRoute =
  | { kind: 'activity' }
  | { kind: 'offer-review' }
  | { kind: 'lines'; lines: BiLine[] }
  | null;

const destination = (who: NpcId): Bi => (who === 'rowan'
  ? { en: 'Talk to Rowan.', pt: 'Fale com o Rowan.' }
  : { en: `Talk to ${npcName(who)}.`, pt: `Fale com ${who === 'hana' ? 'a' : 'o'} ${npcName(who)}.` });

/** O que acontece ao falar com um morador enquanto o piloto está em jogo. Null = conversa de sempre. */
export function pilotRoute(s: GameState, npc: NpcId): PilotRoute {
  const p = pilotOf(s);
  if (p.done) return null;
  if (p.review && !p.started) return npc === 'rowan' ? { kind: 'offer-review' } : null;
  const target = p.started ? currentNpc(M01, p) : 'rowan';
  if (npc === target) return { kind: 'activity' };
  const d = pilotObjective(s) ?? destination(target ?? 'rowan');
  // Morador fora da sequência: diálogo ambiental + destino atual. Não marca prova nem recompensa.
  return { kind: 'lines', lines: [{ who: npcName(npc), text: 'Hello!', pt: 'Olá!' }, { who: 'WISE', text: d.en, pt: d.pt }] };
}

/** Objetivo do diário (EN/PT). Null = objetivo das missões antigas. */
export function pilotObjective(s: GameState): Bi | null {
  const p = pilotOf(s);
  if (p.done) return isDone(s, 'm1') && !s.flags.gate_seen ? { en: 'Go to the gate.', pt: 'Vá até o portão.' } : null;
  if (p.review && !p.started) return null;
  const st = p.started ? currentStep(M01, p) : null;
  if (st?.goTo && p.variant === 0) return st.goTo;
  return destination((p.started ? currentNpc(M01, p) : 'rowan') ?? 'rowan');
}

export function pilotTarget(s: GameState): Point | null {
  const p = pilotOf(s);
  if (p.done) return !s.flags.gate_seen ? SPOTS.gate : null;
  if (p.review && !p.started) return null;
  const who = (p.started ? currentNpc(M01, p) : 'rowan') ?? 'rowan';
  return NPCS.find(n => n.id === who)!.pos;
}

/**
 * Conclusão: passe carimbado, mapa e 5 moedas UMA vez (clique duplo, reabrir o Kai ou sincronizar não repetem).
 * Revisão de save antigo: o mapa e as moedas da apresentação antiga não se repetem.
 */
export function finishPilot(s: GameState): { state: GameState; lines: BiLine[]; rewards: { item?: 'map'; coins: number }[] } {
  const p = pilotOf(s);
  if (!p.done || p.rewarded) return { state: s, lines: [], rewards: [] };
  let next = s;
  const rewards: { item?: 'map'; coins: number }[] = [];
  // O passe NÃO vai para o inventário: o jogo antigo quebra a mochila com item que não conhece (Revisor 02/12).
  // A mochila mostra o passe carimbado a partir de `missions.M01.done`.
  if (!p.review) {
    if (!has(next, 'map')) { next = give(next, 'map'); rewards.push({ item: 'map', coins: 0 }); }
    next = { ...next, petals: next.petals + M01.reward.coins };
    rewards.push({ coins: M01.reward.coins });
  }
  // A apresentação antiga (m1) fica cumprida para as missões seguintes continuarem.
  if (!isDone(next, 'm1')) next = completeMission(next, 'm1', 0);
  next = withPilot(next, { ...p, rewarded: true });
  const closing = p.review ? M01.closing.filter(c => c.who !== 'rowan') : M01.closing; // revisão: sem "Take this map."
  const lines = closing.map(c => { const b = fillBi(c.line, p.name); return { who: c.who === 'WISE' ? 'WISE' : npcName(c.who), text: b.en, pt: b.pt }; });
  return { state: next, lines, rewards };
}

/** Portão (fim do piloto): enquanto a M02 não existe, mostra a mensagem de continuidade. */
export function gateLines(s: GameState): BiLine[] {
  const p = pilotOf(s);
  if (!p.done) return [{ who: 'WISE', text: 'Get your explorer pass first. Talk to Rowan.', pt: 'Primeiro pegue o seu passe de explorador. Fale com o Rowan.' }];
  return [{ who: 'WISE', text: M01.next.instruction.en, pt: M01.next.instruction.pt }];
}
