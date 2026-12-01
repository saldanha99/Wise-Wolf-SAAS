import { describe, expect, it } from 'vitest';
import { isTurboStatusUnknown } from './turboStatus';

describe('isTurboStatusUnknown', () => {
  it('trata a recusa do servidor como desconhecido, nunca como bloqueado', () => {
    expect(isTurboStatusUnknown({ active: false, status: 'UNKNOWN', blocked_by: 'sem_permissao' })).toBe(true);
    expect(isTurboStatusUnknown({ active: false, blocked_by: 'professor_invalido' })).toBe(true);
    expect(isTurboStatusUnknown({ active: false, blocked_by: 'data_invalida' })).toBe(true);
    expect(isTurboStatusUnknown(null)).toBe(true);
    expect(isTurboStatusUnknown(undefined)).toBe(true);
    expect(isTurboStatusUnknown({ active: false })).toBe(true);
  });

  it('status calculado continua valendo, inclusive bloqueado de verdade', () => {
    expect(isTurboStatusUnknown({ active: false, status: 'BUILDING', blocked_by: 'ofensiva', days_clean: 19 })).toBe(false);
    expect(isTurboStatusUnknown({ active: false, status: 'BUILDING', blocked_by: 'ofensiva', days_clean: 0 })).toBe(false);
    expect(isTurboStatusUnknown({ active: false, status: 'INELIGIBLE_STUDENTS', blocked_by: 'carteira', days_clean: 40 })).toBe(false);
    expect(isTurboStatusUnknown({ active: true, status: 'ACTIVE', blocked_by: null, days_clean: 45 })).toBe(false);
    expect(isTurboStatusUnknown({ active: false, status: 'SUSPENDED', blocked_by: 'conflito', days_clean: 12 })).toBe(false);
  });
});
