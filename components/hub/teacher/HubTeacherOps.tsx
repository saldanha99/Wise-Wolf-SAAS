import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, CreditCard, MessageCircle, Plus, QrCode, Sparkles, UserRound, Users, Wallet, X } from 'lucide-react';
import qrcode from './vendor/qrcode-generator.js';
import { validatePixKey, type PixKeyType } from './pix';
import {
  SETUP_STEPS, brDate, chargeMessage, currentMonth, generateMonthCharges, localISODate, monthLabel, money, newId,
  type SetupStepId, type TeacherCharge, type TeacherOpsState, type TeacherStudent,
} from './store';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const KEY_TYPES: Array<[PixKeyType, string]> = [['email', 'E-mail'], ['phone', 'Celular'], ['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['random', 'Chave aleatória']];
const STEP_LABEL: Record<SetupStepId, string> = { profile: 'Seu perfil', students: 'Seus alunos', payment: 'Como você recebe', whatsapp: 'WhatsApp', done: 'Pronto' };

const field = 'mt-1.5 w-full rounded-2xl border border-brand-border bg-brand-surface-2 px-4 py-3 text-sm text-brand-text outline-none focus:border-tenant-primary focus:ring-4 focus:ring-tenant-primary/15';
const label = 'block text-xs font-black text-brand-muted';
const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black transition disabled:opacity-50';
const btnPrimary = `${btn} bg-tenant-primary text-white shadow-lg shadow-tenant-primary/20 hover:brightness-110`;
const btnGhost = `${btn} border border-brand-border bg-brand-surface text-brand-text hover:border-tenant-primary`;

export const PixQr: React.FC<{ payload: string; size?: number }> = ({ payload, size = 200 }) => {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR Code Pix' });
  }, [payload]);
  return <div data-testid="pix-qr" className="rounded-2xl bg-white p-2" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
};

