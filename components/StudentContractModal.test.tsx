import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentContractModal from './StudentContractModal';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));

const context = {
  ok: true,
  student: { id: 'student-1', full_name: 'Aluno Sintetico', contract_accepted: false, monthly_fee: 208.05, due_day: 10, weekly_lessons: 3, paid_through: null },
  signer: { signed_as_guardian: false, name: 'Aluno Sintetico', phone_last4: '0001' },
  needs_address: { postal_code: true, address_number: true },
  blockers: [],
  start: { min: '2026-11-07', max: '2027-01-06', prepaid: false },
  terms_version: 2,
  offer: null,
};
const pendingOffer = {
  id: 'offer-1', status: 'PENDING_SIGNATURE', term_months: 6, monthly_fee: 208.05, classes_per_week: 3, due_day: 10,
  contract_start: '2026-11-07', contract_end: '2027-05-07', expires_at: '2026-11-21T12:00:00Z', created_at: '2026-11-07T12:00:00Z',
  opened_at: null, signed_at: null, expired: false, notice_status: 'pending',
};

const answer = (byName: Record<string, unknown>) => rpc.mockImplementation(async (name: string) => ({ data: byName[name], error: null }));

beforeEach(() => rpc.mockReset());

describe('StudentContractModal', () => {
  it('mostra o que vem da ficha e só libera depois do prazo e da conferência', async () => {
    answer({ get_student_contract_context: context });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByText(/vencimento dia 10/)).toBeInTheDocument();
    const button = screen.getByRole('button', { name: /Gerar contrato/i });
    const check = screen.getByRole('checkbox', { name: /Conferi/ });
    expect(button).toBeDisabled();
    expect(check).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /6 meses/ }));
    expect(screen.getByText(/07\/11\/2026 a 07\/05\/2027/)).toBeInTheDocument();
    expect(screen.getByText(/Falta CEP e número do endereço/)).toBeInTheDocument();
    fireEvent.click(check);
    expect(button).toBeEnabled();
  });

  it('gera, envia pelo WhatsApp e mostra o link uma vez', async () => {
    const onChanged = vi.fn();
    answer({
      get_student_contract_context: context,
      create_student_contract_offer: { ok: true, link: 'https://system.example.invalid/assinar-contrato?token=abc', queued: true, phone_last4: '0001', offer: pendingOffer },
    });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Mensal/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Conferi/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerar contrato/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/fila do WhatsApp da escola, para o número com final 0001/);
    expect(screen.getByLabelText('Link do contrato')).toHaveValue('https://system.example.invalid/assinar-contrato?token=abc');
    expect(rpc).toHaveBeenCalledWith('create_student_contract_offer', expect.objectContaining({
      p_student: 'student-1', p_term_months: 1, p_contract_start: '2026-11-07', p_send_link: true,
    }));
    expect(onChanged).toHaveBeenCalled();
  });

  it('com o envio desmarcado, avisa que nenhuma mensagem saiu', async () => {
    answer({
      get_student_contract_context: context,
      create_student_contract_offer: { ok: true, link: 'https://system.example.invalid/x', queued: false, phone_last4: '0001', offer: pendingOffer },
    });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('radio', { name: /12 meses/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Enviar o link/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Conferi/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerar contrato/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Nenhuma mensagem saiu/);
    expect(rpc).toHaveBeenCalledWith('create_student_contract_offer', expect.objectContaining({ p_send_link: false }));
  });

  it('lista o que falta na ficha e não oferece o formulário', async () => {
    answer({ get_student_contract_context: { ...context, blockers: ['sem_mensalidade', 'responsavel_sem_cpf'] } });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Falta a mensalidade/);
    expect(screen.getByRole('alert')).toHaveTextContent(/falta o CPF dele/);
    expect(screen.queryByRole('button', { name: /Gerar contrato/i })).toBeNull();
  });

  it('quem pagou adiantado vê por que o contrato começa depois', async () => {
    answer({ get_student_contract_context: { ...context, student: { ...context.student, paid_through: '2027-02-17' }, start: { min: '2027-02-17', max: '2027-04-18', prepaid: true } } });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByText(/pagou adiantado até 17\/02\/2027/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Início do contrato/)).toHaveValue('2027-02-17');
  });

  it('com link pendente, gerar outro é uma escolha explícita', async () => {
    answer({ get_student_contract_context: { ...context, offer: pendingOffer } });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByText('Aguardando o aluno')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Gerar contrato/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Gerar outro link' }));
    expect(screen.getByRole('button', { name: /^Gerar contrato/i })).toBeInTheDocument();
  });

  it('quem já assinou não vê formulário', async () => {
    answer({ get_student_contract_context: { ...context, student: { ...context.student, contract_accepted: true }, blockers: ['contrato_ja_assinado'] } });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByRole('status')).toHaveTextContent(/já tem contrato assinado/);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /Gerar contrato/i })).toBeNull();
  });

  it('mostra a recusa de permissão ao abrir', async () => {
    answer({ get_student_contract_context: { ok: false, error: 'sem_permissao' } });
    render(<StudentContractModal studentId="student-1" onClose={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Só a direção/);
  });
});
