// Preços do Hub: anual com desconto e parcelamento do anual no cartão.
// Fonte única da CONTA (front e edge functions importam daqui). Os VALORES
// (mensal, % de desconto, taxa do parcelamento) vêm do banco:
//   hub_plans.price_monthly / price_yearly (anual derivado por gatilho) e
//   hub_settings('default').metadata.annual_discount_pct / card_installments.
// A regra do anual espelha private.hub_annual_price (migration 20261130150000).

export interface HubInstallmentConfig {
  enabled: boolean;
  max: number;
  /** Juros ao mês (tabela Price) pagos pelo cliente. null = ainda não definido. */
  monthlyRatePct: number | null;
}

export interface HubInstallmentOption {
  count: number;
  installmentValue: number;
  total: number;
  /** Acréscimo pago pelo cliente (total - valor à vista). Fica FORA da base de comissão. */
  interest: number;
}

const cents = (value: number) => Math.round(value * 100) / 100;

export const HUB_MAX_ANNUAL_DISCOUNT_PCT = 50;
export const HUB_MAX_CARD_INSTALLMENTS = 12;

export function hubAnnualPrice(monthly: number, discountPct: number): number | null {
  if (!Number.isFinite(monthly) || monthly <= 0) return null;
  const pct = Math.min(Math.max(Number.isFinite(discountPct) ? discountPct : 0, 0), HUB_MAX_ANNUAL_DISCOUNT_PCT);
  return cents(monthly * 12 * (1 - pct / 100));
}

export function hubAnnualSavings(monthly: number, yearly: number): number {
  if (!(monthly > 0) || !(yearly > 0)) return 0;
  return Math.max(cents(monthly * 12 - yearly), 0);
}

/** Lê hub_settings.metadata.card_installments com defaults seguros (desligado). */
export function parseHubInstallmentConfig(raw: unknown): HubInstallmentConfig {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const max = Number(source.max);
  const rate = source.monthly_rate_pct ?? source.monthlyRatePct;
  const ratePct = typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && rate <= 10 ? rate : null;
  return {
    enabled: source.enabled === true && ratePct !== null,
    max: Number.isInteger(max) && max >= 1 ? Math.min(max, HUB_MAX_CARD_INSTALLMENTS) : HUB_MAX_CARD_INSTALLMENTS,
    monthlyRatePct: ratePct,
  };
}

/**
 * Parcelas do valor à vista `principal`, juros do cliente pela tabela Price.
 * 1x = à vista, sem juros. A parcela é arredondada para cima no centavo e o
 * total é parcela x n (o que o Asaas cobra com installmentValue).
 */
export function hubInstallmentOptions(principal: number, config: Pick<HubInstallmentConfig, 'max' | 'monthlyRatePct'>): HubInstallmentOption[] {
  if (!Number.isFinite(principal) || principal <= 0) return [];
  const rate = (config.monthlyRatePct ?? 0) / 100;
  const max = Math.min(Math.max(Math.trunc(config.max) || 1, 1), HUB_MAX_CARD_INSTALLMENTS);
  const options: HubInstallmentOption[] = [];
  for (let count = 1; count <= max; count += 1) {
    const raw = count === 1 || rate === 0
      ? principal / count
      : principal * rate / (1 - Math.pow(1 + rate, -count));
    const installmentValue = Math.ceil(raw * 100 - 1e-6) / 100;
    const total = cents(installmentValue * count);
    options.push({ count, installmentValue, total, interest: Math.max(cents(total - principal), 0) });
  }
  return options;
}

/** Taxa efetiva anual (CDC art. 52, II): ((1 + r)^12 - 1) x 100, 2 casas. */
export function hubEffectiveAnnualRatePct(monthlyRatePct: number): number {
  if (!Number.isFinite(monthlyRatePct) || monthlyRatePct <= 0) return 0;
  return cents((Math.pow(1 + monthlyRatePct / 100, 12) - 1) * 100);
}

/** Base da comissão de afiliado: o valor do plano, sem os juros do parcelamento. */
export function hubCommissionBase(option: Pick<HubInstallmentOption, 'total' | 'interest'>): number {
  return cents(option.total - option.interest);
}
