import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPABASE_URL } from '../lib/supabase-config';
import StudentContractSign from './StudentContractSign';

const { rpc, studentContract } = vi.hoisted(() => ({ rpc: vi.fn(), studentContract: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('../services/tenantLegalAssetsService', () => ({ tenantLegalAssetsService: { studentContract } }));

const token = 'a'.repeat(64);
const school = {
  name: 'Escola Sintetica', legalName: 'Escola Sintetica LTDA', cnpj: '11222333000181', address: 'Rua da Escola, 1',
  email: 'contato@example.invalid', phone: '1133334444', city: 'Sao Paulo', state: 'SP', directorName: 'Direcao Sintetica',
  legalRepresentativeSignatureUrl: `${SUPABASE_URL}/storage/v1/object/sign/tenant-legal-assets/t/legal-representative-signature/00000000-0000-4000-8000-000000000001.png?token=t`,
};
const view = {
  status: 'PENDING_SIGNATURE', contratante_name: 'Aluno Sintetico', dependent_name: null, signed_as_guardian: false,
  cpf_masked: '***.***.***-44', email_masked: 'a***@example.invalid', phone_masked: '(**) *****-0001',
  needs_postal_code: false, needs_address_number: false, plan_name: 'Plano Semestral', term_months: 6,
  monthly_fee: 208.05, total_value: 1248.3, classes_per_week: 3, due_day: 10,
  contract_start: '2026-11-10', contract_end: '2027-05-10', terms_version: 2, expires_at: '2026-11-21T12:00:00Z',
  schoolName: 'Escola Sintetica', schoolInfo: school,
};

const signButton = () => screen.getByRole('button', { name: /Assinar contrato/i });
const fillSignature = () => fireEvent.change(screen.getByLabelText(/Assine digitando/i), { target: { value: 'Aluno Sintetico' } });

beforeEach(() => {
  rpc.mockReset();
  studentContract.mockReset();
  window.history.replaceState({}, '', `/assinar-contrato?token=${token}`);
});

describe('StudentContractSign', () => {
  it('mostra o contrato inteiro com os dados mascarados e nada completo', async () => {
    studentContract.mockResolvedValue(view);
    const { container } = render(<StudentContractSign />);
    expect(await screen.findByRole('heading', { name: 'O contrato' })).toBeInTheDocument();
    expect(studentContract).toHaveBeenCalledWith(token);
    expect(container.textContent).toContain('***.***.***-44');
    expect(container.textContent).toContain('Cláusula 8 — Do Registro das Aulas');
    expect(container.textContent).toMatch(/Cláusula 3 — Do Valor/);
    expect(container.textContent).toMatch(/6 \(seis\) parcelas mensais no valor unitário de R\$ 208,05/);
  });

  it('só libera a assinatura com o aceite e o nome, e grava a versão que mostrou', async () => {
    studentContract.mockResolvedValue(view);
    rpc.mockResolvedValue({ data: { ok: true, signed_at: '2026-11-07T15:00:00Z' }, error: null });
    render(<StudentContractSign />);
    await screen.findByRole('heading', { name: 'O contrato' });
    expect(signButton()).toBeDisabled();
    fillSignature();
    expect(signButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(signButton()).toBeEnabled();
    fireEvent.click(signButton());
    expect(await screen.findByRole('heading', { name: 'Contrato assinado' })).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('sign_student_contract', {
      p_token: token, p_typed_signature: 'Aluno Sintetico', p_postal_code: null, p_address_number: null, p_terms_version: 2,
    });
  });

  it('pede CEP e número quando faltam no cadastro, e não assina sem eles', async () => {
    studentContract.mockResolvedValue({ ...view, needs_postal_code: true, needs_address_number: true });
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    render(<StudentContractSign />);
    await screen.findByRole('heading', { name: 'O contrato' });
    fillSignature();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(signButton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '01000-000' } });
    expect(signButton()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: 'S/N' } });
    expect(signButton()).toBeEnabled();
    fireEvent.click(signButton());
    await screen.findByRole('heading', { name: 'Contrato assinado' });
    expect(rpc).toHaveBeenCalledWith('sign_student_contract', expect.objectContaining({ p_postal_code: '01000-000', p_address_number: 'S/N' }));
  });

  it('o responsável vê que assina pelo aluno', async () => {
    studentContract.mockResolvedValue({ ...view, contratante_name: 'Responsavel Sintetico', dependent_name: 'Aluno Sintetico', signed_as_guardian: true });
    const { container } = render(<StudentContractSign />);
    await screen.findByRole('heading', { name: 'O contrato' });
    expect(container.textContent).toMatch(/quem assina é você, como responsável/);
    expect(container.textContent).toContain('ALUNO SINTETICO');
  });

  it('mostra a recusa do servidor sem sair da página', async () => {
    studentContract.mockResolvedValue(view);
    rpc.mockResolvedValue({ data: { ok: false, error: 'condicoes_mudaram' }, error: null });
    render(<StudentContractSign />);
    await screen.findByRole('heading', { name: 'O contrato' });
    fillSignature();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(signButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/condições mudaram/);
    expect(screen.queryByRole('heading', { name: 'Contrato assinado' })).toBeNull();
  });

  it('não deixa assinar quando falta a identidade da escola', async () => {
    studentContract.mockResolvedValue({ ...view, schoolInfo: { name: 'Escola Sintetica' } });
    render(<StudentContractSign />);
    await screen.findByRole('heading', { name: 'O contrato' });
    expect(screen.queryByRole('button', { name: /Assinar contrato/i })).toBeNull();
    expect(screen.getByText(/faltam dados da escola/)).toBeInTheDocument();
  });

  it('link já assinado mostra só a confirmação', async () => {
    studentContract.mockResolvedValue({ status: 'SIGNED', signed_at: '2026-11-07T15:00:00Z', schoolName: 'Escola Sintetica' });
    render(<StudentContractSign />);
    expect(await screen.findByRole('heading', { name: 'Contrato assinado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir o portal' })).toHaveAttribute('href', '/');
  });

  it('explica link vencido ou substituído', async () => {
    studentContract.mockRejectedValue(new Error('link_substituido'));
    render(<StudentContractSign />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/substituído/);
  });

  it('token malformado não chama o servidor', async () => {
    window.history.replaceState({}, '', '/assinar-contrato?token=abc');
    render(<StudentContractSign />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/não é válido/);
    await waitFor(() => expect(studentContract).not.toHaveBeenCalled());
  });

  it('resposta estranha falha fechado', async () => {
    studentContract.mockResolvedValue({ ...view, term_months: 3 });
    render(<StudentContractSign />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Não foi possível abrir/);
  });
});
