import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileSignature } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { studentContractBlocker, studentContractOfferSituation, type StudentContractOffer } from '../lib/studentContract';
import StudentContractModal from './StudentContractModal';

interface Row {
    id: string;
    full_name: string;
    blockers: string[];
    offer: StudentContractOffer | null;
}

/**
 * Quem estuda hoje e não tem contrato no sistema. Sem esta lista, a direção teria
 * de abrir ficha por ficha para descobrir. Nada aparece quando não há ninguém.
 */
const StudentsWithoutContract: React.FC<{ tenantId?: string }> = ({ tenantId }) => {
    const [rows, setRows] = useState<Row[]>([]);
    const [failed, setFailed] = useState(false);
    const [openStudent, setOpenStudent] = useState<string | null>(null);

    const load = useCallback(async () => {
        const { data, error } = await supabase.rpc('list_students_without_contract', { p_tenant: tenantId ?? null });
        if (error || data?.ok !== true || !Array.isArray(data.students)) {
            setFailed(true);
            return;
        }
        setFailed(false);
        setRows(data.students as Row[]);
    }, [tenantId]);

    useEffect(() => { void load(); }, [load]);

    if (failed) {
        return <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">Não foi possível carregar os alunos sem contrato.</p>;
    }
    if (rows.length === 0) return null;

    return (
        <section data-tour="contracts-without-contract" aria-label="Alunos sem contrato no sistema" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 shadow-xs">
            <h4 className="flex items-center gap-2 text-sm font-black text-brand-text">
                <AlertTriangle size={16} className="shrink-0 text-amber-500" aria-hidden="true" />
                {rows.length === 1 ? '1 aluno estuda sem contrato no sistema' : `${rows.length} alunos estudam sem contrato no sistema`}
            </h4>
            <p className="mt-1 text-xs text-brand-muted">Gere o contrato e o aluno assina por um link no WhatsApp. Nada muda em valor, vencimento ou agenda.</p>
            <ul className="mt-3 divide-y divide-brand-border">
                {rows.map(row => {
                    const situation = row.offer ? studentContractOfferSituation(row.offer) : null;
                    return (
                        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                            <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-brand-text">{row.full_name}</p>
                                <p className="text-[11px] text-brand-muted">
                                    {situation ? situation.label : row.blockers.length > 0 ? studentContractBlocker(row.blockers[0]) : 'Contrato ainda não gerado'}
                                </p>
                            </div>
                            <button type="button" onClick={() => setOpenStudent(row.id)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-brand-border bg-brand-surface px-3 py-2 text-[11px] font-black text-brand-text hover:bg-brand-surface-2">
                                <FileSignature size={13} aria-hidden="true" /> {situation ? 'Ver' : row.blockers.length > 0 ? 'Ver o que falta' : 'Gerar contrato'}
                            </button>
                        </li>
                    );
                })}
            </ul>
            {openStudent && <StudentContractModal studentId={openStudent} onClose={() => setOpenStudent(null)} onChanged={() => void load()} />}
        </section>
    );
};

export default StudentsWithoutContract;
