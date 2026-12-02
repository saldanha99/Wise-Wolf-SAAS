// Arte do Codex (Wise Wolf Conteúdo Pedagógico, 02/12/2026; originais em rpg-revisao/arte/piloto/, aqui em WebP 256 px).
import type { NpcId } from './data';

const BASE = '/assets/realms/piloto';
export const PORTRAITS: Partial<Record<NpcId | 'WISE' | 'explorer', string>> = {
  rowan: `${BASE}/rowan.webp`,
  WISE: `${BASE}/wise.webp`,
  momo: `${BASE}/momo.webp`,
  hana: `${BASE}/hana.webp`,
  kai: `${BASE}/kai.webp`,
  kenji: `${BASE}/kenji-pescador.webp`,
  explorer: `${BASE}/avatar-explorador.webp`,
};
export const PASS_IMAGE = { blank: `${BASE}/passe-explorador.webp`, stamped: `${BASE}/passe-explorador-carimbado.webp`, stamp: `${BASE}/carimbo-pegada.webp` };
