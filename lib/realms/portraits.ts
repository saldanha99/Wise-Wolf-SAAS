// Arte do Codex (Wise Wolf Conteúdo Pedagógico, 02/12/2026; originais em rpg-revisao/arte/, índice em INDICE.md).
// Aqui em WebP: retratos, companheiros e itens 256 px; cenários 1200 px. WebP fica fora do precache do PWA.
import type { NpcId } from './data';

const ROOT = '/assets/realms';
const BASE = `${ROOT}/piloto`;
export const PORTRAITS: Partial<Record<NpcId | 'WISE' | 'explorer', string>> = {
  rowan: `${BASE}/rowan.webp`,
  WISE: `${BASE}/wise.webp`,
  momo: `${BASE}/momo.webp`,
  hana: `${BASE}/hana.webp`,
  kai: `${BASE}/kai.webp`,
  kenji: `${BASE}/kenji-pescador.webp`,
  explorer: `${BASE}/avatar-explorador.webp`,
  aya: `${ROOT}/moradores/aya.webp`,
  mei: `${ROOT}/moradores/mei.webp`,
  yuki: `${ROOT}/moradores/yuki.webp`,
  ume: `${ROOT}/moradores/ume-lendo.webp`,
  mina: `${ROOT}/moradores/mina-pintando.webp`,
  taro: `${ROOT}/moradores/taro-dormindo.webp`,
  fern: `${ROOT}/moradores/fern.webp`,
};
export const PASS_IMAGE = { blank: `${BASE}/passe-explorador.webp`, stamped: `${BASE}/passe-explorador-carimbado.webp`, stamp: `${BASE}/carimbo-pegada.webp` };

/** Cenários por região (fundo do painel da missão; a faixa de baixo tem menos detalhe). */
export const REGION_IMAGE = {
  bakerySquare: `${ROOT}/regioes/01-praca-da-padaria.webp`,
  gate: `${ROOT}/regioes/02-portao-e-casas.webp`,
  river: `${ROOT}/regioes/04-beira-do-rio.webp`,
  orchard: `${ROOT}/regioes/05-pomar.webp`,
  bakeryInside: `${ROOT}/regioes/06-interior-da-padaria.webp`,
  lanternGarden: `${ROOT}/regioes/07-jardim-das-lanternas.webp`,
  bridgeClosed: `${ROOT}/regioes/09-ponte-fechada.webp`,
  bridgeOpen: `${ROOT}/regioes/09-ponte-aberta.webp`,
  bellStone: `${ROOT}/regioes/extra-pedra-do-sino.webp`,
  festival: `${ROOT}/regioes/final-festival.webp`,
} as const;
export type RegionId = keyof typeof REGION_IMAGE;

export const COMPANION_IMAGE = { lumi: `${ROOT}/companheiros/lumi.webp`, pebble: `${ROOT}/companheiros/pebble.webp`, sprout: `${ROOT}/companheiros/sprout.webp` };
export const ANIMAL_IMAGE = { fox: `${ROOT}/companheiros/animal-raposa.webp`, turtle: `${ROOT}/companheiros/animal-tartaruga.webp`, rabbit: `${ROOT}/companheiros/animal-coelho.webp`, chicken: `${ROOT}/companheiros/animal-galinha.webp` };
/** Itens: o nome do arquivo (sem extensão) em rpg-revisao/arte/itens/. */
export const itemImage = (file: string) => `${ROOT}/itens/${file}.webp`;
