import rawMarketingPages from './hubMarketingPages.json';
import type { HubMarketingRoute } from './hubRoutes';
import { HUB_STUDIO } from './studio/flag';

export interface HubMarketingMetadata {
  segment: string;
  title: string;
  description: string;
  imagePath: string;
  imageAlt: string;
}

const STUDIO_SOCIAL_IMAGE = '/assets/hub/marketing/hub-estudio-og-20261130.png';
const STUDIO_SOCIAL_PAGES: HubMarketingRoute[] = ['overview', 'teachers', 'terms', 'privacy'];

// Com o Estúdio ligado, as páginas gerais usam a og-image com a logo oficial (mesma regra do
// scripts/generate-hub-static-html.mjs).
export const HUB_MARKETING_METADATA = (() => {
  const pages = { ...(rawMarketingPages as Record<HubMarketingRoute, HubMarketingMetadata>) };
  if (HUB_STUDIO) {
    for (const key of STUDIO_SOCIAL_PAGES) {
      pages[key] = { ...pages[key], imagePath: STUDIO_SOCIAL_IMAGE, imageAlt: 'Wise Wolf Hub — sua próxima aula, pronta em minutos' };
    }
  }
  return pages;
})();

export const HUB_NOT_FOUND_METADATA = {
  title: 'Página não encontrada | Wise Wolf Hub',
  description: 'Esta página não existe ou mudou de endereço. Continue pelo início do Wise Wolf Hub.',
} as const;
