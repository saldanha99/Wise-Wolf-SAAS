import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), importState: vi.fn(), apply: vi.fn() }));
vi.mock('./api', () => ({ teacherOpsApi: api }));
vi.mock('../../../lib/supabase', () => ({ supabase: {} }));

import { demoStudents, useTeacherOps } from './store';

const serverState = (students = demoStudents()) => ({ enabled: true, state: { steps: {}, students, charges: [] } });

describe('useTeacherOps: fila de gravação no servidor', () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

  it('falha ao salvar: recarrega do servidor e MANTÉM o aviso de erro', async () => {
    api.get.mockResolvedValue(serverState());
    api.apply.mockRejectedValueOnce(new Error('42501'));
    const { result } = renderHook(() => useTeacherOps(true, 'acc-a', 'Prof'));
    await waitFor(() => expect(result.current[2].enabled).toBe(true));
    act(() => { result.current[1]((p) => ({ ...p, whatsappInterest: true })); });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current[2].loading).toBe(false));
    expect(result.current[2].error).toMatch(/Não foi possível salvar/);
    expect(result.current[2].saving).toBe(false);
    expect(result.current[0].whatsappInterest).toBe(false); // voltou ao que o servidor tem
  });

  it('operação enfileirada antes da recarga não roda depois dela', async () => {
    api.get.mockResolvedValue(serverState());
    let failFirst: (e: Error) => void = () => undefined;
    api.apply.mockImplementationOnce(() => new Promise((_, reject) => { failFirst = reject; }));
    const { result } = renderHook(() => useTeacherOps(true, 'acc-a', 'Prof'));
    await waitFor(() => expect(result.current[2].enabled).toBe(true));
    act(() => { result.current[1]((p) => ({ ...p, whatsappInterest: true })); }); // op 1 (vai falhar)
    act(() => { result.current[1]((p) => ({ ...p, setupDismissed: true })); });   // op 2 (velha)
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));
    await act(async () => { failFirst(new Error('boom')); });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current[2].loading).toBe(false));
    expect(api.apply).toHaveBeenCalledTimes(1);
  });

  it('troca de conta: nada da conta anterior fica ligado até o servidor responder', async () => {
    api.get.mockResolvedValueOnce(serverState());
    let resolveB: (v: unknown) => void = () => undefined;
    api.get.mockImplementationOnce(() => new Promise((r) => { resolveB = r; }));
    const { result, rerender } = renderHook(({ id }) => useTeacherOps(true, id, 'Prof'), { initialProps: { id: 'acc-a' } });
    await waitFor(() => expect(result.current[2].enabled).toBe(true));
    rerender({ id: 'acc-b' });
    expect(result.current[2].enabled).toBe(false);
    expect(result.current[0].students).toEqual([]);
    await act(async () => { resolveB({ enabled: false }); });
    expect(result.current[2].enabled).toBe(false);
  });

  it('sem a flag de build, não chama o servidor', async () => {
    const { result } = renderHook(() => useTeacherOps(false, 'acc-a', 'Prof'));
    await waitFor(() => expect(result.current[2].loading).toBe(false));
    expect(api.get).not.toHaveBeenCalled();
    expect(result.current[2].enabled).toBe(false);
  });
});
