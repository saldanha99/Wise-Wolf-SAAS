// Instalação guiada, alunos e cobranças NO SERVIDOR (30/11/2026, pedido do Vinícius via Chefe, msg 7719cd94).
// A tela continua mexendo num estado único (TeacherOpsState); aqui o "antes × depois" vira chamadas às
// RPCs do servidor (hub_teacher_ops_*, do Dev Wise Wolf Plataforma). O servidor é a fonte da verdade:
// se uma chamada falhar, o front recarrega o estado de lá.
import type { TeacherCharge, TeacherOpsState, TeacherStudent } from './store';

export type TeacherOpsOp =
  | { kind: 'settings'; payload: SettingsPayload }
  | { kind: 'upsert_student'; payload: TeacherStudent }
  | { kind: 'delete_student'; id: string }
  | { kind: 'upsert_charges'; payload: TeacherCharge[] }
  | { kind: 'charge_status'; id: string; status: 'PENDING' | 'PAID' };

export interface SettingsPayload {
  profile: TeacherOpsState['profile'];
  payment: TeacherOpsState['payment'];
  whatsappInterest: boolean;
  steps: TeacherOpsState['steps'];
  setupDismissed: boolean;
}

export const settingsOf = (s: TeacherOpsState): SettingsPayload => ({
  profile: s.profile,
  payment: s.payment,
  whatsappInterest: s.whatsappInterest,
  steps: s.steps,
  setupDismissed: s.setupDismissed,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** O que mudou entre dois estados, na ordem segura (aluno antes das cobranças dele). */
export function planSync(prev: TeacherOpsState, next: TeacherOpsState): TeacherOpsOp[] {
  const ops: TeacherOpsOp[] = [];
  if (!same(settingsOf(prev), settingsOf(next))) ops.push({ kind: 'settings', payload: settingsOf(next) });

  const prevStudents = new Map(prev.students.map((s) => [s.id, s]));
  const nextIds = new Set(next.students.map((s) => s.id));
  for (const s of next.students) {
    const before = prevStudents.get(s.id);
    if (!before || !same(before, s)) ops.push({ kind: 'upsert_student', payload: s });
  }
  for (const s of prev.students) if (!nextIds.has(s.id)) ops.push({ kind: 'delete_student', id: s.id });

  const prevCharges = new Map(prev.charges.map((c) => [c.id, c]));
  const created = next.charges.filter((c) => !prevCharges.has(c.id));
  if (created.length) ops.push({ kind: 'upsert_charges', payload: created });
  for (const c of next.charges) {
    const before = prevCharges.get(c.id);
    if (before && before.status !== c.status) ops.push({ kind: 'charge_status', id: c.id, status: c.status });
  }
  return ops;
}

/** Algo no navegador que vale importar (o servidor só aceita se estiver vazio). */
export const hasBrowserData = (s: TeacherOpsState | null): s is TeacherOpsState =>
  !!s && (s.students.length > 0 || s.charges.length > 0 || !!s.payment.key || Object.values(s.steps).some(Boolean));

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** Normaliza o estado que vem do servidor para o formato da tela (v1). */
export function normalizeServerState(raw: unknown, base: TeacherOpsState): TeacherOpsState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const profile = (r.profile || {}) as Record<string, unknown>;
  const payment = (r.payment || {}) as Record<string, unknown>;
  const steps = (r.steps || {}) as Record<string, unknown>;
  return {
    version: 1,
    profile: { ...base.profile, ...profile, name: str(profile.name) || base.profile.name } as TeacherOpsState['profile'],
    payment: { ...base.payment, ...payment } as TeacherOpsState['payment'],
    whatsappInterest: r.whatsappInterest === true,
    steps: Object.fromEntries(Object.keys(base.steps).map((k) => [k, steps[k] === true])) as TeacherOpsState['steps'],
    setupDismissed: r.setupDismissed === true,
    students: (Array.isArray(r.students) ? r.students : []).map((x) => {
      const s = (x || {}) as Record<string, unknown>;
      return {
        id: str(s.id), name: str(s.name), whatsapp: str(s.whatsapp), email: str(s.email), isMinor: s.isMinor === true,
        guardianName: str(s.guardianName), guardianWhatsapp: str(s.guardianWhatsapp), level: str(s.level), objective: str(s.objective),
        monthlyFee: num(s.monthlyFee), dueDay: num(s.dueDay, 10), schedule: str(s.schedule), createdAt: str(s.createdAt),
      };
    }),
    charges: (Array.isArray(r.charges) ? r.charges : []).map((x) => {
      const c = (x || {}) as Record<string, unknown>;
      return {
        id: str(c.id), studentId: str(c.studentId), month: str(c.month), amount: num(c.amount), dueDate: str(c.dueDate).slice(0, 10),
        status: c.status === 'PAID' ? 'PAID' : 'PENDING', paidAt: c.paidAt ? str(c.paidAt) : null, txid: str(c.txid), payload: str(c.payload),
      } as TeacherCharge;
    }),
  };
}
