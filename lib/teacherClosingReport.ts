export interface ClosingAdjustmentDetail {
    descricao: string;
    valor: number;
}

export interface ClosingReportAmounts {
    closing?: { total_amount: number | null } | null;
    resumo?: {
        valor_total: number;
        valor_aulas?: number;
        ajustes_detalhe?: ClosingAdjustmentDetail[];
    };
}

export function closingReportTotal(report: ClosingReportAmounts | null): number | null {
    const amount = report?.closing?.total_amount ?? report?.resumo?.valor_total;
    return amount != null && Number.isFinite(Number(amount)) ? Number(amount) : null;
}

export const formatClosingAmount = (amount: number) =>
    Number(amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