const StudentForm: React.FC<{ initial?: TeacherStudent; onSave: (s: TeacherStudent) => void; onCancel?: () => void; onDelete?: (s: TeacherStudent) => void; compact?: boolean }> = ({ initial, onSave, onCancel, onDelete, compact }) => {
  const [s, setS] = useState<TeacherStudent>(() => initial ?? { id: newId(), name: '', whatsapp: '', email: '', isMinor: false, guardianName: '', guardianWhatsapp: '', level: 'A1', objective: '', monthlyFee: 0, dueDay: 10, schedule: '', createdAt: new Date().toISOString() });
  const [error, setError] = useState('');
  const [feeText, setFeeText] = useState(() => (initial?.monthlyFee ? String(initial.monthlyFee).replace('.', ',') : ''));
  const set = <K extends keyof TeacherStudent>(k: K, v: TeacherStudent[K]) => setS((p) => ({ ...p, [k]: v }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (s.name.trim().length < 2) return setError('Informe o nome do aluno.');
    if (s.isMinor && s.guardianName.trim().length < 2) return setError('Aluno menor de idade: informe o responsável.');
    const fee = Math.round(Number(feeText.replace(/\./g, '').replace(',', '.')) * 100) / 100;
    if (!(fee > 0)) return setError('Informe o valor da mensalidade (ex.: 320,50).');
    if (!(s.dueDay >= 1 && s.dueDay <= 31)) return setError('Dia de vencimento entre 1 e 31.');
    setError('');
    onSave({ ...s, name: s.name.trim(), monthlyFee: fee });
  };
  return (
    <form onSubmit={submit} className="grid gap-4" aria-label="Cadastro do aluno">
      <div className={`grid gap-4 ${compact ? '' : 'sm:grid-cols-2'}`}>
        <label className={label}>Nome do aluno<input className={field} value={s.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" /></label>
        <label className={label}>WhatsApp<input className={field} value={s.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} inputMode="tel" placeholder="(11) 99999-9999" /></label>
        <label className={label}>E-mail<input className={field} value={s.email} onChange={(e) => set('email', e.target.value)} inputMode="email" /></label>
        <label className={label}>Nível<select className={field} value={s.level} onChange={(e) => set('level', e.target.value)}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
        <label className={`${label} ${compact ? '' : 'sm:col-span-2'}`}>Objetivo<input className={field} value={s.objective} onChange={(e) => set('objective', e.target.value)} placeholder="Ex.: viagem, trabalho, prova" /></label>
      </div>
      <label className="flex items-center gap-3 rounded-2xl border border-brand-border bg-brand-surface-2 px-4 py-3 text-sm font-bold">
        <input type="checkbox" checked={s.isMinor} onChange={(e) => set('isMinor', e.target.checked)} className="h-5 w-5 accent-[var(--tenant-primary,#CC213B)]" /> Menor de idade (cobrança e avisos vão para o responsável)
      </label>
      {s.isMinor && <div className={`grid gap-4 ${compact ? '' : 'sm:grid-cols-2'}`}>
        <label className={label}>Nome do responsável<input className={field} value={s.guardianName} onChange={(e) => set('guardianName', e.target.value)} /></label>
        <label className={label}>WhatsApp do responsável<input className={field} value={s.guardianWhatsapp} onChange={(e) => set('guardianWhatsapp', e.target.value)} inputMode="tel" /></label>
      </div>}
      <div className={`grid gap-4 ${compact ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
        <label className={label}>Mensalidade (R$)<input className={field} value={feeText} onChange={(e) => setFeeText(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder="320,50" /></label>
        <label className={label}>Dia de vencimento<input className={field} value={s.dueDay} onChange={(e) => set('dueDay', Number(e.target.value) || 0)} inputMode="numeric" /></label>
        <label className={`${label} ${compact ? 'col-span-2' : ''}`}>Dias e horários<input className={field} value={s.schedule} onChange={(e) => set('schedule', e.target.value)} placeholder="Seg e Qua, 19h" /></label>
      </div>
      <p className="text-xs text-brand-muted">Peça só o necessário para as aulas e a cobrança (LGPD). O aluno ou o responsável pode pedir para corrigir ou apagar os dados.</p>
      {error && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={btnPrimary}><Check size={16} />{initial ? 'Salvar aluno' : 'Cadastrar aluno'}</button>
        {onCancel && <button type="button" onClick={onCancel} className={btnGhost}>Cancelar</button>}
        {initial && onDelete && <button type="button" onClick={() => { if (window.confirm(`Excluir ${initial.name} e as cobranças dele? Não dá para desfazer.`)) onDelete(initial); }} className={`${btn} border border-rose-200 bg-rose-50 text-rose-800`}>Excluir aluno</button>}
      </div>
    </form>
  );
};

const PaymentForm: React.FC<{ state: TeacherOpsState; onSave: (p: TeacherOpsState['payment']) => void }> = ({ state, onSave }) => {
  const [p, setP] = useState(state.payment);
  const [error, setError] = useState('');
  const save = () => {
    if (p.method === 'pix') {
      const keyError = validatePixKey(p.key, p.keyType);
      if (keyError) return setError(keyError);
      if (p.receiverName.trim().length < 3) return setError('Informe o nome do recebedor, como aparece no banco.');
    }
    setError('');
    onSave(p);
  };
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {([['pix', 'Minha chave Pix', 'Funciona hoje: o Hub gera o Pix copia e cola e o QR de cada aluno, todo mês.', Wallet], ['asaas', 'Minha conta Asaas', 'Boleto, cartão e baixa automática. Conexão: próxima etapa.', CreditCard]] as const).map(([id, title, desc, Icon]) => (
          <button key={id} type="button" aria-pressed={p.method === id} onClick={() => setP({ ...p, method: id })}
            className={`rounded-3xl border p-4 text-left transition ${p.method === id ? 'border-tenant-primary bg-tenant-primary/10 ring-4 ring-tenant-primary/10' : 'border-brand-border bg-brand-surface-2'}`}>
            <Icon size={22} className="text-tenant-primary" /><b className="mt-2 block">{title}</b><small className="text-brand-muted">{desc}</small>
          </button>
        ))}
      </div>
      {p.method === 'pix' && <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Tipo de chave<select className={field} value={p.keyType} onChange={(e) => setP({ ...p, keyType: e.target.value as PixKeyType })}>{KEY_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className={label}>Chave Pix<input className={field} value={p.key} onChange={(e) => setP({ ...p, key: e.target.value })} autoComplete="off" /></label>
        <label className={label}>Nome do recebedor<input className={field} value={p.receiverName} onChange={(e) => setP({ ...p, receiverName: e.target.value })} placeholder="Como aparece no seu banco" /></label>
        <label className={label}>Cidade<input className={field} value={p.city} onChange={(e) => setP({ ...p, city: e.target.value })} placeholder="São Paulo" /></label>
        <p className="text-xs text-brand-muted sm:col-span-2">O dinheiro cai direto na sua conta. Como o Pix por chave não avisa quando é pago, você marca "pago" com um toque.</p>
      </div>}
      {p.method === 'asaas' && <div className="rounded-3xl border border-dashed border-brand-border bg-brand-surface-2 p-4 text-sm">
        <b>Conexão com o Asaas: próxima etapa.</b>
        <p className="mt-1 text-brand-muted">Sua chave de API vai ficar guardada criptografada no servidor, nunca exibida de volta, e será conferida com uma consulta só de leitura. Por enquanto, use a chave Pix para cobrar seus alunos hoje.</p>
      </div>}
      {error && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</p>}
      <div><button type="button" onClick={save} disabled={!p.method} className={btnPrimary}><Check size={16} />Salvar</button></div>
    </div>
  );
};

export const HubTeacherSetup: React.FC<{
  state: TeacherOpsState; setState: React.Dispatch<React.SetStateAction<TeacherOpsState>>;
  onClose: () => void; onFirstLesson: () => void; onOpenStudents: () => void;
}> = ({ state, setState, onClose, onFirstLesson, onOpenStudents }) => {
  const firstOpen = SETUP_STEPS.find((id) => !state.steps[id]) ?? 'done';
  const [step, setStep] = useState<SetupStepId>(firstOpen);
  const idx = SETUP_STEPS.indexOf(step);
  const doneCount = SETUP_STEPS.filter((id) => state.steps[id]).length;
  const complete = (id: SetupStepId, patch: Partial<TeacherOpsState> = {}) => {
    setState((prev) => ({ ...prev, ...patch, steps: { ...prev.steps, ...(patch.steps ?? {}), [id]: true } }));
    const next = SETUP_STEPS[SETUP_STEPS.indexOf(id) + 1];
    if (next) setStep(next);
  };
  const [addingStudent, setAddingStudent] = useState(false);
  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="flex max-h-[100dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-[2rem] bg-brand-surface text-brand-text shadow-2xl sm:max-h-[92vh] sm:rounded-[2rem] md:flex-row">
        <aside className="shrink-0 border-b border-brand-border bg-brand-surface-2 p-5 md:w-72 md:border-b-0 md:border-r md:p-7">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-black uppercase tracking-[0.16em] text-tenant-primary">Configuração guiada</p>
            <button type="button" onClick={onClose} aria-label="Fechar e continuar depois" className="rounded-full p-2 text-brand-muted hover:bg-brand-surface md:hidden"><X size={18} /></button>
          </div>
          <h2 id="setup-title" className="mt-2 text-2xl font-black leading-tight">Seu Hub pronto em 5 passos</h2>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-brand-border" role="progressbar" aria-valuemin={0} aria-valuemax={5} aria-valuenow={doneCount} aria-label="Progresso da configuração">
            <span className="block h-full rounded-full bg-tenant-primary transition-all" style={{ width: `${(doneCount / 5) * 100}%` }} />
          </div>
          <p className="mt-2 text-xs font-bold text-brand-muted">{doneCount} de 5 concluídos · dá para parar e voltar depois</p>
          <ol className="mt-5 hidden gap-1.5 md:grid">
            {SETUP_STEPS.map((id, i) => (
              <li key={id}><button type="button" onClick={() => setStep(id)} aria-current={step === id ? 'step' : undefined}
                className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-bold ${step === id ? 'bg-brand-surface shadow-sm' : 'text-brand-muted'}`}>
                <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-black ${state.steps[id] ? 'bg-emerald-500 text-white' : step === id ? 'bg-tenant-primary text-white' : 'border border-brand-border'}`}>{state.steps[id] ? <Check size={14} /> : i + 1}</span>
                {STEP_LABEL[id]}</button></li>
            ))}
          </ol>
          <button type="button" onClick={onClose} className="mt-6 hidden text-sm font-bold text-brand-muted underline md:block">Continuar depois</button>
        </aside>
        <section className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8">
          <p className="text-xs font-black text-brand-muted">PASSO {idx + 1} DE 5 · {STEP_LABEL[step].toUpperCase()}</p>
          {step === 'profile' && <ProfileStep state={state} onSave={(profile) => complete('profile', { profile })} />}
          {step === 'students' && (
            <div className="mt-2">
              <h3 className="text-2xl font-black">Seus alunos</h3>
              <p className="mt-1 text-sm text-brand-muted">Cadastre o primeiro. Valor e vencimento já servem para gerar a cobrança do mês.</p>
              {state.students.length > 0 && <ul className="mt-4 grid gap-2">{state.students.map((s) => <li key={s.id} className="flex items-center justify-between rounded-2xl border border-brand-border bg-brand-surface-2 px-4 py-3 text-sm"><span><b>{s.name}</b> · {s.level}{s.isMinor ? ' · menor' : ''}</span><span className="font-black">{money(s.monthlyFee)} · dia {s.dueDay}</span></li>)}</ul>}
              <div className="mt-4">
                {addingStudent || state.students.length === 0
                  ? <StudentForm compact onSave={(s) => { setState((p) => ({ ...p, students: [...p.students, s] })); setAddingStudent(false); }} onCancel={state.students.length ? () => setAddingStudent(false) : undefined} />
                  : <div className="flex flex-wrap gap-3"><button type="button" onClick={() => setAddingStudent(true)} className={btnGhost}><Plus size={16} />Outro aluno</button><button type="button" onClick={() => complete('students')} className={btnPrimary}>Continuar<ChevronRight size={16} /></button></div>}
              </div>
            </div>
          )}
          {step === 'payment' && (
            <div className="mt-2"><h3 className="text-2xl font-black">Como você recebe</h3><p className="mb-4 mt-1 text-sm text-brand-muted">O dinheiro dos seus alunos vai direto para você.</p>
              <PaymentForm state={state} onSave={(payment) => complete('payment', { payment })} /></div>
          )}
          {step === 'whatsapp' && (
            <div className="mt-2">
              <h3 className="text-2xl font-black">WhatsApp</h3>
              <div className="mt-4 rounded-3xl border border-dashed border-brand-border bg-brand-surface-2 p-5">
                <MessageCircle className="text-emerald-600" size={28} />
                <b className="mt-2 block">Em breve: lembretes e cobranças automáticas pelo seu WhatsApp.</b>
                <p className="mt-1 text-sm text-brand-muted">Ainda não conecta o seu número. Hoje, nas Cobranças do mês, o botão "Copiar mensagem" já monta o texto com o Pix para você colar no WhatsApp do aluno.</p>
                <label className="mt-4 flex items-center gap-3 text-sm font-bold"><input type="checkbox" checked={state.whatsappInterest} onChange={(e) => setState((p) => ({ ...p, whatsappInterest: e.target.checked }))} className="h-5 w-5" />Quero ser avisado quando estiver disponível</label>
              </div>
              <button type="button" onClick={() => complete('whatsapp')} className={`${btnPrimary} mt-5`}>Continuar<ChevronRight size={16} /></button>
            </div>
          )}
          {step === 'done' && (
            <div className="mt-2">
              <CheckCircle2 className="text-emerald-500" size={40} />
              <h3 className="mt-2 text-3xl font-black">Tudo pronto, {state.profile.name.split(' ')[0] || 'professor'}!</h3>
              <ul className="mt-4 grid gap-2 text-sm">
                {(['profile', 'students', 'payment', 'whatsapp'] as SetupStepId[]).map((id) => <li key={id} className="flex items-center gap-2"><span className={`grid h-6 w-6 place-items-center rounded-full ${state.steps[id] ? 'bg-emerald-500 text-white' : 'border border-brand-border text-brand-muted'}`}>{state.steps[id] ? <Check size={13} /> : '–'}</span>{STEP_LABEL[id]}{!state.steps[id] && <button type="button" onClick={() => setStep(id)} className="font-bold text-tenant-primary underline">fazer agora</button>}</li>)}
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <button type="button" onClick={() => { complete('done'); onFirstLesson(); }} className={btnPrimary}><Sparkles size={16} />Gerar sua primeira aula</button>
                <button type="button" onClick={() => { complete('done'); onOpenStudents(); }} className={btnGhost}><Wallet size={16} />Ver cobranças do mês</button>
              </div>
            </div>
          )}
          {idx > 0 && step !== 'done' && <button type="button" onClick={() => setStep(SETUP_STEPS[idx - 1])} className="mt-6 inline-flex items-center gap-1 text-sm font-bold text-brand-muted"><ChevronLeft size={16} />Voltar</button>}
          <button type="button" onClick={onClose} className="mt-6 block text-sm font-bold text-brand-muted underline md:hidden">Continuar depois</button>
        </section>
      </div>
    </div>
  );
};

const ProfileStep: React.FC<{ state: TeacherOpsState; onSave: (p: TeacherOpsState['profile']) => void }> = ({ state, onSave }) => {
  const [p, setP] = useState(state.profile);
  const [error, setError] = useState('');
  const onPhoto = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Escolha uma imagem (JPG ou PNG).');
    if (file.size > 8_000_000) return setError('Foto até 8 MB.');
    // Reduz para 256 px em JPEG: a foto fica no servidor (limite de ~300 KB por foto).
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = 256;
      const scale = Math.min(1, side / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const data = canvas.toDataURL('image/jpeg', 0.85);
      if (data.length > 300_000) return setError('Não consegui reduzir esta foto. Tente outra.');
      setError('');
      setP((x) => ({ ...x, photo: data }));
    };
    img.onerror = () => { URL.revokeObjectURL(url); setError('Não consegui abrir esta imagem.'); };
    img.src = url;
  };
  return (
    <div className="mt-2">
      <h3 className="text-2xl font-black">Seu perfil</h3>
      <p className="mt-1 text-sm text-brand-muted">É assim que seus alunos veem você nos materiais e nas mensagens.</p>
      <div className="mt-5 flex items-center gap-4">
        <span className="grid h-20 w-20 place-items-center overflow-hidden rounded-full bg-brand-surface-2 ring-4 ring-tenant-primary/15">{p.photo ? <img src={p.photo} alt="" className="h-full w-full object-cover" /> : <UserRound size={32} className="text-brand-muted" />}</span>
        <label className={`${btnGhost} cursor-pointer`}>Escolher foto<input type="file" accept="image/*" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} /></label>
      </div>
      <div className="mt-5 grid gap-4">
        <label className={label}>Seu nome<input className={field} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <fieldset><legend className={label}>Tipo de aula</legend><div className="mt-1.5 grid grid-cols-3 gap-2">
          {([['online', 'Online'], ['presencial', 'Presencial'], ['ambos', 'Os dois']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={p.lessonType === v} onClick={() => setP({ ...p, lessonType: v })} className={`rounded-2xl border px-3 py-3 text-sm font-black ${p.lessonType === v ? 'border-tenant-primary bg-tenant-primary/10' : 'border-brand-border bg-brand-surface-2'}`}>{l}</button>)}
        </div></fieldset>
      </div>
      {error && <p role="alert" className="mt-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</p>}
      <button type="button" onClick={() => { if (p.name.trim().length < 2) return setError('Informe seu nome.'); if (!p.lessonType) return setError('Escolha o tipo de aula.'); setError(''); onSave({ ...p, name: p.name.trim() }); }} className={`${btnPrimary} mt-5`}>Salvar e continuar<ChevronRight size={16} /></button>
    </div>
  );
};

export const HubStudentsBilling: React.FC<{ state: TeacherOpsState; setState: React.Dispatch<React.SetStateAction<TeacherOpsState>>; onOpenSetup: () => void }> = ({ state, setState, onOpenSetup }) => {
  const [view, setView] = useState<'charges' | 'students'>('charges');
  const [month, setMonth] = useState(() => { const d = new Date(); return currentMonth(d.getDate() >= 25 ? new Date(d.getFullYear(), d.getMonth() + 1, 1) : d); });
  const [editing, setEditing] = useState<TeacherStudent | 'new' | null>(null);
  const [openCharge, setOpenCharge] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const today = localISODate();
  const charges = state.charges.filter((c) => c.month === month);
  const studentOf = (c: TeacherCharge) => state.students.find((s) => s.id === c.studentId);
  const total = charges.reduce((a, c) => a + c.amount, 0);
  const paid = charges.filter((c) => c.status === 'PAID').reduce((a, c) => a + c.amount, 0);
  const late = charges.filter((c) => c.status === 'PENDING' && c.dueDate < today);
  const generate = () => {
    const r = generateMonthCharges(state, month);
    if (r.error) return setNotice(r.error);
    setState(r.state);
    setNotice(r.created ? `${r.created} cobrança(s) de ${monthLabel(month)} criada(s).` : 'Todas as cobranças deste mês já existem.');
  };
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setNotice(ok); } catch { setNotice('Não foi possível copiar. Selecione o texto e copie.'); } };
  const shiftMonth = (d: number) => { const [y, m] = month.split('-').map(Number); setMonth(currentMonth(new Date(y, m - 1 + d, 1))); };

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[0.18em] text-tenant-primary">Meus alunos</p><h1 className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Alunos e cobranças</h1></div>
        <button type="button" onClick={onOpenSetup} className={btnGhost}><Sparkles size={16} />Configuração guiada</button>
      </div>
      <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900">Seus alunos e cobranças ficam guardados na sua conta, só para você. Asaas, WhatsApp e a geração automática todo mês chegam na próxima etapa.</p>

      <div className="mt-5 grid grid-cols-3 gap-3">
        {[['A receber', money(total - paid)], ['Recebido', money(paid)], ['Atrasados', String(late.length)]].map(([l, v]) => (
          <div key={l} className="rounded-3xl border border-brand-border bg-brand-surface p-4"><p className="text-xs font-black text-brand-muted">{l}</p><p className={`mt-1 text-xl font-black sm:text-2xl ${l === 'Atrasados' && late.length ? 'text-rose-600' : ''}`}>{v}</p></div>
        ))}
      </div>

      <div className="mt-5 inline-flex rounded-2xl border border-brand-border bg-brand-surface p-1" role="tablist">
        {([['charges', 'Cobranças do mês'], ['students', `Alunos (${state.students.length})`]] as const).map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-xl px-4 py-2 text-sm font-black ${view === v ? 'bg-tenant-primary text-white' : 'text-brand-muted'}`}>{l}</button>)}
      </div>
      {notice && <p role="status" className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">{notice}</p>}

      {view === 'charges' && (
        <section className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2"><button type="button" onClick={() => shiftMonth(-1)} aria-label="Mês anterior" className="rounded-xl border border-brand-border p-2"><ChevronLeft size={16} /></button><b className="min-w-36 text-center">{monthLabel(month)}</b><button type="button" onClick={() => shiftMonth(1)} aria-label="Próximo mês" className="rounded-xl border border-brand-border p-2"><ChevronRight size={16} /></button></div>
            <button type="button" onClick={generate} className={btnPrimary}><QrCode size={16} />Gerar cobranças do mês</button>
          </div>
          {state.payment.method !== 'pix' && <p className="mt-3 text-sm text-brand-muted">Para gerar o Pix, configure sua chave em <button type="button" onClick={onOpenSetup} className="font-bold text-tenant-primary underline">Como você recebe</button>.</p>}
          {charges.length === 0 ? <p className="mt-6 rounded-3xl border border-dashed border-brand-border p-6 text-center text-sm text-brand-muted">Nenhuma cobrança em {monthLabel(month)}. Toque em "Gerar cobranças do mês".</p> : (
            <ul className="mt-4 grid gap-3">
              {charges.map((c) => {
                const s = studentOf(c); if (!s) return null;
                const isLate = c.status === 'PENDING' && c.dueDate < today;
                return (
                  <li key={c.id} className="rounded-3xl border border-brand-border bg-brand-surface p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="min-w-0 flex-1"><b className="block truncate">{s.name}</b><small className="text-brand-muted">{money(c.amount)} · vence {brDate(c.dueDate)}{s.isMinor ? ` · resp. ${s.guardianName}` : ''}</small></div>
                      <span className={`rounded-full px-3 py-1 text-xs font-black ${c.status === 'PAID' ? 'bg-emerald-100 text-emerald-800' : isLate ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>{c.status === 'PAID' ? `Pago ${c.paidAt ? brDate(c.paidAt.slice(0, 10)) : ''}` : isLate ? 'Atrasado' : 'Pendente'}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => setOpenCharge(openCharge === c.id ? null : c.id)} className={`${btnGhost} min-h-10 px-4`}><QrCode size={15} />{openCharge === c.id ? 'Esconder Pix' : 'Ver Pix'}</button>
                      <button type="button" onClick={() => copy(chargeMessage(s, c, state.profile.name), s.isMinor ? 'Mensagem copiada. Cole no WhatsApp do responsável.' : 'Mensagem copiada. Cole no WhatsApp do aluno.')} className={`${btnGhost} min-h-10 px-4`}><MessageCircle size={15} />Copiar mensagem</button>
                      {c.status === 'PENDING'
                        ? <button type="button" onClick={() => setState((p) => ({ ...p, charges: p.charges.map((x) => x.id === c.id ? { ...x, status: 'PAID', paidAt: new Date().toISOString() } : x) }))} className={`${btnPrimary} min-h-10 px-4`}><Check size={15} />Marcar como pago</button>
                        : <button type="button" onClick={() => setState((p) => ({ ...p, charges: p.charges.map((x) => x.id === c.id ? { ...x, status: 'PENDING', paidAt: null } : x) }))} className={`${btnGhost} min-h-10 px-4`}>Desfazer pago</button>}
                    </div>
                    {openCharge === c.id && (
                      <div className="mt-4 grid gap-4 sm:grid-cols-[200px_1fr]">
                        <PixQr payload={c.payload} />
                        <div className="min-w-0"><p className="text-xs font-black text-brand-muted">PIX COPIA E COLA · ID {c.txid}</p><p data-testid="pix-payload" className="mt-1 break-all rounded-2xl bg-brand-surface-2 p-3 font-mono text-xs">{c.payload}</p>
                          <button type="button" onClick={() => copy(c.payload, 'Pix copia e cola copiado.')} className={`${btnGhost} mt-2 min-h-10 px-4`}><Copy size={15} />Copiar Pix</button></div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {view === 'students' && (
        <section className="mt-4">
          {editing ? <div className="rounded-3xl border border-brand-border bg-brand-surface p-5"><StudentForm initial={editing === 'new' ? undefined : editing} onCancel={() => setEditing(null)} onDelete={(d) => { setState((p) => ({ ...p, students: p.students.filter((x) => x.id !== d.id), charges: p.charges.filter((c) => c.studentId !== d.id) })); setEditing(null); setNotice(`${d.name} e as cobranças dele foram excluídos.`); }} onSave={(s) => { setState((p) => ({ ...p, students: p.students.some((x) => x.id === s.id) ? p.students.map((x) => x.id === s.id ? s : x) : [...p.students, s], steps: { ...p.steps, students: true } })); setEditing(null); setNotice(`${s.name} salvo.`); }} /></div> : (
            <>
              <button type="button" onClick={() => setEditing('new')} className={btnPrimary}><Plus size={16} />Novo aluno</button>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {state.students.map((s) => (
                  <li key={s.id}><button type="button" onClick={() => setEditing(s)} className="w-full rounded-3xl border border-brand-border bg-brand-surface p-4 text-left hover:border-tenant-primary">
                    <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-tenant-primary/15 font-black text-tenant-primary">{s.name[0]}</span><div className="min-w-0"><b className="block truncate">{s.name}</b><small className="text-brand-muted">{s.level} · {s.objective || 'sem objetivo'}</small></div></div>
                    <p className="mt-3 text-sm"><b>{money(s.monthlyFee)}</b> · vence dia {s.dueDay}{s.schedule ? ` · ${s.schedule}` : ''}</p>
                    {s.isMinor && <p className="mt-1 text-xs text-brand-muted">Responsável: {s.guardianName}</p>}
                  </button></li>
                ))}
              </ul>
              {state.students.length === 0 && <p className="mt-4 text-sm text-brand-muted"><Users size={16} className="inline" /> Nenhum aluno ainda.</p>}
            </>
          )}
        </section>
      )}
    </div>
  );
};
