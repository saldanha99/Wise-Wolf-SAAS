// Cliente das RPCs da instalação guiada no servidor (backend do Dev Wise Wolf Plataforma,
// migration 20261201030000_hub_teacher_ops). Todas recebem a conta aberta como 1º argumento.
import { supabase } from '../../../lib/supabase';
import type { TeacherOpsState } from './store';
import type { TeacherOpsOp } from './sync';

const call = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  const payload = data as Record<string, unknown> | null;
  if (payload && payload.ok === false) throw new Error(String(payload.code || `${fn}_failed`));
  return payload;
};

export const teacherOpsApi = {
  async get(accountId: string): Promise<{ enabled: boolean; state: unknown }> {
    const data = await call('hub_teacher_ops_get', { p_account_id: accountId });
    return { enabled: data?.enabled === true, state: data?.state ?? null };
  },
  async importState(accountId: string, state: TeacherOpsState): Promise<{ imported: boolean; state: unknown }> {
    const data = await call('hub_teacher_ops_import', { p_account_id: accountId, p_state: state });
    return { imported: data?.imported === true, state: data?.state ?? null };
  },
  async apply(accountId: string, op: TeacherOpsOp): Promise<void> {
    switch (op.kind) {
      case 'settings': await call('hub_teacher_ops_save_settings', { p_account_id: accountId, p: op.payload }); return;
      case 'upsert_student': await call('hub_teacher_ops_upsert_student', { p_account_id: accountId, p: op.payload }); return;
      case 'delete_student': await call('hub_teacher_ops_delete_student', { p_account_id: accountId, p_id: op.id }); return;
      case 'upsert_charges': await call('hub_teacher_ops_upsert_charges', { p_account_id: accountId, p: op.payload }); return;
      case 'charge_status': await call('hub_teacher_ops_set_charge_status', { p_account_id: accountId, p_id: op.id, p_status: op.status }); return;
    }
  },
};
