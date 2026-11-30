import type { HubPlan } from './types';
import {
  hubAnnualPrice,
  parseHubInstallmentConfig,
  type HubInstallmentConfig,
} from '../../supabase/functions/_shared/hub-pricing';

/**
 * Prévia de preços SÓ para o staging (build com VITE_HUB_PRICING_PREVIEW=true):
 * mostra os preços novos e o parcelamento sem mudar o banco e sem gerar cobrança.
 * Em produção é desligada e tudo vem do banco (hub_plans e hub_settings).
 */
export const HUB_PRICING_PREVIEW = import.meta.env.VITE_HUB_PRICING_PREVIEW === 'true';

// Valores aprovados em 30/11/2026. A taxa do parcelamento é um EXEMPLO até o Vinícius decidir.
const PREVIEW_MONTHLY: Record<string, number> = { PROFESSOR_PRO: 79, PROFESSOR_ESCOLA: 249, INSTITUTIONAL: 597 };
const PREVIEW_DISCOUNT_PCT = 20;
const PREVIEW_INSTALLMENTS: HubInstallmentConfig = { enabled: true, max: 12, monthlyRatePct: 2.99 };

export function withHubPricingPreview(plan: HubPlan, enabled = HUB_PRICING_PREVIEW): HubPlan {
  if (!enabled) return plan;
  const monthly = PREVIEW_MONTHLY[plan.code];
  if (!monthly) return plan;
  return {
    ...plan,
    price_monthly: monthly,
    price_yearly: hubAnnualPrice(monthly, PREVIEW_DISCOUNT_PCT),
    features: (plan.features || []).filter((feature) => feature !== 'Anual: 2 meses grátis'),
  };
}

export function hubInstallmentConfigFrom(settingsMetadata: unknown, enabled = HUB_PRICING_PREVIEW): HubInstallmentConfig {
  if (enabled) return PREVIEW_INSTALLMENTS;
  const metadata = settingsMetadata && typeof settingsMetadata === 'object' ? settingsMetadata as Record<string, unknown> : {};
  return parseHubInstallmentConfig(metadata.card_installments);
}
