import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { downloadTeacherOnboardingGuide } from './teacherOnboardingMedia';

interface Assignment {
    version_id: string;
    version: number;
    media_path: string;
    completed_at: string | null;
}

export default function TeacherOnboardingProtocol() {
    const [assignments, setAssignments] = useState<Assignment[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);

    useEffect(() => {
        let current = true;

        async function load() {
            const result = await supabase.rpc('my_teacher_onboarding');
            if (!current) return;
            if (result.error) {
                setError('Não foi possível carregar o protocolo de entrada.');
                return;
            }
            setAssignments(result.data ?? []);
        }

        void load();
        return () => { current = false; };
    }, [reload]);

    async function download(assignment: Assignment) {
        setBusy(true);
        setError('');
        try {
            await downloadTeacherOnboardingGuide(assignment.media_path, assignment.version);
        } catch {
            setError('Não foi possível baixar o guia. Tente novamente.');
        } finally {
            setBusy(false);
        }
    }

    async function complete(assignment: Assignment) {
        setBusy(true);
        setError('');
        try {
            const result = await supabase.rpc('complete_teacher_onboarding', { p_version_id: assignment.version_id });
            if (result.error || typeof result.data !== 'string') throw new Error('completion_failed');
            setAssignments(previous => previous.map(item => item.version_id === assignment.version_id
                ? { ...item, completed_at: result.data }
                : item));
        } catch {
            setError('Não foi possível registrar a conclusão. Tente novamente.');
        } finally {
            setBusy(false);
        }
    }

    if (!assignments.length && !error) return null;

    return (
        <section data-tour="teacher-onboarding" aria-label="Protocolo de entrada do professor" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="font-bold">Protocolo de entrada do professor</h2>
            {error && (
                <div role="alert" className="text-sm text-rose-700 dark:text-rose-300">
                    {error}{' '}
                    <button type="button" className="underline" disabled={busy} onClick={() => {
                        setError('');
                        setReload(value => value + 1);
                    }}>Atualizar protocolo</button>
                </div>
            )}
            {assignments.map(assignment => (
                <div className="flex flex-wrap items-center gap-3 text-sm" key={assignment.version_id}>
                    <span>Versão {assignment.version}</span>
                    <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void download(assignment)}>
                        Baixar guia em PDF
                    </button>
                    {assignment.completed_at ? <span>Concluído</span> : (
                        <button type="button" className="rounded-lg bg-violet-700 px-3 py-2 font-bold text-white" disabled={busy} onClick={() => void complete(assignment)}>
                            Confirmar leitura
                        </button>
                    )}
                </div>
            ))}
        </section>
    );
}
