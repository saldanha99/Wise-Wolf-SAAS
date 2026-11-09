import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { tenantLegalAssetsService } from '../services/tenantLegalAssetsService';
import { ContractDocument, getSchoolContractIdentity, type SchoolInfo } from './ContractDocument';
import { LessonRecordingClauseNotice } from './LessonRecordingClauseNotice';
import { BrandedSignShell, SIGN_DEFAULT_PRIMARY, SIGN_DISPLAY_FONT, signEyebrowClass, signSheetClass } from './BrandedSignShell';
import { contractIncludesLessonRecording } from '../lib/contractTerms';
import {
    parseStudentContractSigningView, signingViewDocumentProps, studentContractOpenError, studentContractSignError,
    studentContractTermLabel, type StudentContractSigningView,
} from '../lib/studentContract';
import { renewalDateLabel } from '../lib/studentRenewal';

interface Brand { schoolName: string | null; logoUrl: string | null; primary: string | null; secondary: string | null }

const NO_BRAND: Brand = { schoolName: null, logoUrl: null, primary: null, secondary: null };
const hexColor = (value: unknown) => (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : null);
const httpsUrl = (value: unknown) => (typeof value === 'string' && /^https:\/\/[^\s"<>]+$/.test(value) ? value : null);
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fieldClass = 'mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-base text-slate-900 outline-hidden transition focus:border-transparent focus:bg-white focus:ring-2';

/**
 * Assinatura do contrato completo pelo link do WhatsApp, sem login, para quem
 * nunca assinou no sistema. O servidor não manda CPF, endereço, e-mail nem
 * telefone completos para cá: quem assinou vê tudo em "Meu contrato", com login.
 */
export default function StudentContractSign() {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    const [loading, setLoading] = useState(true);
    const [blocked, setBlocked] = useState('');
    const [view, setView] = useState<StudentContractSigningView | null>(null);
    const [school, setSchool] = useState<SchoolInfo | null>(null);
    const [brand, setBrand] = useState<Brand>(NO_BRAND);
    const [signedAt, setSignedAt] = useState<string | null>(null);
    const [postalCode, setPostalCode] = useState('');
    const [addressNumber, setAddressNumber] = useState('');
    const [accepted, setAccepted] = useState(false);
    const [signature, setSignature] = useState('');
    const [signing, setSigning] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        void (async () => {
            if (!/^[0-9a-f]{64}$/.test(token)) {
                setBlocked(studentContractOpenError('link_invalido'));
                setLoading(false);
                return;
            }
            try {
                const payload = await tenantLegalAssetsService.studentContract(token);
                setBrand({
                    schoolName: typeof payload.schoolName === 'string' ? payload.schoolName : null,
                    logoUrl: httpsUrl(payload.schoolLogoUrl),
                    primary: hexColor(payload.brandPrimary),
                    secondary: hexColor(payload.brandSecondary),
                });
                if (payload.status === 'SIGNED') {
                    setSignedAt(typeof payload.signed_at === 'string' ? payload.signed_at : new Date().toISOString());
                } else {
                    setView(parseStudentContractSigningView(payload));
                    setSchool((payload.schoolInfo ?? null) as SchoolInfo | null);
                }
            } catch (cause) {
                setBlocked(studentContractOpenError(cause instanceof Error ? cause.message : null));
            }
            setLoading(false);
        })();
    }, [token]);

    const primary = brand.primary || SIGN_DEFAULT_PRIMARY;
    const shellProps = { title: 'Contrato de prestação de serviços', schoolName: brand.schoolName, logoUrl: brand.logoUrl, primary: brand.primary, secondary: brand.secondary };

    if (loading) {
        return (
            <BrandedSignShell {...shellProps}>
                <div className={`${signSheetClass} grid place-items-center py-16`}>
                    <Loader2 className="animate-spin text-slate-400" size={34} aria-label="Carregando" />
                </div>
            </BrandedSignShell>
        );
    }

    if (signedAt) {
        return (
            <BrandedSignShell {...shellProps}>
                <section className={`${signSheetClass} text-center`}>
                    <div className="mx-auto grid h-16 w-16 place-items-center rounded-full" style={{ background: `${primary}14` }}>
                        <CheckCircle2 size={34} style={{ color: primary }} />
                    </div>
                    <h2 className="mt-4 text-2xl font-extrabold text-slate-900" style={{ fontFamily: SIGN_DISPLAY_FONT }}>Contrato assinado</h2>
                    <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-500">
                        Assinado em {new Date(signedAt).toLocaleDateString('pt-BR')}. Para ler e baixar a sua via, com todos os dados, entre no portal e abra Meu contrato.
                    </p>
                    <a href="/" className="mt-5 inline-flex items-center justify-center rounded-2xl px-6 py-3.5 text-sm font-extrabold uppercase tracking-[0.12em] text-white" style={{ background: primary, fontFamily: SIGN_DISPLAY_FONT }}>Abrir o portal</a>
                </section>
            </BrandedSignShell>
        );
    }

    if (!view) {
        return (
            <BrandedSignShell {...shellProps}>
                <div role="alert" className={`${signSheetClass} text-center`}>
                    <AlertCircle className="mx-auto mb-3 text-rose-500" size={40} />
                    <h2 className="text-xl font-extrabold text-slate-900" style={{ fontFamily: SIGN_DISPLAY_FONT }}>Não foi possível abrir</h2>
                    <p className="mt-2 text-sm text-slate-500">{blocked || studentContractOpenError(null)}</p>
                </div>
            </BrandedSignShell>
        );
    }

    const identity = getSchoolContractIdentity(school);
    const needsAddress = view.needsPostalCode || view.needsAddressNumber;
    const addressReady = (!view.needsPostalCode || postalCode.replace(/\D/g, '').length === 8)
        && (!view.needsAddressNumber || addressNumber.trim().length > 0);
    const canSign = identity.isReady && accepted && addressReady && signature.trim().length >= 3 && !signing;

    const sign = async () => {
        if (!canSign) return;
        setSigning(true);
        setError('');
        const { data, error: rpcError } = await supabase.rpc('sign_student_contract', {
            p_token: token,
            p_typed_signature: signature,
            p_postal_code: view.needsPostalCode ? postalCode : null,
            p_address_number: view.needsAddressNumber ? addressNumber : null,
            p_terms_version: view.termsVersion,
        });
        setSigning(false);
        const result = data as { ok?: boolean; error?: string; signed_at?: string } | null;
        if (rpcError || !result?.ok) {
            setError(studentContractSignError(result?.error));
            return;
        }
        setSignedAt(result.signed_at || new Date().toISOString());
    };

    return (
        <BrandedSignShell {...shellProps} wide>
            <section className={signSheetClass}>
                <p className="text-sm text-slate-500">
                    Olá, <b className="font-semibold text-slate-900">{view.contratanteName}</b>.{' '}
                    {view.signedAsGuardian && view.dependentName
                        ? <>Este é o contrato das aulas de <b className="font-semibold text-slate-900">{view.dependentName}</b>, e quem assina é você, como responsável.</>
                        : 'Este é o seu contrato com a escola.'}
                    {' '}Confira as condições e leia o texto antes de assinar. Sua mensalidade, o vencimento e as aulas continuam como estão.
                </p>

                <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 border-b border-slate-100 pb-6 sm:grid-cols-4">
                    <div>
                        <dt className={signEyebrowClass}>Mensalidade</dt>
                        <dd className="mt-1 text-base font-bold text-slate-900">{money(view.monthlyFee)}</dd>
                    </div>
                    <div>
                        <dt className={signEyebrowClass}>Prazo</dt>
                        <dd className="mt-1 text-base font-bold text-slate-900">{studentContractTermLabel(view.termMonths)}</dd>
                    </div>
                    <div>
                        <dt className={signEyebrowClass}>Aulas</dt>
                        <dd className="mt-1 text-base font-bold text-slate-900">{view.classesPerWeek}x por semana</dd>
                    </div>
                    <div>
                        <dt className={signEyebrowClass}>Vencimento</dt>
                        <dd className="mt-1 text-base font-bold text-slate-900">Dia {view.dueDay}</dd>
                    </div>
                    <div className="col-span-2 sm:col-span-4">
                        <dt className={signEyebrowClass}>Vigência</dt>
                        <dd className="mt-1 text-base font-bold text-slate-900">{renewalDateLabel(view.contractStart)} a {renewalDateLabel(view.contractEnd)}</dd>
                    </div>
                </dl>

                <h2 className="mt-6 text-sm font-bold text-slate-900">O contrato</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Para proteger seus dados, este link mostra só parte do CPF, do e-mail e do telefone, e não mostra o endereço. A via completa fica em Meu contrato, no portal.
                </p>
                <div className="custom-scrollbar mt-3 max-h-[60vh] overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-2 sm:p-3" tabIndex={0} aria-label="Texto do contrato">
                    <ContractDocument
                        {...signingViewDocumentProps(view)}
                        school={school ?? undefined}
                        displayMode="responsive"
                        showPrintButton={false}
                    />
                </div>

                {contractIncludesLessonRecording('STUDENT', view.termsVersion) && (
                    <div className="mt-4"><LessonRecordingClauseNotice clauseLabel="Cláusula 8" /></div>
                )}

                {identity.isReady ? (
                    <div className="mt-7 space-y-5 border-t border-slate-100 pt-6">
                        {needsAddress && (
                            <div className="rounded-2xl bg-amber-50 p-4">
                                <p className="text-sm font-semibold text-amber-900">Falta completar o seu endereço no cadastro.</p>
                                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    {view.needsPostalCode && (
                                        <div>
                                            <label htmlFor="contract-postal-code" className={signEyebrowClass}>CEP</label>
                                            <input id="contract-postal-code" inputMode="numeric" autoComplete="postal-code" maxLength={9} value={postalCode} onChange={event => setPostalCode(event.target.value)} className={fieldClass} placeholder="00000-000" style={{ ['--tw-ring-color' as string]: primary }} />
                                        </div>
                                    )}
                                    {view.needsAddressNumber && (
                                        <div>
                                            <label htmlFor="contract-address-number" className={signEyebrowClass}>Número</label>
                                            <input id="contract-address-number" maxLength={20} value={addressNumber} onChange={event => setAddressNumber(event.target.value)} className={fieldClass} placeholder="Ex.: 120 ou S/N" style={{ ['--tw-ring-color' as string]: primary }} />
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-600">
                            <input id="contract-consent" type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" style={{ accentColor: primary }} />
                            Li o contrato inteiro e concordo com ele.
                        </label>
                        <div>
                            <label htmlFor="contract-signature" className={signEyebrowClass}>Assine digitando seu nome completo</label>
                            <input
                                id="contract-signature"
                                className={`${fieldClass} text-lg`}
                                style={{ fontFamily: SIGN_DISPLAY_FONT, ['--tw-ring-color' as string]: primary }}
                                value={signature}
                                onChange={event => setSignature(event.target.value)}
                                placeholder={view.contratanteName}
                                autoComplete="name"
                            />
                        </div>
                        {error && <p role="alert" className="text-xs font-semibold text-rose-600">{error}</p>}
                        <button
                            type="button"
                            onClick={() => void sign()}
                            disabled={!canSign}
                            className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-sm font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_16px_34px_-16px_rgba(6,20,45,0.8)] transition hover:brightness-110 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                            style={{ background: primary, outlineColor: primary, fontFamily: SIGN_DISPLAY_FONT }}
                        >
                            {signing && <Loader2 size={16} className="animate-spin" />}Assinar contrato
                        </button>
                        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-400">
                            <Lock size={12} className="shrink-0" /> Registramos data, hora e endereço de rede para a trilha de auditoria.
                        </p>
                    </div>
                ) : (
                    <div role="alert" className="mt-6 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-800">
                        O contrato ainda não pode ser assinado: faltam dados da escola. Fale com a escola.
                    </div>
                )}
            </section>
        </BrandedSignShell>
    );
}
