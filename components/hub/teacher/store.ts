// Instalação guiada, alunos e cobranças do professor — versão de STAGING:
// os dados ficam no navegador (localStorage, por conta do Hub). A versão de servidor é a próxima etapa.
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { PixKeyType } from './pix';
import { buildPixPayload, pixTxid } from './pix';

export const TEACHER_OPS_ENABLED = import.meta.env.VITE_HUB_TEACHER_OPS === 'true';

export interface TeacherStudent {
  id: string;
  name: string;
  whatsapp: string;
  email: string;
  isMinor: boolean;
  guardianName: string;
  guardianWhatsapp: string;
  level: string;
  objective: string;
  monthlyFee: number;
  dueDay: number;
  schedule: string;
  createdAt: string;
}

export interface TeacherCharge {
  id: string;
  studentId: string;
  month: string; // YYYY-MM
  amount: number;
  dueDate: string; // YYYY-MM-DD
  status: 'PENDING' | 'PAID';
  paidAt: string | null;
  txid: string;
  payload: string;
}

export interface TeacherOpsState {
  version: 1;
  profile: { name: string; photo: string | null; lessonType: '' | 'online' | 'presencial' | 'ambos' };
  payment: { method: '' | 'pix' | 'asaas'; keyType: PixKeyType; key: string; receiverName: string; city: string };
  whatsappInterest: boolean;
  steps: Record<SetupStepId, boolean>;
  setupDismissed: boolean;
  students: TeacherStudent[];
  charges: TeacherCharge[];
}

export const SETUP_STEPS = ['profile', 'students', 'payment', 'whatsapp', 'done'] as const;
export type SetupStepId = typeof SETUP_STEPS[number];

const keyFor = (accountId: string) => `ww-hub-teacher-ops:v1:${accountId}`;

export const emptyState = (name = ''): TeacherOpsState => ({
  version: 1,
  profile: { name, photo: null, lessonType: '' },
  payment: { method: '', keyType: 'email', key: '', receiverName: '', city: '' },
  whatsappInterest: false,
  steps: { profile: false, students: false, payment: false, whatsapp: false, done: false },
  setupDismissed: false,
  students: [],
  charges: [],
});

export function loadState(accountId: string, name = ''): TeacherOpsState {
  try {
    const raw = localStorage.getItem(keyFor(accountId));
    if (raw) {
      const parsed = JSON.parse(raw) as TeacherOpsState;
      if (parsed?.version === 1) return { ...emptyState(name), ...parsed, steps: { ...emptyState().steps, ...parsed.steps } };
    }
  } catch {}
  return emptyState(name);
}

export function saveState(accountId: string, state: TeacherOpsState) {
  try { localStorage.setItem(keyFor(accountId), JSON.stringify(state)); } catch {}
}

export const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export const localISODate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const currentMonth = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function dueDateFor(month: string, dueDay: number): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${month}-${String(Math.min(Math.max(dueDay, 1), last)).padStart(2, '0')}`;
}

export const chargeTxid = (student: TeacherStudent, month: string) =>
  pixTxid(`WW${student.id.replace(/-/g, '').slice(0, 10)}${month.replace('-', '')}`);

/** Cria as cobranças do mês que faltam (uma por aluno ativo). Devolve quantas criou. */
export function generateMonthCharges(state: TeacherOpsState, month: string): { state: TeacherOpsState; created: number; error?: string } {
  const p = state.payment;
  if (p.method !== 'pix' || !p.key || !p.receiverName) return { state, created: 0, error: 'Configure a sua chave Pix em "Como você recebe".' };
  const charges = [...state.charges];
  let created = 0;
  for (const s of state.students) {
    if (!(s.monthlyFee > 0) || charges.some((c) => c.studentId === s.id && c.month === month)) continue;
    const txid = chargeTxid(s, month);
    charges.push({
      id: newId(), studentId: s.id, month, amount: s.monthlyFee, dueDate: dueDateFor(month, s.dueDay), status: 'PENDING', paidAt: null, txid,
      payload: buildPixPayload({ key: p.key, keyType: p.keyType, receiverName: p.receiverName, city: p.city || 'BRASIL', amount: s.monthlyFee, txid, description: `Aulas ${month}` }),
    });
    created += 1;
  }
  return { state: { ...state, charges }, created };
}

export const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const brDate = (iso: string) => iso.split('-').reverse().join('/');
export const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const label = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

export function chargeMessage(student: TeacherStudent, charge: TeacherCharge, teacherName: string) {
  const toGuardian = student.isMinor && student.guardianName;
  const first = toGuardian ? student.guardianName.split(' ')[0] : student.name.split(' ')[0];
  const whose = toGuardian ? ` de ${student.name.split(' ')[0]}` : '';
  return `Olá, ${first}! Segue a mensalidade das aulas de inglês${whose} de ${monthLabel(charge.month).toLowerCase()}: ${money(charge.amount)}, vencimento ${brDate(charge.dueDate)}.\n\nPix copia e cola:\n${charge.payload}\n\nObrigado! ${teacherName}`.trim();
}

/** 3 alunos fictícios para a conta demo (sem dado real). */
export function demoStudents(): TeacherStudent[] {
  const now = new Date().toISOString();
  return [
    { id: newId(), name: 'Ana Demo', whatsapp: '(11) 90000-0001', email: 'ana.demo@example.invalid', isMinor: false, guardianName: '', guardianWhatsapp: '', level: 'A1', objective: 'Inglês para o trabalho', monthlyFee: 320, dueDay: 5, schedule: 'Seg e Qua, 19h', createdAt: now },
    { id: newId(), name: 'Bruno Demo', whatsapp: '(11) 90000-0002', email: 'bruno.demo@example.invalid', isMinor: false, guardianName: '', guardianWhatsapp: '', level: 'B1', objective: 'Prova de proficiência', monthlyFee: 400, dueDay: 10, schedule: 'Ter e Qui, 7h30', createdAt: now },
    { id: newId(), name: 'Lia Demo', whatsapp: '', email: '', isMinor: true, guardianName: 'Marta Demo', guardianWhatsapp: '(11) 90000-0003', level: 'A2', objective: 'Reforço escolar', monthlyFee: 280, dueDay: 15, schedule: 'Sáb, 10h', createdAt: now },
  ];
}

/** Estado do professor; só lê/grava com a flag ligada e recarrega ao trocar de conta. */
export function useTeacherOps(enabled: boolean, accountId: string, teacherName: string, seedDemo: boolean) {
  const init = (): TeacherOpsState => {
    if (!enabled) return emptyState(teacherName);
    const loaded = loadState(accountId, teacherName);
    return seedDemo && loaded.students.length === 0 && !loaded.steps.students ? { ...loaded, students: demoStudents() } : loaded;
  };
  const [slot, setSlot] = useState(() => ({ accountId, state: init() }));
  useEffect(() => { if (slot.accountId !== accountId) setSlot({ accountId, state: init() }); }, [accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled && slot.accountId === accountId) saveState(slot.accountId, slot.state); }, [enabled, accountId, slot]);
  const setState: Dispatch<SetStateAction<TeacherOpsState>> = (next) =>
    setSlot((cur) => ({ ...cur, state: typeof next === 'function' ? (next as (p: TeacherOpsState) => TeacherOpsState)(cur.state) : next }));
  return [slot.accountId === accountId ? slot.state : init(), setState] as const;
}
