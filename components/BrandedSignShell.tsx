import React from 'react';

export const SIGN_DISPLAY_FONT = "'Manrope', 'DM Sans', system-ui, sans-serif";
const BODY_FONT = "'DM Sans', 'Inter', system-ui, sans-serif";
export const SIGN_DEFAULT_PRIMARY = '#06142d';
const DEFAULT_SECONDARY = '#320606';

/** Folha branca por cima da faixa: o corpo das páginas de assinatura por link. */
export const signSheetClass = 'rounded-[28px] bg-white p-6 shadow-[0_28px_70px_-34px_rgba(6,20,45,0.55)] ring-1 ring-slate-900/5 sm:p-8';
export const signEyebrowClass = 'text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400';

interface BrandedSignShellProps {
    title: string;
    schoolName?: string | null;
    logoUrl?: string | null;
    primary?: string | null;
    secondary?: string | null;
    /** Largura da folha: contrato inteiro precisa de mais espaço que um resumo. */
    wide?: boolean;
    children: React.ReactNode;
}

/** Moldura das páginas públicas de assinatura: faixa na cor da escola, logo e a folha. */
export function BrandedSignShell({ title, schoolName, logoUrl, primary, secondary, wide, children }: BrandedSignShellProps) {
    const school = schoolName || '';
    const width = wide ? 'max-w-3xl' : 'max-w-xl';
    return (
        <main className="min-h-screen bg-[#f3f4f7] text-slate-700" style={{ fontFamily: BODY_FONT }}>
            <div
                className="relative overflow-hidden"
                style={{ background: `radial-gradient(110% 85% at 88% -10%, ${secondary || DEFAULT_SECONDARY} 0%, transparent 62%), radial-gradient(70% 60% at 0% 110%, rgba(255,255,255,0.08) 0%, transparent 70%), ${primary || SIGN_DEFAULT_PRIMARY}` }}
            >
                <div className={`mx-auto flex ${width} flex-col items-center px-5 pb-28 pt-10 text-center text-white`}>
                    {logoUrl ? (
                        <img
                            src={logoUrl}
                            alt={school}
                            className="h-[72px] w-[72px] rounded-[22px] bg-white object-contain p-2.5 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)]"
                        />
                    ) : (
                        <div className="grid h-[72px] w-[72px] place-items-center rounded-[22px] bg-white/10 text-2xl font-extrabold ring-1 ring-white/20" style={{ fontFamily: SIGN_DISPLAY_FONT }} aria-hidden="true">
                            {school.slice(0, 1) || '•'}
                        </div>
                    )}
                    {school && <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-white/60">{school}</p>}
                    <h1 className="mt-2 text-[28px] font-extrabold leading-tight tracking-tight" style={{ fontFamily: SIGN_DISPLAY_FONT }}>{title}</h1>
                </div>
            </div>
            <div className={`relative z-10 mx-auto -mt-20 ${width} px-4 pb-12`}>{children}</div>
        </main>
    );
}
