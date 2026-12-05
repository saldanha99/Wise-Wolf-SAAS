import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../types';
import { closingReportTotal } from '../lib/teacherClosingReport';
import TeacherFinancials from './TeacherFinancials';
import TeacherPayrollReportModal from './TeacherPayrollReportModal';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc, from } }));
vi.mock('./NfIssuanceTour', () => ({ default: () => null }));
vi.mock('./TeacherPayoutDetails', () => ({ default: () => null }));
vi.mock('./TeacherPixKey', () => ({ default: () => null }));
vi.mock('./TeacherActivityReport', () => ({ default: () => null }));

const description = 'Treinamento em dezembro';
const report = {
    teacher: { name: 'Professora de teste' },
    closing: null,
    students: [],
    resumo: {
        total_alunos: 1, aulas_regulares: 1, aulas_experimentais: 4, total_aulas: 5,
        valor_aulas: 40, valor_total: 48,
        ajustes_detalhe: [{ descricao: description, valor: 8 }],
    },
};

describe('ajustes do fechamento docente', () => {
    afterEach(() => vi.restoreAllMocks());

    it('discrimina o treinamento no relatório imprimível e preserva o total apurado', async () => {
        rpc.mockResolvedValue({ data: report, error: null });
        const print = vi.spyOn(window, 'print').mockImplementation(() => {});
        render(<TeacherPayrollReportModal teacherId="teacher-test" month="2026-12" onClose={() => {}} />);

        const line = await screen.findByRole('region', { name: 'Ajustes do fechamento' });
        expect(within(line).getByText(description)).toBeVisible();
        expect(within(line).getByText('R$ 8,00')).toBeVisible();
        expect(screen.getByText('1 treinamento')).toBeVisible();
        expect(screen.getByText('R$ 48,00')).toBeVisible();
        expect(line.closest('#payroll-report-print')).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /imprimir/i }));
        expect(print).toHaveBeenCalledOnce();
    });

    it('distingue o fechamento gravado da composição atual quando os valores divergem', async () => {
        rpc.mockResolvedValue({ data: { ...report, closing: { total_amount: 56 } }, error: null });
        render(<TeacherPayrollReportModal teacherId="teacher-test" month="2026-12" onClose={() => {}} />);

        expect(await screen.findByText('Subtotal apurado em aulas e ajustes')).toBeVisible();
        expect(screen.getByText('R$ 48,00')).toBeVisible();
        expect(screen.getByText('R$ 56,00')).toBeVisible();
        expect(screen.getByText(/entre a apuração atual e o fechamento gravado/)).toBeVisible();
    });

    it('exibe o ajuste e o mesmo total no Financeiro, sem somar o ajuste duas vezes', async () => {
        rpc.mockImplementation(async (name: string) => ({
            data: name === 'get_teacher_closing_report' ? report : [{ id: 'adjustment', description, amount: 8 }],
            error: null,
        }));
        const query = {
            select: () => query, eq: () => query, gte: () => query, lt: () => query,
            order: async () => ({ data: [], error: null }),
            maybeSingle: async () => ({ data: null, error: null }),
        };
        from.mockReturnValue(query);

        render(<TeacherFinancials user={{ id: 'teacher-test' } as User} />);

        expect(await screen.findByText(description)).toBeVisible();
        expect(screen.getAllByText('R$ 48,00')).toHaveLength(2);
        expect(screen.queryByText('R$ 56,00')).not.toBeInTheDocument();
    });

    it('usa o valor apurado no card inicial e respeita um fechamento existente', () => {
        expect(closingReportTotal(report)).toBe(48);
        expect(closingReportTotal({ ...report, closing: { total_amount: 0 } })).toBe(0);
        expect(closingReportTotal(null)).toBeNull();
    });
});
