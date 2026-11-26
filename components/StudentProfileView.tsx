import LessonHistoryPanel from './LessonHistoryPanel';
import TeacherStudentTerms from './TeacherStudentTerms';
import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  X, Loader2, Flame, Gem, Heart, CalendarCheck, AlertTriangle, TrendingUp,
  BookOpen, MessageSquarePlus, DollarSign, History, User as UserIcon, Phone, Trophy, Users, ArrowRightLeft, FileSignature, FileText
} from 'lucide-react';
import { isStudentContractContext } from '../lib/studentContract';
import { User as UserType, UserRole } from '../types';
import TeacherTransferGenerator from './TeacherTransferGenerator';
import StudentHandover from './StudentHandover';
import StudentLessonRecordsErasure from './StudentLessonRecordsErasure';
import StudentPlanChangeModal from './StudentPlanChangeModal';
import StudentRenewalModal from './StudentRenewalModal';
import StudentContractModal from './StudentContractModal';
import StudentManualPixManager from './StudentManualPixManager';
import { hasActiveAsaasSubscription } from '../lib/studentSubscriptionStatus';
import { isSchoolClosedLog, schoolClosedLabel, SCHOOL_CLOSED_BADGE_CLASS } from '../lib/schoolClosure';

interface Props {
  studentId: string;
  user: UserType;
  onClose: () => void;
}

