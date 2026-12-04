import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeskService } from '../../services/deskService';
import type { DeskReport as DeskReportData, DeskTeam, LeadActivity } from '../../lib/desk';

// A agenda lista leads direto da tabela; aqui a tabela é simulada.
vi.mock('../../lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: () => Promise.resolve({ data: [{ id: 'lead-1', name: 'Maria Lead', phone: '5511911110001' }], error: null }),
  };
  return { supabase: { from: () => query } };
});

import DeskTeamPanel from './DeskTeamPanel';
import DeskAgenda from './DeskAgenda';
import DeskReport from './DeskReport';

const managerTeam: DeskTeam = {
  me: { userId: 'admin-1', kind: 'MANAGER' },
  settings: {
    distributionMode: 'auto',
    queues: [
      { key: 'VENDAS', label: 'Vendas', sla_min: 5 },
      { key: 'SUPORTE', label: 'Suporte', sla_min: 15 },
      { key: 'FINANCEIRO', label: 'Financeiro', sla_min: 30 },
    ],
    businessHours: { start: '08:00', end: '20:00', days: [1, 2, 3, 4, 5, 6] },
    autoResolveHours: 48,
  },
  members: [
    { userId: 'seller-1', name: 'Vera Vendedora', role: 'COMMERCIAL', queues: ['VENDAS'], available: true, active: true, capacity: 8, openCount: 2, lastAssignedAt: null },
  ],
  candidates: [
    { userId: 'seller-1', name: 'Vera Vendedora', role: 'COMMERCIAL' },
    { userId: 'coord-1', name: 'Carla Coordenação', role: 'COORDINATOR' },
  ],
};

const report: DeskReportData = {
  from: '2026-11-04T00:00:00Z',
  to: '2026-12-04T00:00:00Z',
  scope: 'team',
  people: [{
    userId: 'seller-1', name: 'Vera Vendedora', assigned: 12, replied: 10, avgWaitSeconds: 240,
    withinSlaPct: 90, slaBreaches: 1, resolved: 8, openNow: 2, leadsOwned: 12, trials: 4, won: 3,
    reviewScore: 8.5, reviews: 6,
  }],
  queues: [{ queue: 'VENDAS', queued: 14, replied: 10, avgWaitSeconds: 240, withinSlaPct: 90, waitingNow: 3 }],
  totals: { queued: 14, replied: 10, resolved: 8, returnedToAi: 2, slaBreaches: 1, avgWaitSeconds: 240, withinSlaPct: 90 },
};

const activity: LeadActivity = {
  id: 'act-1', tenant_id: 'tenant-1', lead_id: 'lead-1', kind: 'LIGACAO', title: 'Ligar para fechar o plano',
  details: '', owner_id: 'seller-1', due_at: new Date(Date.now() - 86_400_000 * 2).toISOString(),
  duration_min: null, link: null, done_at: null, created_at: '2026-12-01T00:00:00Z',
};

function deskHarness(team: DeskTeam = managerTeam): DeskService {
  return {
    team: vi.fn().mockResolvedValue(team),
    quickReplies: vi.fn().mockResolvedValue({ mine: [], team: [{ shortcut: 'preco', title: 'Preço', text: 'Oi {nome}' }] }),
    saveMember: vi.fn().mockResolvedValue(team),
    saveSettings: vi.fn().mockResolvedValue(team),
    saveMyQuickReplies: vi.fn().mockResolvedValue({ mine: [], team: [] }),
    createSeller: vi.fn().mockResolvedValue({ userId: 'new', deskMember: true, message: 'ok' }),
    listActivities: vi.fn().mockResolvedValue([activity]),
    saveActivity: vi.fn().mockResolvedValue(activity),
    setActivityDone: vi.fn().mockResolvedValue({}),
    deleteActivity: vi.fn().mockResolvedValue({}),
    report: vi.fn().mockResolvedValue(report),
    review: vi.fn().mockResolvedValue({ reviewed: 3, skipped: 1 }),
  } as unknown as DeskService;
}

afterEach(() => vi.restoreAllMocks());

describe('telas da central de vendedores', () => {
  it('equipe: direção vê setores, cria vendedor e salva as regras', async () => {
    const desk = deskHarness();
    render(<DeskTeamPanel tenantId="tenant-1" desk={desk} />);
    expect(await screen.findByText('Equipe de atendimento')).toBeInTheDocument();
    expect(screen.getByText('Vera Vendedora')).toBeInTheDocument();
    // Já é membro: só a coordenação aparece para adicionar.
    expect(screen.getByRole('option', { name: /Carla Coordenação/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Vera Vendedora \(Vendedor\)/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Suporte', pressed: false }));
    await waitFor(() => expect(desk.saveMember).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      userId: 'seller-1', queues: ['VENDAS', 'SUPORTE'],
    })));

    fireEvent.change(screen.getByLabelText('Nome do vendedor'), { target: { value: 'Novo Vendedor' } });
    fireEvent.change(screen.getByLabelText('E-mail do vendedor'), { target: { value: 'novo@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: /Criar acesso/ }));
    await waitFor(() => expect(desk.createSeller).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', name: 'Novo Vendedor', email: 'novo@example.invalid', queues: ['VENDAS'],
    })));

    fireEvent.click(screen.getByRole('button', { name: /Salvar regras/ }));
    await waitFor(() => expect(desk.saveSettings).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      distributionMode: 'auto',
      teamQuickReplies: [{ shortcut: 'preco', title: 'Preço', text: 'Oi {nome}' }],
    })));
  });

  it('equipe: vendedor só edita as próprias respostas rápidas', async () => {
    const desk = deskHarness({ ...managerTeam, me: { userId: 'seller-1', kind: 'SELLER' }, candidates: [] });
    render(<DeskTeamPanel tenantId="tenant-1" desk={desk} />);
    expect(await screen.findByText('Minhas respostas rápidas')).toBeInTheDocument();
    expect(screen.queryByText('Equipe de atendimento')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Criar acesso/ })).not.toBeInTheDocument();
  });

  it('agenda: atrasada aparece no topo com o nome do lead e marca como feita', async () => {
    const desk = deskHarness({ ...managerTeam, me: { userId: 'seller-1', kind: 'SELLER' } });
    render(<DeskAgenda tenantId="tenant-1" desk={desk} />);
    expect(await screen.findByText('Ligar para fechar o plano')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Atrasadas/ })).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /Maria Lead/.test(el.textContent || '') && /seg|ter|qua|qui|sex|sáb|dom/i.test(el.textContent || ''))).toBeInTheDocument();
    // Vendedor carrega só a agenda dele.
    expect(desk.listActivities).toHaveBeenCalledWith('tenant-1', { ownerId: 'seller-1' });
    // Atividade de lead não tem botão de apagar.
    expect(screen.queryByRole('button', { name: 'Apagar atividade' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como feita' }));
    await waitFor(() => expect(desk.setActivityDone).toHaveBeenCalledWith('tenant-1', 'act-1', true));
  });

  it('produção: mostra a linha do vendedor, o setor e dispara a avaliação da IA', async () => {
    const desk = deskHarness();
    render(<DeskReport tenantId="tenant-1" desk={desk} />);
    expect(await screen.findByText('Vera Vendedora')).toBeInTheDocument();
    expect(screen.getAllByText('4 min').length).toBeGreaterThanOrEqual(2); // total e linha da pessoa
    expect(screen.getByText('3 esperando na fila agora')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Avaliar conversas agora/ }));
    expect(await screen.findByText('3 conversa(s) avaliada(s) pela IA.')).toBeInTheDocument();
  });
});
