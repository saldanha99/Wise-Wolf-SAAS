import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeacherTurboCard from './TeacherTurboCard';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));

const tiers = [{ min_students: 1, rate: 8 }, { min_students: 7, rate: 10.5 }];
const projection = (turbo: unknown) => ({
  amount_logged: 16, amount_potential_turbo: 16, tiers, students_to_next: null, turbo,
});

const mockRpc = (turbo: unknown) => rpc.mockImplementation((name: string) => {
  if (name === 'teacher_pay_projection') return Promise.resolve({ data: projection(turbo), error: null });
  if (name === 'teacher_turbo_earnings') {
    return Promise.resolve({ data: { extra: 0, aulas_turbo: 0, base_rate: 8, students: [] }, error: null });
  }
  return Promise.resolve({ data: null, error: null });
});

beforeEach(() => rpc.mockReset());

describe('<TeacherTurboCard />', () => {
  it('sem permissão do servidor mostra aviso neutro, nunca "bloqueado" nem "0 dias"', async () => {
    mockRpc({ active: false, status: 'UNKNOWN', blocked_by: 'sem_permissao' });
    render(<TeacherTurboCard teacherId="t1" />);
    expect(await screen.findByText(/Não conseguimos carregar o seu Turbo agora/)).toBeInTheDocument();
    expect(screen.queryByText(/Turbo bloqueado/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/há 0 dias|\b0 dias sem falta/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Faltam \d+ dias?/i)).not.toBeInTheDocument();
  });

  it('ofensiva em andamento mostra os dias reais (caso Mateus: 19 dias, faltam 11)', async () => {
    mockRpc({
      active: false, status: 'BUILDING', blocked_by: 'ofensiva', scope: 'rolling_30_days',
      days_clean: 19, days_to_activate: 11, students_active: 14, students_required: 7, students_missing: 0,
    });
    render(<TeacherTurboCard teacherId="t1" />);
    expect(await screen.findByText(/Turbo bloqueado/i)).toBeInTheDocument();
    expect(screen.getByText(/Faltam 11 dias sem falta para ativar o Turbo/)).toBeInTheDocument();
    expect(screen.queryByText(/Não conseguimos carregar/)).not.toBeInTheDocument();
  });

  it('Turbo ativo continua aparecendo como ativo', async () => {
    mockRpc({
      active: true, status: 'ACTIVE', blocked_by: null, days_clean: 45, active_days: 15,
      students_active: 14, students_required: 7, students_missing: 0,
    });
    render(<TeacherTurboCard teacherId="t1" />);
    expect(await screen.findByText(/Turbo Ativo/)).toBeInTheDocument();
    expect(screen.getByText(/45 dias sem falta/)).toBeInTheDocument();
  });
});
