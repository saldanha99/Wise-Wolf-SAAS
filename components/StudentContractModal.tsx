import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, FileSignature, Loader2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
    isStudentContractContext, studentContractBlocker, studentContractCreateError, studentContractEnd,
    studentContractOfferSituation, studentContractTermLabel, type StudentContractContext, type StudentContractTerm,
} from '../lib/studentContract';
import { renewalDateLabel, renewalMoney } from '../lib/studentRenewal';

interface Props {
    studentId: string;
    onClose: () => void;
    onChanged?: () => void;
}

const fieldClass = 'mt-1 w-full rounded-xl border border-brand-border bg-brand-surface-2 px-3 py-2.5 text-sm text-brand-text outline-hidden focus:ring-2 focus:ring-brand-accent disabled:opacity-50';
const labelClass = 'block text-[10px] font-black uppercase tracking-widest text-brand-muted';
const toneClass: Record<string, string> = {
    ok: 'bg-emerald-500/10 text-emerald-600',
    wait: 'bg-amber-500/10 text-amber-600',
    bad: 'bg-red-500/10 text-red-600',
};

const TERM_OPTIONS: Array<{ id: StudentContractTerm; title: string; text: string }> = [
    { id: 1, title: 'Mensal', text: 'Renova sozinho, mês a mês. É o mais próximo de quem hoje não tem fidelidade.' },
    { id: 6, title: '6 meses', text: 'Saída antes do fim paga a multa de 30% sobre o que faltar (Cláusula 6).' },
    { id: 12, title: '12 meses', text: 'Saída antes do fim paga a multa de 30% sobre o que faltar (Cláusula 6).' },
];

/**
 * A direção gera aqui o contrato completo de quem nunca assinou no sistema. Não
 * muda valor, vencimento nem agenda: o contrato diz o que já está na ficha. Só a
 * assinatura do aluno marca o aceite.
 */
