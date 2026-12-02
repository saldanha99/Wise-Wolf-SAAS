import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentTermSign from './StudentTermSign';
import { termLinkReasonMessage } from '../lib/studentTermLink';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }));

const TOKEN = 'a'.repeat(64);
const view = {
  ok: true, signer: 'TEACHER', signer_name: 'Maria Fixture', school_name: 'Escola Fixture Ltda',
  student_name: 'Ivone Fixture', teacher_name: 'Maria Fixture', agenda: 'Terça 19:00 (1h) · Quinta 19:00 (1h)',
  starts_on: '2026-11-03', ends_on: null, unit_rate: 8, needs_identity: false, other_signed: true,
  body: 'TERMO INDIVIDUAL\nModelo jurídico: 2', content_hash: 'h'.repeat(64), term_id: 't1', version: 1, expires_at: '2026-11-08T00:00:00Z',
};

beforeEach(() => {
  rpc.mockReset();
  window.history.pushState({}, '', `/aceitar-termo?t=${TOKEN}`);
});

describe('aceite do termo pelo link do WhatsApp', () => {
  it('mostra o aluno, a agenda e só o valor do professor', async () => {
    rpc.mockResolvedValueOnce({ data: view, error: null });
    render(<StudentTermSign />);
    expect(await screen.findByText('Ivone Fixture')).toBeTruthy();
    const summary = screen.getByTestId('term-summary').textContent || '';
    expect(summary).toContain('Terça 19:00 (1h)');
    expect(summary).toMatch(/R\$\s?8,00 a cada 30 minutos/);
    expect(summary).not.toMatch(/mensalidade/i);
    expect(summary).toContain('10 vezes');
  });

  it('assina com o nome do cadastro: só a caixa libera o botão, sem digitar nada', async () => {
    rpc.mockResolvedValueOnce({ data: view, error: null }).mockResolvedValueOnce({ data: { ok: true, phase: 'FAMILY_PENDING' }, error: null });
    render(<StudentTermSign />);
    const button = await screen.findByRole('button', { name: /Aceitar aluno/i });
    expect(screen.getByTestId('term-signer-name').textContent).toBe('Maria Fixture');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText('Assinado ✅')).toBeTruthy());
    expect(rpc).toHaveBeenLastCalledWith('student_term_link_act', {
      p_token: TOKEN, p_action: 'sign',
      p_payload: { typed_name: 'Maria Fixture', content_hash: view.content_hash, accepted: true, has_authority: true },
    });
  });

  it('caso Márcia (02/12): nome do cadastro aparece preenchido e o botão ativa só com a caixa', async () => {
    for (const name of ['Marcia Santos Araujo', 'Márcia Santos Araújo']) {
      rpc.mockReset();
      rpc.mockResolvedValueOnce({ data: { ...view, signer_name: name, teacher_name: name }, error: null })
        .mockResolvedValueOnce({ data: { ok: true, phase: 'FAMILY_PENDING' }, error: null });
      const { unmount } = render(<StudentTermSign />);
      const button = await screen.findByRole('button', { name: /Aceitar aluno/i });
      expect(screen.getByTestId('term-signer-name').textContent).toBe(name);
      fireEvent.click(screen.getByRole('checkbox'));
      expect((button as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(button);
      await waitFor(() => expect(rpc).toHaveBeenLastCalledWith('student_term_link_act', expect.objectContaining({
        p_action: 'sign', p_payload: expect.objectContaining({ typed_name: name, accepted: true }),
      })));
      unmount();
    }
  });

  it('sem nome no cadastro o botão fica desligado mesmo com a caixa', async () => {
    rpc.mockResolvedValueOnce({ data: { ...view, signer_name: '' }, error: null });
    render(<StudentTermSign />);
    const button = await screen.findByRole('button', { name: /Aceitar aluno/i });
    fireEvent.click(screen.getByRole('checkbox'));
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('pede os dados de prestador antes de assinar quando faltam', async () => {
    rpc.mockResolvedValueOnce({ data: { ...view, needs_identity: true }, error: null });
    render(<StudentTermSign />);
    expect(await screen.findByText(/seus dados de prestador/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Aceitar aluno/i })).toBeNull();
  });

  it('contrato geral pendente: mostra o passo do contrato e não deixa assinar', async () => {
    rpc.mockResolvedValueOnce({ data: { ...view, general_contract_pending: true, portal_url: 'https://portal.fixture' }, error: null })
      .mockResolvedValueOnce({ data: view, error: null });
    render(<StudentTermSign />);
    expect(await screen.findByTestId('general-contract-pending')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Aceitar aluno/i })).toBeNull();
    expect(screen.getByRole('link', { name: /Abrir o portal/i }).getAttribute('href')).toBe('https://portal.fixture');
    fireEvent.click(screen.getByRole('button', { name: /Já assinei o contrato/i }));
    expect(await screen.findByRole('button', { name: /Aceitar aluno/i })).toBeTruthy();
  });

  it('link usado, trocado ou inventado explica o motivo sem mostrar o termo', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, reason: 'replaced' }, error: null });
    render(<StudentTermSign />);
    expect(await screen.findByText(termLinkReasonMessage('replaced'))).toBeTruthy();
    expect(screen.queryByText('Ivone Fixture')).toBeNull();
    window.history.pushState({}, '', '/aceitar-termo?t=curto');
    rpc.mockReset();
  });

  it('família só confere a agenda e confirma, sem valor nem termo', async () => {
    const family = { ok: true, signer: 'FAMILY', signer_name: 'Ivone Fixture', school_name: 'Escola Fixture Ltda',
      student_name: 'Ivone Fixture', teacher_name: 'Daniel Fixture', agenda: 'Segunda 16:30 (30 min)', starts_on: '2026-11-26',
      ends_on: null, term_id: 't1', expires_at: '2026-12-02T00:00:00Z' };
    rpc.mockResolvedValueOnce({ data: family, error: null }).mockResolvedValueOnce({ data: { ok: true }, error: null });
    render(<StudentTermSign />);
    const summary = await screen.findByTestId('family-summary');
    expect(summary.textContent).toContain('Daniel Fixture');
    expect(summary.textContent).toContain('Segunda 16:30');
    expect(summary.textContent).not.toMatch(/R\$|Ler o termo/);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar minha agenda/i }));
    await waitFor(() => expect(screen.getByText('Agenda confirmada ✅')).toBeTruthy());
    expect(rpc).toHaveBeenLastCalledWith('student_term_link_act', { p_token: TOKEN, p_action: 'confirm', p_payload: {} });
  });
});
