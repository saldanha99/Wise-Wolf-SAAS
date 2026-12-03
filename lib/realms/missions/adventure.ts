// Camada de aventura (doc 03): regiões abertas por progresso, achados do percurso e baús laterais.
// Tudo derivado do progresso das missões (sem campo novo no save).
import type { GameState } from '../state';
import { REGION_IMAGE, type RegionId } from '../portraits';
import { CHESTS, CHEST_AFTER } from './chests';
import { CAMPAIGN, progressOf } from './pilot';
import type { Bi, Keepsake, MissionDef, MissionKey } from './types';

export interface RegionDef { id: RegionId; name: Bi; /** Missão que abre a região (null = aberta desde o início). */ opensAfter: MissionKey | null }

/** Ordem do mapa da aventura. A ponte troca de imagem quando a M09 termina. */
export const REGIONS: RegionDef[] = [
  { id: 'bakerySquare', name: { en: 'Bakery Square', pt: 'Praça da Padaria' }, opensAfter: null },
  { id: 'gate', name: { en: 'The Gate and the Houses', pt: 'Portão e casas' }, opensAfter: 'M01' },
  { id: 'river', name: { en: 'The River', pt: 'Beira do rio' }, opensAfter: 'M03' },
  { id: 'orchard', name: { en: 'The Orchard', pt: 'Pomar' }, opensAfter: 'M04' },
  { id: 'bakeryInside', name: { en: 'Momo’s Bakery', pt: 'Padaria do Momo' }, opensAfter: 'M05' },
  { id: 'lanternGarden', name: { en: 'The Lantern Garden', pt: 'Jardim das lanternas' }, opensAfter: 'M06' },
  { id: 'bridgeClosed', name: { en: 'The Crystal Bridge', pt: 'Ponte de Cristal' }, opensAfter: 'M08' },
  { id: 'festival', name: { en: 'The Lantern Festival', pt: 'Festival das Lanternas' }, opensAfter: 'M09' },
];

const passed = (s: GameState, id: MissionKey) => { const p = progressOf(s, id); return p.done && p.rewarded; };

export const regionOpen = (s: GameState, r: RegionDef) => r.opensAfter === null || passed(s, r.opensAfter);

export function regionImage(s: GameState, r: RegionDef): string {
  if (r.id === 'bridgeClosed' && passed(s, 'M09')) return REGION_IMAGE.bridgeOpen;
  return REGION_IMAGE[r.id];
}

/** Missão que abre uma região fechada (para "Termine … para abrir"). */
export const opener = (r: RegionDef): MissionDef | undefined => CAMPAIGN.find(m => m.id === r.opensAfter);

/** Baús que já podem ser abertos (missão anterior concluída) e ainda estão fechados. */
export function chestsReady(s: GameState): MissionDef[] {
  return CHESTS.filter(c => passed(s, CHEST_AFTER[c.id]!) && !passed(s, c.id));
}
export const chestOpened = (s: GameState, id: MissionKey) => passed(s, id);

/** Achados do percurso: missões e baús concluídos que deixam lembrança. */
export function keepsakes(s: GameState): Keepsake[] {
  return [...CAMPAIGN, ...CHESTS].filter(m => m.reward.keepsake && passed(s, m.id)).map(m => m.reward.keepsake!);
}