const StudentContractModal: React.FC<Props> = ({ studentId, onClose, onChanged }) => {
    const [context, setContext] = useState<StudentContractContext | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [term, setTerm] = useState<StudentContractTerm | null>(null);
    const [start, setStart] = useState('');
    const [sendLink, setSendLink] = useState(true);
    const [confirmed, setConfirmed] = useState(false);
    const [replacing, setReplacing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState<{ link: string | null; queued: boolean; last4: string | null } | null>(null);
    const [copied, setCopied] = useState(false);
    const requestId = useRef(crypto.randomUUID());

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError('');
        const { data, error: rpcError } = await supabase.rpc('get_student_contract_context', { p_student: studentId });
        if (rpcError || !isStudentContractContext(data)) {
            setContext(null);
            setLoadError(studentContractCreateError((data as { error?: string } | null)?.error));
            setLoading(false);
            return;
        }
        setContext(data);
        setStart(current => current || data.start.min);
        setLoading(false);
    }, [studentId]);

    useEffect(() => { void load(); }, [load]);

    const offer = context?.offer ?? null;
    const student = context?.student;
    const pending = offer?.status === 'PENDING_SIGNATURE';
    const showForm = Boolean(context && !student?.contract_accepted && context.blockers.length === 0 && (!pending || replacing) && !created);
    const validStart = Boolean(context && start && start >= context.start.min && start <= context.start.max);
    const ready = Boolean(term && validStart);

    const submit = async () => {
        if (!ready || !confirmed || busy) return;
        setBusy(true);
        setError('');
        const { data, error: rpcError } = await supabase.rpc('create_student_contract_offer', {
            p_student: studentId,
            p_term_months: term,
            p_contract_start: start,
            p_send_link: sendLink,
            p_request_id: requestId.current,
        });
        setBusy(false);
        setConfirmed(false);
        if (rpcError || data?.ok !== true) {
            setError(studentContractCreateError(data?.error));
            return;
        }
        setCreated({ link: typeof data.link === 'string' ? data.link : null, queued: data.queued === true, last4: data.phone_last4 ?? null });
        setReplacing(false);
        requestId.current = crypto.randomUUID();
        onChanged?.();
        await load();
    };

    const cancel = async () => {
        if (!offer || busy) return;
        setBusy(true);
        setError('');
        const { data, error: rpcError } = await supabase.rpc('cancel_student_contract_offer', { p_offer: offer.id, p_reason: null });
        setBusy(false);
        if (rpcError || data?.ok !== true) { setError(studentContractCreateError(data?.error)); return; }
        setCreated(null);
        onChanged?.();
        await load();
    };

    const copyLink = (link: string) => {
        void navigator.clipboard.writeText(link);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
    };

    const situation = offer ? studentContractOfferSituation(offer) : null;

    return (
        <div className="fixed inset-0 z-110 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="student-contract-title" className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-3xl border border-brand-border bg-brand-surface shadow-2xl" onClick={event => event.stopPropagation()}>
                <div className="flex items-center justify-between border-b border-brand-border bg-brand-surface-2/50 px-6 py-5">
                    <div className="flex items-center gap-2">
                        <FileSignature size={18} className="text-brand-accent" aria-hidden="true" />
                        <h3 id="student-contract-title" className="text-base font-black text-brand-text">Contrato do aluno</h3>
                    </div>
                    <button type="button" aria-label="Fechar" onClick={onClose} className="rounded-full p-2 text-brand-muted hover:bg-brand-surface-2"><X size={18} /></button>
                </div>

                <div className="custom-scrollbar space-y-5 overflow-y-auto p-6">
                    {loading && !context ? (
                        <div className="flex justify-center py-8"><Loader2 className="animate-spin text-brand-accent" size={24} aria-label="Carregando" /></div>
                    ) : !context || !student ? (
                        <p role="alert" className="text-sm font-bold text-red-500">{loadError}</p>
                    ) : (
                        <>
                            <section aria-label="O que vai no contrato" className="rounded-2xl border border-brand-border bg-brand-surface-2/50 p-4 text-sm text-brand-text">
                                <p className="font-bold">{student.full_name}</p>
                                <p className="mt-1 text-xs text-brand-muted">
                                    {student.monthly_fee ? `${renewalMoney(Math.round(Number(student.monthly_fee) * 100))}/mês` : 'Sem mensalidade'}
                                    {' · '}{student.due_day ? `vencimento dia ${student.due_day}` : 'sem vencimento'}
                                    {' · '}{student.weekly_lessons} aula(s) por semana
                                </p>
                                <p className="mt-1 text-xs text-brand-muted">
                                    Quem assina: <b className="text-brand-text">{context.signer.name || 'não informado'}</b>{context.signer.signed_as_guardian ? ' (responsável)' : ''}.
                                </p>
                                <p className="mt-1 text-[11px] text-brand-muted">Estes dados vêm da ficha e o contrato repete o que está nela. Para mudar valor ou frequência, use Mudar plano antes.</p>
                            </section>

                            {student.contract_accepted && (
                                <p role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs font-bold text-brand-text">
                                    Este aluno já tem contrato assinado no sistema. Veja em Contratos.
                                </p>
                            )}

                            {!student.contract_accepted && context.blockers.length > 0 && (
                                <div role="alert" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                                    <p className="flex gap-2 text-xs font-bold text-brand-text"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" /> Ainda não dá para gerar o contrato:</p>
                                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-brand-text">
                                        {context.blockers.map(code => <li key={code}>{studentContractBlocker(code)}</li>)}
                                    </ul>
                                </div>
                            )}

                            {offer && situation && offer.status === 'PENDING_SIGNATURE' && (
                                <article aria-label="Contrato aguardando assinatura" className="space-y-2 rounded-2xl border border-brand-border p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-xs font-bold text-brand-text">{studentContractTermLabel(offer.term_months)} · {renewalDateLabel(offer.contract_start)} a {renewalDateLabel(offer.contract_end)}</p>
                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${toneClass[situation.tone]}`}>{situation.label}</span>
                                    </div>
                                    <p className="text-[11px] text-brand-muted">Link vale até {new Date(offer.expires_at).toLocaleDateString('pt-BR')}. Por segurança, o link não fica guardado: para reenviar, gere outro, e o anterior deixa de valer.</p>
                                    {!replacing && (
                                        <div className="flex flex-wrap gap-2">
                                            <button type="button" onClick={() => { setReplacing(true); setCreated(null); }} className="rounded-lg border border-brand-border px-2 py-1 text-[11px] font-bold text-brand-text">Gerar outro link</button>
                                            <button type="button" disabled={busy} onClick={() => void cancel()} className="rounded-lg border border-brand-border px-2 py-1 text-[11px] font-bold text-brand-muted disabled:opacity-50">Cancelar</button>
                                        </div>
                                    )}
                                </article>
                            )}

                            {created && (
                                <div role="status" className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                                    <p className="text-xs font-black uppercase tracking-widest text-emerald-600">Contrato gerado</p>
                                    <p className="text-xs text-brand-text">
                                        {created.queued ? `O link entrou na fila do WhatsApp da escola, para o número com final ${created.last4}. ` : 'Nenhuma mensagem saiu: envie o link você. '}
                                        Nada muda no cadastro até a assinatura.
                                    </p>
                                    {created.link && (
                                        <div className="flex gap-2">
                                            <input readOnly aria-label="Link do contrato" value={created.link} className="min-w-0 flex-1 rounded-xl border border-brand-border bg-brand-surface-2 px-3 py-2.5 text-[11px] text-brand-text" />
                                            <button type="button" aria-label="Copiar link" onClick={() => copyLink(created.link!)} className="rounded-xl border border-brand-border bg-brand-surface-2 px-3 py-2.5 text-brand-muted">
                                                {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {showForm && (
                                <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
                                    <fieldset>
                                        <legend className={labelClass}>Prazo do contrato</legend>
                                        <div className="mt-2 space-y-2">
                                            {TERM_OPTIONS.map(option => (
                                                <label key={option.id} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 ${term === option.id ? 'border-brand-accent bg-brand-accent/5' : 'border-brand-border'}`}>
                                                    <input type="radio" name="contract-term" checked={term === option.id} onChange={() => { setTerm(option.id); setConfirmed(false); }} className="mt-0.5 accent-brand-accent" />
                                                    <span>
                                                        <span className="block text-xs font-bold text-brand-text">{option.title}</span>
                                                        <span className="mt-0.5 block text-[11px] text-brand-muted">{option.text}</span>
                                                    </span>
                                                </label>
                                            ))}
                                        </div>
                                    </fieldset>

                                    <label className={labelClass}>Início do contrato
                                        <input type="date" value={start} min={context.start.min} max={context.start.max} onChange={event => { setStart(event.target.value); setConfirmed(false); }} className={fieldClass} />
                                    </label>
                                    {context.start.prepaid && (
                                        <p className="text-[11px] text-brand-muted">Este aluno pagou adiantado até {renewalDateLabel(student.paid_through)}. O contrato só fala em parcelas mensais, então começa depois desse período.</p>
                                    )}

                                    {term && validStart && (
                                        <section aria-label="Prévia do contrato" className="rounded-2xl bg-brand-surface-2 p-4 text-xs text-brand-text">
                                            <p className="text-sm font-black">{studentContractTermLabel(term)} × {renewalMoney(Math.round(Number(student.monthly_fee) * 100))}</p>
                                            <p className="mt-1 text-brand-muted">Vigência: {renewalDateLabel(start)} a {renewalDateLabel(studentContractEnd(start, term))}. Nenhuma cobrança é criada nem alterada.</p>
                                            {(context.needs_address.postal_code || context.needs_address.address_number) && (
                                                <p className="mt-1 text-brand-muted">Falta {[context.needs_address.postal_code && 'CEP', context.needs_address.address_number && 'número do endereço'].filter(Boolean).join(' e ')} na ficha: a página pede isso antes da assinatura.</p>
                                            )}
                                        </section>
                                    )}

                                    {context.signer.phone_last4 ? (
                                        <label className="flex items-start gap-2 text-xs text-brand-text">
                                            <input type="checkbox" checked={sendLink} onChange={event => setSendLink(event.target.checked)} className="mt-0.5 accent-brand-accent" />
                                            Enviar o link pelo WhatsApp da escola para o número com final {context.signer.phone_last4}. Desmarque para copiar e enviar você.
                                        </label>
                                    ) : (
                                        <p className="text-xs text-brand-muted">Sem WhatsApp cadastrado para quem assina: copie o link e envie você.</p>
                                    )}
                                    <label className="flex items-start gap-2 text-xs text-brand-text">
                                        <input type="checkbox" checked={confirmed} disabled={!ready} onChange={event => setConfirmed(event.target.checked)} className="mt-0.5 accent-brand-accent" />
                                        Conferi o prazo, o início e os dados da ficha.
                                    </label>
                                    {error && <p role="alert" className="text-xs font-bold text-red-500">{error}</p>}
                                    <button type="submit" disabled={!ready || !confirmed || busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-accent py-4 text-[11px] font-black uppercase tracking-widest text-white hover:bg-brand-accent-hover disabled:opacity-50">
                                        {busy ? <Loader2 size={14} className="animate-spin" /> : <FileSignature size={14} />} Gerar contrato
                                    </button>
                                </form>
                            )}
                            {!showForm && error && <p role="alert" className="text-xs font-bold text-red-500">{error}</p>}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default StudentContractModal;
