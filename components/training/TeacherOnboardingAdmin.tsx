import { type FormEvent, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { downloadTeacherOnboardingGuide } from './teacherOnboardingMedia';

interface Version {
    id: string;
    version: number;
    eligible_since: string;
    approved: boolean;
    has_media: boolean;
}

interface Teacher {
    id: string;
    name: string;
    joined_at: string;
}

interface AdminData {
    versions: Version[];
    teachers: Teacher[];
}

export default function TeacherOnboardingAdmin() {
    const [data, setData] = useState<AdminData>({ versions: [], teachers: [] });
    const [versionId, setVersionId] = useState('');
    const [teacherId, setTeacherId] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [reload, setReload] = useState(0);

    useEffect(() => {
        let current = true;
        async function load() {
            const result = await supabase.rpc('teacher_onboarding_admin_data');
            if (!current) return;
            if (result.error) setError('Não foi possível carregar o protocolo.');
            else setData(result.data);
        }
        void load();
        return () => { current = false; };
    }, [reload]);

    const selected = versionId ? data.versions.find(item => item.id === versionId) : data.versions[0];
    const eligible = selected && data.teachers.filter(teacher =>
        Date.parse(teacher.joined_at) >= Date.parse(selected.eligible_since));

    async function act(action: () => Promise<string>) {
        setBusy(true);
        setMessage('');
        setError('');
        try {
            setMessage(await action());
            setReload(value => value + 1);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Não foi possível completar a operação.');
        } finally {
            setBusy(false);
        }
    }

    function create(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        void act(async () => {
            const result = await supabase.rpc('create_teacher_onboarding_version', {
                p_version: Number(values.get('version')),
                p_eligible_since: `${values.get('eligible-since')}T00:00:00-03:00`,
            });
            if (result.error) throw new Error(result.error.message);
            setVersionId(result.data);
            setTeacherId('');
            return 'Rascunho disponível.';
        });
    }

    return (
        <section data-tour="teacher-onboarding-admin" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-700 dark:bg-slate-900">
            <h2 className="font-bold">Protocolo de entrada do professor</h2>
            {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
            {message && <p role="status">{message}</p>}
            <form onSubmit={create} className="flex flex-wrap items-end gap-3">
                <label>Versão<input name="version" type="number" min={1} required className="block w-24 rounded-lg border p-2 dark:bg-slate-900" /></label>
                <label>Para professores admitidos a partir de<input name="eligible-since" type="date" required className="block rounded-lg border p-2 dark:bg-slate-900" /></label>
                <button type="submit" className="rounded-lg border px-3 py-2" disabled={busy}>Criar rascunho</button>
            </form>
            {selected && (
                <div className="flex flex-wrap items-end gap-3">
                    <label>Versão do protocolo
                        <select value={selected.id} onChange={event => {
                            setVersionId(event.target.value);
                            setTeacherId('');
                        }} className="block rounded-lg border p-2 dark:bg-slate-900">
                            {data.versions.map(item => <option key={item.id} value={item.id}>{item.version} · {item.approved ? 'Aprovada' : 'Rascunho'}</option>)}
                        </select>
                    </label>
                    {!selected.has_media && !selected.approved && (
                        <label>Enviar guia em PDF
                            <input type="file" accept="application/pdf" disabled={busy} className="block" onChange={event => {
                                const file = event.currentTarget.files?.[0];
                                event.currentTarget.value = '';
                                if (!file) return;
                                void act(async () => {
                                    const result = await supabase.storage.from('teacher-onboarding-private').upload(
                                        `${selected.id}/guia.pdf`, file, { contentType: file.type, upsert: false },
                                    );
                                    if (result.error) throw new Error(result.error.message);
                                    return 'Arquivo enviado para a versão privada.';
                                });
                            }} />
                        </label>
                    )}
                    {selected.has_media && (
                        <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void act(async () => {
                            await downloadTeacherOnboardingGuide(`${selected.id}/guia.pdf`, selected.version);
                            return 'Download iniciado.';
                        })}>Baixar PDF para revisão</button>
                    )}
                    {selected.has_media && !selected.approved && (
                        <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void act(async () => {
                            const result = await supabase.rpc('approve_teacher_onboarding_version', { p_version_id: selected.id });
                            if (result.error) throw new Error(result.error.message);
                            return 'Versão aprovada. A atribuição é feita por professor.';
                        })}>Aprovar versão</button>
                    )}
                    {selected.has_media && selected.approved && (
                        <>
                            <label>Professor elegível
                                <select value={teacherId} onChange={event => setTeacherId(event.target.value)} className="block rounded-lg border p-2 dark:bg-slate-900">
                                    <option value="">Selecione</option>
                                    {eligible?.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                                </select>
                            </label>
                            <button type="button" className="rounded-lg border px-3 py-2" disabled={busy || !teacherId} onClick={() => void act(async () => {
                                const result = await supabase.rpc('assign_teacher_onboarding', {
                                    p_version_id: selected.id, p_teacher_id: teacherId,
                                });
                                if (result.error) throw new Error(result.error.message);
                                return result.data ? 'Protocolo atribuído.' : 'Nenhuma nova atribuição. Confira a elegibilidade e as atribuições anteriores.';
                            })}>Aprovar atribuição</button>
                        </>
                    )}
                </div>
            )}
        </section>
    );
}
