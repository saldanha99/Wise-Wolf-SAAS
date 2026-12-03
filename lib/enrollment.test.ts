import { describe, expect, it } from 'vitest';
import {
    calculateEnrollmentQuote,
    enrollmentChargeLabel,
    normalizeEnrollmentProRataTerms,
} from './enrollment';

describe('enrollmentChargeLabel', () => {
    it('início próximo continua sendo taxa de matrícula', () => {
        expect(enrollmentChargeLabel(0)).toBe('Taxa de matrícula');
        expect(enrollmentChargeLabel(undefined)).toBe('Taxa de matrícula');
    });
    it('início distante é guarda de agenda com a matrícula inclusa', () => {
        expect(enrollmentChargeLabel(1)).toBe('Guarda de agenda (1 mês, matrícula inclusa)');
        expect(enrollmentChargeLabel(2)).toBe('Guarda de agenda (2 meses, matrícula inclusa)');
    });
});

const recurringOffer = {
    planDuration: 12,
    value: 169,
    requiresEnrollment: true,
    enrollmentFee: 49,
    firstBillingDate: '2026-09-10',
};

describe('atribuição direta no checkout', () => {
    it.each([0, 49])('mantém a taxa escolhida de R$ %s e a mensalidade', (enrollmentFee) => {
        const offer = { ...recurringOffer, enrollmentFee };
        const attributed = { ...offer, vendorId: 'fixture-affiliate' };
        expect(calculateEnrollmentQuote(attributed)).toEqual(calculateEnrollmentQuote(offer));
        expect(calculateEnrollmentQuote(attributed)).toMatchObject({
            enrollmentFee,
            dueToday: enrollmentFee,
            installmentValue: 169,
        });
    });
});

describe('pró-rata da matrícula', () => {
    it('zera um valor residual quando a opção está desativada', () => {
        const terms = normalizeEnrollmentProRataTerms({
            ...recurringOffer,
            enableProRata: false,
            proRataValue: 84.52,
        });
        const quote = calculateEnrollmentQuote({
            ...recurringOffer,
            enableProRata: false,
            proRataValue: 84.52,
        });

        expect(terms).toEqual({ enabled: false, value: 0 });
        expect(quote.proRataValue).toBe(0);
        expect(quote.dueToday).toBe(49);
        expect(quote.total).toBe(2077);
    });

    it('não habilita valor legado quando a flag está ausente', () => {
        expect(normalizeEnrollmentProRataTerms({
            ...recurringOffer,
            proRataValue: 84.52,
        })).toEqual({ enabled: false, value: 0 });
    });

    it('soma o valor proporcional somente quando a opção está ativa', () => {
        const quote = calculateEnrollmentQuote({
            ...recurringOffer,
            enableProRata: true,
            proRataValue: 84.52,
        });

        expect(quote.proRataValue).toBe(84.52);
        expect(quote.dueToday).toBe(133.52);
        expect(quote.total).toBe(2161.52);
    });
});
