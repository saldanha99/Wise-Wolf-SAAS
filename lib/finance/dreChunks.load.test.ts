import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ active: 0, maxActive: 0, calls: [] as string[], failOnce: new Set<string>(['2026-06']) }));
vi.mock('../supabase', () => ({
  supabase: {
    rpc: async (_fn: string, args: { p_end_month: string; p_months: number }) => {
      state.calls.push(args.p_end_month);
      state.active += 1; state.maxActive = Math.max(state.maxActive, state.active);
      await new Promise(r => setTimeout(r, 5));
      state.active -= 1;
      if (state.failOnce.delete(args.p_end_month)) return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
      return { data: { meses: [{ mes: args.p_end_month, receita_bruta: 100, resultado: 10 }], alertas: [] }, error: null };
    },
  },
}));

import { loadDre12 } from './dreChunks';

describe('DRE 12 meses em pedaços de 1 mês', () => {
  it('12 meses, no máximo 3 chamadas ao mesmo tempo, nova tentativa no tempo-limite', async () => {
    const r = await loadDre12('2026-11');
    expect(r.meses.map(m => m.mes)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(state.maxActive).toBeLessThanOrEqual(3);
    expect(state.calls.filter(c => c === '2026-06')).toHaveLength(2);
    expect(state.calls).toHaveLength(13);
    expect(r.total.receita_bruta).toBe(1200);
  });
});