const PRESENCE_LABEL: Record<string, { txt: string; cls: string }> = {
  COMPLETED: { txt: 'Realizada', cls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20' },
  STUDENT_ABSENCE: { txt: 'Falta Aluno', cls: 'bg-orange-50 text-orange-600 dark:bg-orange-900/20' },
  TEACHER_ABSENCE: { txt: 'Falta Prof.', cls: 'bg-red-50 text-red-600 dark:bg-red-900/20' },
  EXPIRED: { txt: 'Expirada', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800' },
  'Falta Justificada': { txt: 'Falta Just.', cls: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20' },
};
const PAY_LABEL: Record<string, { txt: string; cls: string }> = {
  RECEIVED: { txt: 'Pago', cls: 'text-emerald-600' },
  RECEIVED_IN_CASH: { txt: 'Pago (dinheiro)', cls: 'text-emerald-600' },
  PENDING: { txt: 'Pendente', cls: 'text-amber-600' },
  OVERDUE: { txt: 'Atrasado', cls: 'text-red-600' },
  DUNNING_REQUESTED: { txt: 'Em cobrança', cls: 'text-red-600' },
};
const NOTE_CATS = ['GERAL', 'PROGRESSO', 'COMPORTAMENTO', 'DIFICULDADE', 'ELOGIO'];

const CLASS_ORIGIN_LABEL: Record<string, string> = {
  BOOKING: 'Agenda fixa',
  REGULAR: 'Agenda fixa',
  RESCHEDULE: 'Reposição',
  REPOSICAO: 'Reposição',
  APPOINTMENT: 'Experimental/treino',
  EXPERIMENTAL: 'Experimental',
  TRAINING: 'Treino',
  MANUAL: 'Manual',
};

const fmtClassTime = (value: unknown) => {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{2}:\d{2}/.test(raw)) return raw.slice(0, 5);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

const StudentProfileView: React.FC<Props> = ({ studentId, user, onClose }) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'overview' | 'classes' | 'notes' | 'financial' | 'history' | 'handover'>('overview');
  // Depois de apagar os registros das aulas, o dossiê é recarregado do zero.
  const [handoverKey, setHandoverKey] = useState(0);
  const [newNote, setNewNote] = useState('');
  const [noteCat, setNoteCat] = useState('GERAL');
  const [savingNote, setSavingNote] = useState(false);

  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [applying, setApplying] = useState(false);

  // Alunos vinculados: perfis que têm este titular como responsável financeiro (guardian_id)
  const [dependents, setDependents] = useState<any[]>([]);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showPlanChange, setShowPlanChange] = useState(false);
  const [showRenewal, setShowRenewal] = useState(false);
  const [showContract, setShowContract] = useState(false);
  // Só a direção vê: aluno que nunca assinou contrato no sistema ganha o botão Contrato.
  const [contractMissing, setContractMissing] = useState(false);
  const [serasaBusy, setSerasaBusy] = useState<string | null>(null);

  // Negativação Serasa (via Asaas) de uma cobrança vencida — só admin (a aba financeira é gated).
  const negativarSerasa = async (pay: any) => {
    const payId = pay.asaas_payment_id || (pay.invoice_url ? 'pay_' + String(pay.invoice_url).split('/').pop() : null);
    if (!payId) { alert('Sem identificador de fatura no Asaas para esta cobrança.'); return; }
    if (!window.confirm('Negativar esta dívida no Serasa (via Asaas)?\n\nRegistra a negativação do CPF do aluno sobre a cobrança vencida. Use apenas após as tentativas de negociação.')) return;
    setSerasaBusy(payId);
    try {
      const { data: r, error } = await supabase.functions.invoke('school-admin', { body: { action: 'serasaNegativar', paymentId: payId } });
      const apiErr = r?.data?.errors?.[0]?.description;
      if (error || !r?.ok) throw new Error(apiErr || r?.error || error?.message || 'falha');
      alert('Negativação enviada ao Asaas/Serasa com sucesso.');
      load();
    } catch (e: any) {
      alert('Não foi possível negativar: ' + (e.message || 'tente novamente.') + '\n\nO Asaas exige boleto vencido e cadastro completo do cliente (CPF, endereço).');
    } finally {
      setSerasaBusy(null);
    }
  };

  const load = async () => {
    setLoading(true);
    const { data: d, error } = await supabase.rpc('get_student_overview', { p_student_id: studentId });
    if (error || d?.error) {
      setData({ error: d?.error || error?.message || 'erro' });
    } else {
      setData(d);
      if (d?.can_edit_financial) {
        const [{ data: bal }, { data: deps }] = await Promise.all([
          supabase.rpc('get_student_credit_balance', { p_student_id: studentId }),
          supabase.rpc('get_authorized_profile_dependents', { p_guardian_id: studentId }),
        ]);
        setCreditBalance(Number(bal) || 0);
        const dependentRows = (deps as any[]) || [];
        let subscriptionTruth: any[] = [];
        if (dependentRows.length > 0) {
          const { data: truthRows, error: truthError } = await supabase
            .from('profiles')
            .select('id,asaas_subscription_status,lifecycle_status')
            .in('id', dependentRows.map((dependent) => dependent.id));
          if (truthError) {
            console.error('Não foi possível conferir o status das assinaturas vinculadas:', truthError);
          } else {
            subscriptionTruth = truthRows || [];
          }
        }
        const truthById = new Map(subscriptionTruth.map((row) => [String(row.id), row]));
        setDependents(dependentRows.map((dependent) => ({
          ...dependent,
          ...(truthById.get(String(dependent.id)) || {}),
        })));
      } else {
        setDependents([]);
      }
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, [studentId]);

  const isAdmin = data?.can_edit_financial === true;
  // Decisão financeira é da direção: o servidor recusa os outros papéis de novo.
  const canRenew = isAdmin && (user?.role === UserRole.SCHOOL_ADMIN || user?.role === UserRole.SUPER_ADMIN);

  const loadContractState = useCallback(async () => {
    const { data: context, error } = await supabase.rpc('get_student_contract_context', { p_student: studentId });
    setContractMissing(!error && isStudentContractContext(context) && !context.student.contract_accepted);
  }, [studentId]);
  useEffect(() => { if (canRenew) void loadContractState(); }, [canRenew, loadContractState]);

  const applyCredit = async () => {
    if (creditBalance <= 0) return;
    if (!confirm(`Aplicar R$ ${creditBalance.toFixed(2).replace('.', ',')} de crédito na próxima cobrança pendente deste aluno?`)) return;
    setApplying(true);
    const { data: res, error } = await supabase.rpc('apply_credit_next_pending', { p_student_id: studentId });
    setApplying(false);
    if (error || res?.ok === false) { alert(res?.error === 'sem_cobranca_pendente' ? 'Sem cobrança pendente para aplicar.' : 'Erro ao aplicar crédito.'); return; }
    alert(`Crédito aplicado: R$ ${Number(res.applied || 0).toFixed(2).replace('.', ',')}.\n⚠️ Se a cobrança estiver sincronizada na Asaas, ajuste o valor lá também.`);
    load();
  };

  const addNote = async () => {
    if (!newNote.trim()) return;
    setSavingNote(true);
    const { error } = await supabase.from('student_teacher_notes').insert({
      tenant_id: (user as any).tenantId || (user as any).tenant_id,
      student_id: studentId,
      author_id: user.id,
      author_name: (user as any).name || (user as any).full_name || 'Professor',
      category: noteCat,
      note: newNote.trim(),
    });
    setSavingNote(false);
    if (!error) { setNewNote(''); load(); }
    else alert('Erro ao salvar observação: ' + error.message);
  };

  const fmtDate = (d?: string) => d ? new Date(d.length <= 10 ? d + 'T00:00:00' : d).toLocaleDateString('pt-BR') : '—';
  const money = (v: any) => v != null ? `R$ ${Number(v).toFixed(2).replace('.', ',')}` : '—';

  const p = data?.profile;
  const freq = data?.frequency;
  const gami = data?.gamification;
  const risk = (() => {
    // recomputa nível de risco a partir dos dados (mesma lógica da lista)
    const reasons: string[] = [];
    if ((data?.financial?.first_overdue_at) || (data?.payments || []).some((x: any) => x.status === 'OVERDUE')) reasons.push('Pagamento em atraso');
    if (freq && freq.rate != null && (freq.attended_90 + freq.absent_90) >= 3 && freq.rate < 60) reasons.push(`Frequência baixa (${freq.rate}%)`);
    const lvl = reasons.length >= 2 ? 'HIGH' : reasons.length === 1 ? 'MEDIUM' : 'LOW';
    return { lvl, reasons };
  })();

  const tabs: [string, string][] = [
    ['overview', 'Visão Geral'],
    ['classes', 'Aulas'],
    ['notes', 'Observações'],
    ['handover', 'Continuidade pedagógica'],
    ...(isAdmin ? [['financial', 'Financeiro'], ['history', 'Histórico']] as [string, string][] : []),
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-brand-surface w-full max-w-3xl rounded-3xl border border-brand-border shadow-2xl my-6" onClick={e => e.stopPropagation()}>
        {loading ? (
          <div className="p-16 flex justify-center"><Loader2 className="animate-spin text-brand-accent" size={32} /></div>
        ) : data?.error ? (
          <div className="p-12 text-center">
            <AlertTriangle className="mx-auto text-amber-500 mb-3" size={32} />
            <p className="text-brand-text font-bold">{data.error === 'sem_permissao' ? 'Você não tem acesso a este aluno.' : 'Não foi possível carregar.'}</p>
            <button onClick={onClose} className="mt-4 px-4 py-2 bg-brand-surface-2 rounded-xl text-sm font-bold">Fechar</button>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="p-6 border-b border-brand-border flex items-center gap-4">
              <img src={p.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(p.full_name || 'A')}`} className="w-16 h-16 rounded-2xl object-cover" alt={p.full_name} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold text-brand-text truncate">{p.full_name}</h2>
                  {p.is_kids && <span className="text-[10px] font-black bg-pink-100 text-pink-600 px-2 py-0.5 rounded-full">🧸 KIDS</span>}
                  {p.module && <span className="text-[10px] font-black bg-brand-accent/10 text-brand-accent px-2 py-0.5 rounded-full">{p.module}</span>}
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${p.status === 'Ativo' || p.lifecycle_status === 'active' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'}`}>
                    {p.status || (p.lifecycle_status === 'suspended' ? 'Inativo' : 'Ativo')}
                  </span>
                  {risk.lvl !== 'LOW' && (
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${risk.lvl === 'HIGH' ? 'bg-red-500 text-white' : 'bg-amber-400 text-amber-900'}`}>
                      {risk.lvl === 'HIGH' ? '⚠ ALTO RISCO' : '⚠ ATENÇÃO'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-brand-muted mt-1 flex items-center gap-3 flex-wrap">
                  {p.professor_name && <span className="flex items-center gap-1"><UserIcon size={11} />{p.professor_name}</span>}
                  {p.phone && <span className="flex items-center gap-1"><Phone size={11} />{p.phone}</span>}
                  <span>Desde {fmtDate(p.start_date || p.created_at)}</span>
                </p>
              </div>
              {canRenew && contractMissing && (
                <button data-tour="student-contract" onClick={() => setShowContract(true)} title="Gerar o contrato completo"
                  className="px-3 py-2 rounded-xl bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <FileText size={14} /> Contrato
                </button>
              )}
              {canRenew && (
                <button data-tour="student-renewal" onClick={() => setShowRenewal(true)} title="Renovar contrato"
                  className="px-3 py-2 rounded-xl bg-brand-accent/10 text-brand-accent hover:bg-brand-accent/20 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <FileSignature size={14} /> Renovar
                </button>
              )}
              {isAdmin && (
                <button onClick={() => setShowPlanChange(true)} title="Mudar plano (frequência e valor)"
                  className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <TrendingUp size={14} /> Mudar plano
                </button>
              )}
              {isAdmin && (
                <button onClick={() => setShowTransfer(true)} title="Transferir de professor"
                  className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                  <ArrowRightLeft size={14} /> Transferir
                </button>
              )}
              <button onClick={onClose} className="p-2 rounded-xl hover:bg-brand-surface-2 text-brand-muted"><X size={20} /></button>
            </div>

            {showPlanChange && (
              <StudentPlanChangeModal
                tenantId={(user as any)?.tenantId || (user as any)?.tenant_id}
                student={{
                  id: studentId,
                  full_name: p.full_name,
                  class_frequency: p.class_frequency,
                  monthly_fee: data.financial?.monthly_fee,
                  phone: p.phone,
                }}
                onClose={() => setShowPlanChange(false)}
              />
            )}

            {showRenewal && (
              <StudentRenewalModal
                studentId={studentId}
                onClose={() => setShowRenewal(false)}
                onChanged={() => void load()}
                onRequestContract={() => { setShowRenewal(false); setShowContract(true); }}
              />
            )}

            {showContract && (
              <StudentContractModal studentId={studentId} onClose={() => setShowContract(false)} onChanged={() => void loadContractState()} />
            )}

            {showTransfer && (
              <TeacherTransferGenerator
                tenantId={(user as any)?.tenantId || (user as any)?.tenant_id}
                student={{ id: studentId, full_name: p.full_name, professor_id: p.professor_id, class_frequency: p.class_frequency }}
                onClose={() => setShowTransfer(false)}
              />
            )}

            {/* Termo pendente: é o que explica o aluno pago sem aula fixa, e assina aqui mesmo. */}
            <div className="px-6 pt-4 empty:hidden"><TeacherStudentTerms studentId={studentId} /></div>

            {/* Tabs */}
            <div className="flex gap-1 px-4 pt-3 border-b border-brand-border overflow-x-auto">
              {tabs.map(([id, label]) => (
                <button key={id} onClick={() => setTab(id as any)}
                  className={`px-4 py-2.5 text-sm font-bold rounded-t-xl whitespace-nowrap transition-all ${tab === id ? 'text-brand-accent border-b-2 border-brand-accent' : 'text-brand-muted hover:text-brand-text'}`}>
                  {label}
                </button>
              ))}
            </div>

            <div className="p-6 max-h-[60vh] overflow-y-auto">
              {tab === 'handover' && <React.Fragment key={handoverKey}><StudentHandover studentId={studentId} /></React.Fragment>}
              {/* Exclusão a pedido do aluno: só a direção (o servidor confere de novo). */}
              {tab === 'handover' && user?.role === UserRole.SCHOOL_ADMIN && (
                <div className="mt-6">
                  <StudentLessonRecordsErasure studentId={studentId} onErased={() => setHandoverKey(key => key + 1)} />
                </div>
              )}
              {/* OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-5">
                  {risk.reasons.length > 0 && (
                    <div className="bg-red-50/60 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-2xl p-4">
                      <p className="text-xs font-bold text-red-600 mb-2 flex items-center gap-1"><AlertTriangle size={14} /> Sinais de risco de evasão</p>
                      <div className="flex flex-wrap gap-2">
                        {risk.reasons.map((r, i) => <span key={i} className="text-xs bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 px-2 py-1 rounded-lg">{r}</span>)}
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Metric icon={<CalendarCheck size={16} />} label="Frequência (90d)" value={freq?.rate != null ? `${freq.rate}%` : '—'} sub={`${freq?.attended_90 || 0} aulas / ${freq?.absent_90 || 0} faltas`} />
                    <Metric icon={<Flame size={16} className="text-orange-500" />} label="Ofensiva" value={`${gami?.streak || 0}`} sub="dias seguidos" />
                    <Metric icon={<Gem size={16} className="text-sky-500" />} label="XP" value={`${gami?.xp || 0}`} sub={`Nível ${gami?.level || 1}`} />
                    <Metric icon={<Heart size={16} className="text-rose-500" />} label="Vidas" value={`${gami?.hearts ?? 5}/5`} sub="gamificação" />
                  </div>
                  <div className="grid md:grid-cols-2 gap-3">
                    <InfoBox title="Dados">
                      <Row k="Profissão" v={p.occupation} />
                      <Row k="WhatsApp" v={p.phone || p.attendance_phone} />
                      <Row k="Status" v={p.status || (p.lifecycle_status === 'suspended' ? 'Inativo' : 'Ativo')} />
                      {isAdmin && <Row k="E-mail" v={p.email} />}
                      {p.is_kids && <><Row k="Responsável" v={p.guardian_name} /><Row k="Tel. responsável" v={p.guardian_phone} /></>}
                      <Row k="Interesses" v={Array.isArray(p.interests) ? p.interests.join(', ') : p.interests} />
                    </InfoBox>
                    {isAdmin && (
                      <InfoBox title="Financeiro">
                        <Row k="Mensalidade" v={money(data.financial?.monthly_fee)} />
                        <Row k="Vencimento" v={data.financial?.due_day ? `dia ${data.financial.due_day}` : '—'} />
                        <Row k="Status" v={data.financial?.status_financial} />
                      </InfoBox>
                    )}
                  </div>

                  {/* Alunos vinculados (beneficiários cobrados no CPF deste titular) */}
                  {dependents.length > 0 && (
                    <div className="bg-indigo-50/60 dark:bg-indigo-900/10 border border-indigo-200 dark:border-indigo-900/30 rounded-2xl p-4">
                      <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300 mb-3 flex items-center gap-1.5">
                        <Users size={14} /> Alunos vinculados — cobrados neste CPF ({dependents.length})
                      </p>
                      <div className="space-y-2">
                        {dependents.map((dep) => (
                          <div key={dep.id} className="flex items-center justify-between gap-3 bg-brand-surface dark:bg-slate-900 border border-brand-border rounded-xl px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-brand-text dark:text-slate-200 truncate">{dep.full_name}</p>
                              <p className="text-[11px] text-brand-muted truncate">{dep.email || '—'}</p>
                            </div>
                            <div className="text-right shrink-0">
                              {isAdmin && <p className="text-sm font-bold text-brand-text dark:text-slate-200">{money(dep.monthly_fee)}</p>}
                              <p className="text-[10px] font-bold uppercase tracking-widest text-brand-muted">
                                {hasActiveAsaasSubscription(dep)
                                  ? 'Assinatura ativa'
                                  : dep.subscription_id
                                    ? 'Assinatura inativa'
                                    : 'Sem assinatura'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                      {isAdmin && (
                        <p className="text-[11px] text-brand-muted mt-2 pt-2 border-t border-indigo-200/60 dark:border-indigo-900/30">
                          Total mensal neste CPF (titular + vinculados):{' '}
                          <strong className="text-brand-text dark:text-slate-200">
                            {money((Number(data.financial?.monthly_fee) || 0) + dependents.reduce((s, d) => s + (Number(d.monthly_fee) || 0), 0))}
                          </strong>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Histórico operacional e pedagógico do aluno */}
              {tab === 'classes' && (
                <div className="space-y-2">
                  <LessonHistoryPanel user={user} initialStudentId={studentId} defaultTeacherId={p.professor_id} />
                  {(data.classes || []).length === 0 ? <Empty txt="Nenhuma aula registrada." /> :
                    (data.classes || []).map((c: any, i: number) => {
                      const pl = isSchoolClosedLog(c.presence) ? { txt: schoolClosedLabel(c.subtype), cls: SCHOOL_CLOSED_BADGE_CLASS } : (PRESENCE_LABEL[c.presence] || { txt: c.presence, cls: 'bg-slate-100 text-slate-500' });
                      const classDate = c.date || c.class_date;
                      const rawTime = c.time || c.class_time || c.time_slot || c.booking_time || c.reschedule_time || c.start_time;
                      const classTime = fmtClassTime(rawTime);
                      const classId = c.id || c.class_log_id || c.log_id || c.booking_id || c.reschedule_id || c.appointment_id;
                      const rawOrigin = c.origin || c.origin_type || c.lesson_origin || c.source_type || c.source;
                      const inferredOrigin = c.reschedule_id
                        ? 'Reposição'
                        : c.appointment_id
                          ? 'Experimental/treino'
                          : c.booking_id
                            ? 'Agenda fixa'
                            : '';
                      const origin = rawOrigin
                        ? CLASS_ORIGIN_LABEL[String(rawOrigin).toUpperCase()] || String(rawOrigin).replaceAll('_', ' ')
                        : inferredOrigin;
                      return (
                        <div key={classId || `${classDate || 'sem-data'}-${classTime || 'sem-hora'}-${i}`} className="border border-brand-border rounded-xl p-3 bg-brand-surface-2/40">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-brand-text">
                              {fmtDate(classDate)}{classTime ? ` às ${classTime}` : ''}
                            </span>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${pl.cls}`}>{pl.txt}</span>
                          </div>
                          {(origin || classId) && (
                            <p className="text-[10px] text-brand-muted mt-1 break-all">
                              {origin && <span>{origin}</span>}
                              {origin && classId && <span> · </span>}
                              {classId && <span>ID <span className="font-mono">{classId}</span></span>}
                            </p>
                          )}
                          {c.content && <p className="text-xs text-brand-muted mt-1"><b>Conteúdo:</b> {c.content}</p>}
                          {c.difficulties && <p className="text-xs text-brand-muted mt-0.5"><b>Dificuldades:</b> {c.difficulties}</p>}
                          {c.homework && <p className="text-xs text-brand-muted mt-0.5"><b>Tarefa:</b> {c.homework}</p>}
                          {c.teacher && <p className="text-[10px] text-brand-muted mt-1">Prof. {c.teacher}</p>}
                        </div>
                      );
                    })}
                </div>
              )}

              {/* NOTES */}
              {tab === 'notes' && (
                <div className="space-y-4">
                  <div className="bg-brand-surface-2/50 border border-brand-border rounded-2xl p-4">
                    <p className="text-xs font-bold text-brand-text mb-2 flex items-center gap-1"><MessageSquarePlus size={14} /> Nova observação</p>
                    <div className="flex gap-2 mb-2 flex-wrap">
                      {NOTE_CATS.map(c => (
                        <button key={c} onClick={() => setNoteCat(c)} className={`text-[10px] font-bold px-2 py-1 rounded-lg ${noteCat === c ? 'bg-brand-accent text-white' : 'bg-brand-surface text-brand-muted border border-brand-border'}`}>{c}</button>
                      ))}
                    </div>
                    <textarea value={newNote} onChange={e => setNewNote(e.target.value)} rows={2} placeholder="Ex: Evoluiu muito no speaking, mas precisa reforçar past tense."
                      className="w-full text-sm p-3 rounded-xl border border-brand-border bg-brand-surface text-brand-text resize-none" />
                    <button onClick={addNote} disabled={savingNote || !newNote.trim()} className="mt-2 px-4 py-2 bg-brand-accent text-white rounded-xl text-xs font-bold disabled:opacity-50">
                      {savingNote ? 'Salvando…' : 'Adicionar'}
                    </button>
                  </div>
                  {(data.notes || []).length === 0 ? <Empty txt="Nenhuma observação ainda." /> :
                    (data.notes || []).map((n: any) => (
                      <div key={n.id} className="border border-brand-border rounded-xl p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black bg-brand-accent/10 text-brand-accent px-2 py-0.5 rounded-full">{n.category}</span>
                          <span className="text-[10px] text-brand-muted">{n.author_name} · {fmtDate(n.created_at)}</span>
                        </div>
                        <p className="text-sm text-brand-text mt-2">{n.note}</p>
                      </div>
                    ))}
                </div>
              )}

              {/* FINANCIAL (admin) */}
              {tab === 'financial' && isAdmin && (
                <div className="space-y-2">
                  <StudentManualPixManager studentId={studentId} onGenerated={() => void load()} />
                  {creditBalance > 0 && (
                    <div className="bg-emerald-50/60 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-900/30 rounded-xl p-3 flex items-center justify-between gap-2 mb-2">
                      <div className="text-sm">
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">💰 Crédito disponível: {money(creditBalance)}</span>
                        <p className="text-[11px] text-brand-muted">de indicações — aplicável na próxima cobrança</p>
                      </div>
                      <button onClick={applyCredit} disabled={applying} className="px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold disabled:opacity-50 shrink-0">
                        {applying ? 'Aplicando…' : 'Aplicar crédito'}
                      </button>
                    </div>
                  )}
                  {(data.payments || []).length === 0 ? <Empty txt="Nenhuma cobrança registrada." /> :
                    (data.payments || []).map((pay: any, i: number) => {
                      const pl = PAY_LABEL[pay.status] || { txt: pay.status, cls: 'text-brand-muted' };
                      return (
                        <div key={i} className="border border-brand-border rounded-xl p-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-brand-text">{money(pay.value)}</p>
                            <p className="text-xs text-brand-muted truncate">{pay.description || 'Mensalidade'} · vence {fmtDate(pay.due_date)}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className={`text-xs font-black ${pl.cls}`}>{pl.txt}</span>
                            {pay.invoice_url && <a href={pay.invoice_url} target="_blank" rel="noreferrer" className="block text-[10px] text-brand-accent underline">ver fatura</a>}
                            {pay.status === 'OVERDUE' && (
                              <button
                                onClick={() => negativarSerasa(pay)}
                                disabled={serasaBusy !== null}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-50 dark:bg-red-900/20 text-red-600 text-[10px] font-black uppercase hover:bg-red-100 disabled:opacity-50"
                                title="Negativar no Serasa (via Asaas)"
                              >
                                {serasaBusy ? '...' : 'Negativar Serasa'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}

              {/* HISTORY (admin) */}
              {tab === 'history' && isAdmin && (
                <div className="space-y-2">
                  {(data.audit || []).length === 0 ? <Empty txt="Nenhuma alteração registrada." /> :
                    (data.audit || []).map((a: any, i: number) => (
                      <div key={i} className="border border-brand-border rounded-xl p-3 text-xs">
                        <p className="text-brand-text"><b>{a.field}</b>: <span className="text-red-500 line-through">{a.old_value || '∅'}</span> → <span className="text-emerald-600">{a.new_value || '∅'}</span></p>
                        <p className="text-brand-muted mt-1">{a.changed_by || 'sistema'} · {fmtDate(a.changed_at)}</p>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const Metric: React.FC<{ icon: React.ReactNode; label: string; value: string; sub: string }> = ({ icon, label, value, sub }) => (
  <div className="bg-brand-surface-2/50 border border-brand-border rounded-2xl p-3">
    <div className="flex items-center gap-1 text-brand-muted text-[10px] font-bold uppercase mb-1">{icon}{label}</div>
    <p className="text-xl font-black text-brand-text">{value}</p>
    <p className="text-[10px] text-brand-muted">{sub}</p>
  </div>
);
const InfoBox: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="bg-brand-surface-2/40 border border-brand-border rounded-2xl p-4">
    <p className="text-xs font-bold text-brand-text mb-2">{title}</p>
    <div className="space-y-1">{children}</div>
  </div>
);
const Row: React.FC<{ k: string; v: any }> = ({ k, v }) => (
  <div className="flex justify-between gap-2 text-xs"><span className="text-brand-muted">{k}</span><span className="text-brand-text text-right truncate max-w-[60%]">{v || '—'}</span></div>
);
const Empty: React.FC<{ txt: string }> = ({ txt }) => (
  <div className="py-10 text-center text-brand-muted text-sm opacity-70">{txt}</div>
);

export default StudentProfileView;
