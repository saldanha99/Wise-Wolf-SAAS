import { describe, expect, it } from 'vitest';
import {
  hubAnnualPrice,
  hubAnnualSavings,
  hubCommissionBase,
  hubEffectiveAnnualRatePct,
  hubInstallmentOptions,
  parseHubInstallmentConfig,
} from '../../supabase/functions/_shared/hub-pricing';
import { withHubPricingPreview } from './hubPricingPreview';
import type { HubPlan } from './types';

describe('hub pricing', () => {
  it('anual = 12x o mensal com o desconto (espelha private.hub_annual_price)', () => {
    expect(hubAnnualPrice(79, 2)).toBe(929.04);
    expect(hubAnnualPrice(79, 20)).toBe(758.4);
    expect(hubAnnualPrice(249, 20)).toBe(2390.4);
    expect(hubAnnualPrice(597, 20)).toBe(5731.2);
    expect(hubAnnualPrice(249, 2)).toBe(2928.24);
    expect(hubAnnualPrice(79, 0)).toBe(948);
    expect(hubAnnualPrice(79, 90)).toBe(474);
    expect(hubAnnualPrice(0, 2)).toBeNull();
    expect(hubAnnualSavings(79, 929.04)).toBe(18.96);
  });

  it('parcelamento: 1x sem juros, demais pela tabela Price, total = parcela x n', () => {
    const options = hubInstallmentOptions(929.04, { max: 12, monthlyRatePct: 2.99 });
    expect(options).toHaveLength(12);
    expect(options[0]).toEqual({ count: 1, installmentValue: 929.04, total: 929.04, interest: 0 });
    const twelve = options[11];
    expect(twelve.installmentValue).toBe(93.28);
    expect(twelve.total).toBe(1119.36);
    expect(twelve.interest).toBe(190.32);
    for (const option of options) {
      expect(option.total).toBeCloseTo(option.installmentValue * option.count, 2);
      expect(option.total).toBeGreaterThanOrEqual(929.04);
    }
    expect(hubCommissionBase(twelve)).toBe(929.04);
    expect(hubEffectiveAnnualRatePct(2.99)).toBe(42.41);
    expect(hubEffectiveAnnualRatePct(0)).toBe(0);
  });

  it('taxa zero divide sem juros e arredonda a parcela para cima', () => {
    const options = hubInstallmentOptions(100, { max: 3, monthlyRatePct: 0 });
    expect(options.map((option) => option.installmentValue)).toEqual([100, 50, 33.34]);
    expect(options[2].total).toBe(100.02);
  });

  it('config do banco nasce desligada sem taxa definida', () => {
    expect(parseHubInstallmentConfig(undefined)).toEqual({ enabled: false, max: 12, monthlyRatePct: null });
    expect(parseHubInstallmentConfig({ enabled: true, max: 12, monthly_rate_pct: null }).enabled).toBe(false);
    expect(parseHubInstallmentConfig({ enabled: true, max: 24, monthly_rate_pct: 1.99 })).toEqual({ enabled: true, max: 12, monthlyRatePct: 1.99 });
  });

  it('prévia de staging troca só os planos pagos novos', () => {
    const base: HubPlan = { id: '1', code: 'PROFESSOR_PRO', name: 'Pro', description: null, audience: 'EDUCATOR', price_monthly: 59, price_yearly: 590, trial_days: 0, features: ['A', 'Anual: 2 meses grátis'], metadata: {}, product_family: 'HUB_CORE' };
    expect(withHubPricingPreview(base, false)).toBe(base);
    const preview = withHubPricingPreview(base, true);
    expect(preview.price_monthly).toBe(79);
    expect(preview.price_yearly).toBe(758.4);
    expect(preview.features).toEqual(['A']);
    expect(withHubPricingPreview({ ...base, code: 'DISCOVERY' }, true).price_monthly).toBe(59);
  });
});
