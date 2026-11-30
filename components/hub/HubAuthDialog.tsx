import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { HubAudience, HubCheckoutIntent } from './types';
import {
  appendHubCheckoutIntentToUrl,
  createHubCheckoutIntent,
  persistHubCheckoutIntent,
} from './hubCheckoutIntent';
import { hubMarketingPath } from './hubRoutes';
import { HUB_THEME_STORAGE_KEY, type HubMarketingTheme } from './HubMarketingShell';

interface HubAuthDialogProps {
  initialMode: 'login' | 'signup';
  initialAudience: HubAudience;
  checkoutIntent?: HubCheckoutIntent | null;
  // Convite de aluno: muda a copy (não é "descoberta grátis") e trava a audiência em LEARNER.
  invite?: { teacher_name: string; learner_name: string } | null;
  onClose: () => void;
  onAuthenticated: (audience: HubAudience, accountName?: string) => Promise<void>;
  /** Desenha o formulário dentro da página (tela de entrada do Estúdio), sem modal. */
  inline?: boolean;
}

const HubAuthDialog: React.FC<HubAuthDialogProps> = ({
  initialMode,
  initialAudience,
  checkoutIntent,
  invite = null,
  onClose,
  onAuthenticated,
  inline = false,
}) => {
  const [mode, setMode] = useState(initialMode);
  const [audience, setAudience] = useState<HubAudience>(invite ? 'LEARNER' : initialMode === 'signup' ? 'EDUCATOR' : initialAudience);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmationSent, setConfirmationSent] = useState(false);
  const continuingCheckout = mode === 'signup' && checkoutIntent != null;
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmationTitleRef = useRef<HTMLHeadingElement>(null);
  const [theme] = useState<HubMarketingTheme>(() => {
    if (inline) return 'dark';
    try {
      return window.localStorage.getItem(HUB_THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    if (inline) return undefined;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusFirstControl = () => {
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector);
      controls?.[0]?.focus();
    };
    const focusTimer = window.setTimeout(focusFirstControl, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const controls: HTMLElement[] = [];
      dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector).forEach((element) => {
        if (!element.hasAttribute('disabled')) controls.push(element);
      });
      if (controls.length === 0) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [onClose]);

  useEffect(() => {
    if (confirmationSent) confirmationTitleRef.current?.focus();
  }, [confirmationSent]);

  // Login/cadastro com Google (Fase 1): volta para a raiz do Hub (único endereço liberado no
  // GoTrue); convite e intenção de compra sobrevivem no armazenamento do navegador.
  const continueWithGoogle = async () => {
    setLoading(true);
    setError('');
    try {
      if (checkoutIntent) {
        try { persistHubCheckoutIntent(window.localStorage, createHubCheckoutIntent(checkoutIntent.planCode, checkoutIntent.billingCycle)); } catch {}
      }
      const redirectTo = new URL(hubMarketingPath('overview'), window.location.origin).toString();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, queryParams: { prompt: 'select_account' } },
      });
      if (oauthError) throw oauthError;
    } catch {
      setError('Não foi possível abrir o login do Google agora. Tente com e-mail e senha.');
      setLoading(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (mode === 'signup') {
        // (e-mail e senha; o Google tem o próprio botão)
        if (fullName.trim().length < 3) throw new Error('Informe seu nome completo.');
        if (password.length < 8) throw new Error('Use uma senha com pelo menos 8 caracteres.');
        const redirectBase = new URL(hubMarketingPath('overview'), window.location.origin).toString();
        const refreshedIntent = checkoutIntent
          ? createHubCheckoutIntent(checkoutIntent.planCode, checkoutIntent.billingCycle)
          : null;
        try {
          if (refreshedIntent) persistHubCheckoutIntent(window.localStorage, refreshedIntent);
        } catch {}
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            emailRedirectTo: refreshedIntent
              ? appendHubCheckoutIntentToUrl(redirectBase, refreshedIntent)
              : redirectBase,
            data: { full_name: fullName.trim(), hub_audience: audience },
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setConfirmationSent(true);
          return;
        }
        await onAuthenticated(audience, fullName);
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInError) throw signInError;
      await onAuthenticated(audience);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Não foi possível entrar agora.';
      setError(
        message.toLowerCase().includes('invalid login')
          ? 'E-mail ou senha inválidos.'
          : message,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={inline ? 'hub-auth-inline w-full' : 'hub-auth-overlay fixed inset-0 z-100 flex items-end justify-center bg-[#020611]/90 p-0 backdrop-blur-xl sm:items-center sm:p-5'} data-hub-theme={theme} role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-labelledby="hub-auth-title">
      <div ref={dialogRef} className={inline ? 'hub-auth-panel w-full rounded-[28px] border border-white/10 bg-[oklch(0.19_0.014_285/.8)] p-6 text-white backdrop-blur-xl sm:p-8' : 'hub-auth-panel max-h-[96dvh] w-full max-w-xl overflow-y-auto rounded-t-4xl border border-white/10 bg-[#0b1426] p-6 text-white shadow-[0_40px_120px_-35px_rgba(0,0,0,.95)] sm:rounded-4xl sm:p-8'}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-blue-400">Wise Wolf Hub · acesso protegido</p>
            <h2 ref={confirmationTitleRef} id="hub-auth-title" tabIndex={confirmationSent ? -1 : undefined} className="mt-2 font-[Montserrat] text-3xl font-extrabold tracking-tight text-white">
              {confirmationSent
                ? 'Confirme seu e-mail'
                : mode === 'signup'
                  ? invite ? `Entre na turma de ${invite.teacher_name}` : continuingCheckout ? 'Crie sua conta para continuar' : 'Comece sua descoberta grátis'
                  : 'Bem-vindo de volta'}
            </h2>
          </div>
          {!inline && <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full border border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Fechar"><X size={18} /></button>}
        </div>

        {confirmationSent ? (
          <div className="py-10 text-center" role="status" aria-live="polite">
            <div className="mx-auto grid size-20 place-items-center rounded-full border border-blue-400/20 bg-blue-500/10 text-3xl">✉️</div>
            <p className="mx-auto mt-6 max-w-sm leading-7 text-slate-300">
              Enviamos o link de confirmação para <strong className="text-white">{email}</strong>. Ao confirmar, você voltará ao Hub para concluir o acesso e retomar sua escolha. A confirmação do e-mail, sozinha, não ativa plano nem cria cobrança.
            </p>
            <button onClick={inline ? () => { setConfirmationSent(false); setMode('login'); setError(''); } : onClose} className="mt-7 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-black text-white shadow-lg shadow-blue-950">Entendi</button>
          </div>
        ) : (
          <>
            {mode === 'signup' && (
              <div className="hub-auth-context mt-7 flex items-center gap-3 rounded-2xl border border-blue-400/25 bg-blue-500/10 p-4">
                <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-500/15 text-blue-300"><BookOpen size={20} /></div>
                <div>
                  {/* Quem chega por convite é aluno do professor: a conta não tem plano nem biblioteca própria. */}
                  <p className="text-sm font-black text-white">{invite ? `Conta de aluno de ${invite.teacher_name}` : 'Acesso profissional para educadores'}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">{invite ? 'Sem mensalidade do Hub: você recebe os materiais e a jornada que seu professor preparou e pratica entre as aulas.' : 'Biblioteca e planejamento pedagógico ficam separados do Wolfie individual e do sistema institucional.'}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void continueWithGoogle()}
              disabled={loading}
              className="mt-7 flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-white/15 bg-white px-5 py-3 text-sm font-black text-slate-900 hover:bg-slate-100 disabled:opacity-60"
            >
              <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Continuar com Google
            </button>
            <p className="mt-4 text-center text-xs text-slate-400">ou com e-mail</p>

            <form onSubmit={submit} className="hub-auth-form mt-4 space-y-4">
              {mode === 'signup' && (
                <>
                  <label className="block">
                    <span className="mb-2 block text-xs font-black text-slate-300">Seu nome</span>
                    <input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required className="w-full rounded-xl border border-white/10 bg-white/4.5 px-4 py-3.5 text-white outline-hidden placeholder:text-slate-600 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10" placeholder="Como devemos chamar você?" />
                  </label>
                </>
              )}
              <label className="block">
                <span className="mb-2 block text-xs font-black text-slate-300">E-mail</span>
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required className="w-full rounded-xl border border-white/10 bg-white/4.5 px-4 py-3.5 text-white outline-hidden placeholder:text-slate-600 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10" placeholder="voce@email.com" />
              </label>
              <label className="block">
                <span className="mb-2 block text-xs font-black text-slate-300">Senha</span>
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required className="w-full rounded-xl border border-white/10 bg-white/4.5 px-4 py-3.5 pr-12 text-white outline-hidden placeholder:text-slate-600 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10" placeholder="Mínimo de 8 caracteres" />
                  <button type="button" onClick={() => setShowPassword((current) => !current)} className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-slate-400" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </div>
              </label>

              {error && <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-700" role="alert">{error}</p>}

              <button type="submit" disabled={loading} className="hub-auth-submit flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-4 text-sm font-black text-white shadow-[0_18px_45px_-18px_rgba(37,99,235,.9)] hover:bg-blue-500 disabled:opacity-60">
                {loading ? <Loader2 className="animate-spin" size={18} /> : <ArrowRight size={18} />}
                {loading ? 'Preparando...' : mode === 'signup' ? invite ? 'Criar conta e entrar na turma' : continuingCheckout ? 'Criar conta e continuar' : 'Criar conta e descobrir' : 'Entrar no Hub'}
              </button>
            </form>

            <p className="hub-auth-switch mt-6 text-center text-sm text-slate-400">
              {mode === 'signup' ? 'Já possui uma conta?' : 'Ainda não possui uma conta?'}{' '}
              <button type="button" onClick={() => { const nextMode = mode === 'signup' ? 'login' : 'signup'; setMode(nextMode); if (nextMode === 'signup') setAudience(invite ? 'LEARNER' : 'EDUCATOR'); setError(''); }} className="font-black text-blue-400">
                {mode === 'signup' ? 'Entrar' : invite ? 'Criar conta de aluno' : 'Começar grátis'}
              </button>
            </p>
          </>
        )}
      </div>
    </div>
  );
};

export default HubAuthDialog;
