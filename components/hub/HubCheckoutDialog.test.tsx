import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubPlan } from './types';

const invoke = vi.hoisted(() => vi.fn());
const getSession = vi.hoisted(() => vi.fn());
const sessionStatus = vi.hoisted(() => ({ value: 'PENDING' }));

vi.mock('../../lib/supabase', () => ({
  SUPABASE_URL: 'https://api.wisewolflanguage.com.br',
  SUPABASE_ANON_KEY: 'anon-fixture',
  supabase: {
    functions: { invoke },
    auth: { getSession },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: sessionStatus.value } }) }) }),
    }),
  },
}));

import HubCheckoutDialog from './HubCheckoutDialog';

const plan: HubPlan = {
  id: '00000000-0000-4000-8000-000000000101',
  code: 'EDUCATOR_PRO',
  name: 'Professor Pro',
  description: 'Biblioteca e planejamento nativos.',
  audience: 'EDUCATOR',
  product_family: 'HUB_CORE',
  price_monthly: 119,
  price_yearly: 1190,
  trial_days: 0,
  features: ['Biblioteca completa', 'Educador IA'],
  metadata: { popular: true },
};

const renderCheckout = () => render(
  <HubCheckoutDialog
    plan={plan}
    accountId="00000000-0000-4000-8000-000000000201"
    accountName="Estúdio Marina"
    email="marina@example.invalid"
    initialBillingCycle="YEARLY"
    onClose={vi.fn()}
  />,
);

describe('Checkout do Hub até a fronteira segura do Asaas', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({
      data: {
        planName: 'Professor Pro',
        amount: 1190,
        pix: { copyPaste: 'PIX_FIXTURE_SEM_VALOR' },
      },
      error: null,
    });
  });

  it('revisa os dados e cria somente a cobrança selecionada', async () => {
    renderCheckout();

    expect(screen.getByRole('button', { name: /^anual/i })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText(/nome completo/i), {
      target: { value: 'Marina Professora' },
    });
    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), {
      target: { value: '11.222.333/0001-81' },
    });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), {
      target: { value: '(11) 99999-0000' },
    });
    expect(screen.getByRole('link', { name: /Termos de Uso/i })).toHaveAttribute('href', '/hub/termos');
    expect(screen.getByRole('link', { name: /Política de Privacidade/i })).toHaveAttribute('href', '/hub/privacidade');
    fireEvent.click(screen.getByRole('checkbox', { name: /Termos de Uso/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Política de Privacidade/i }));
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));

    expect(await screen.findByRole('heading', { name: /revise antes de gerar/i })).toBeTruthy();
    expect(screen.getByText(/Final 0181/i)).toBeTruthy();
    // O recebedor (MEI) aparece ANTES de gerar a cobrança e de novo junto do QR.
    expect(screen.getByText(/Pagamento processado por 55\.806\.029 Debora Alves Fernandes \(CNPJ 55\.806\.029\/0001-57\), empresa responsável pela Wise Wolf\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^gerar pix$/i }));

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('create-hub-checkout', {
      body: expect.objectContaining({
        accountId: '00000000-0000-4000-8000-000000000201',
        planCode: 'EDUCATOR_PRO',
        productFamily: 'HUB_CORE',
        billingCycle: 'YEARLY',
        billingType: 'PIX',
        name: 'Marina Professora',
        email: 'marina@example.invalid',
        cpfCnpj: '11.222.333/0001-81',
        phone: '(11) 99999-0000',
        acceptedTerms: true,
        acceptedPrivacy: true,
        termsVersion: '2026-11-23',
        privacyVersion: '2026-08-24',
        requestKey: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        ),
      }),
    });
    expect(invoke.mock.calls[0]?.[1]?.body).not.toHaveProperty('testMode');
    expect(await screen.findByRole('heading', { name: /agora falta confirmar o pagamento/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /copiar pix/i })).toBeTruthy();
    expect(screen.getByTestId('hub-payment-processor')).toHaveTextContent('CNPJ 55.806.029/0001-57');
  });

  it('não libera produto quando a função recusa a cobrança', async () => {
    invoke.mockResolvedValue({
      data: { error: 'HUB_ACCOUNT_INACTIVE', code: 'HUB_ACCOUNT_INACTIVE' },
      error: null,
    });
    renderCheckout();

    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), {
      target: { value: '11222333000181' },
    });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), {
      target: { value: '11999990000' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Termos de Uso/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Política de Privacidade/i }));
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^gerar pix$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/conta está suspensa ou encerrada/i);
    expect(screen.queryByRole('heading', { name: /agora falta confirmar o pagamento/i })).toBeNull();
  });

  it('bloqueia a revisão enquanto os dois aceites explícitos estiverem desmarcados', () => {
    renderCheckout();

    expect(screen.getByRole('checkbox', { name: /Termos de Uso/i })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Política de Privacidade/i })).not.toBeChecked();
    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), {
      target: { value: '11222333000181' },
    });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), {
      target: { value: '11999990000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Termos de Uso e a Política de Privacidade/i);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('cartão: cria a cobrança sem cartão e abre o formulário isolado do site', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'jwt-fixture' } } });
    invoke.mockResolvedValue({ data: { checkoutId: '00000000-0000-4000-8000-000000000301', amount: 1190 }, error: null });
    renderCheckout();
    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), { target: { value: '11222333000181' } });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), { target: { value: '11999990000' } });
    fireEvent.click(screen.getByRole('button', { name: /cartão de crédito/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Termos de Uso/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Política de Privacidade/i }));
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));
    expect(screen.getByText('Cartão de crédito')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /continuar para o cartão/i }));

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    const body = invoke.mock.calls[0]?.[1]?.body;
    expect(body).toMatchObject({ billingType: 'CREDIT_CARD' });
    expect(body).not.toHaveProperty('card');
    const frame = await screen.findByTitle('Dados do cartão de crédito');
    expect(frame).toHaveAttribute('src', 'https://wisewolflanguage.com.br/pagamento/cartao.html');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
    expect(screen.getByTestId('hub-payment-processor')).toHaveTextContent('CNPJ 55.806.029/0001-57');
  });

  it('anual no cartão: mostra parcela e total com juros antes de pagar e manda installmentCount', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'jwt-fixture' } } });
    invoke.mockResolvedValue({ data: { checkoutId: '00000000-0000-4000-8000-000000000302', amount: 929.04 }, error: null });
    render(
      <HubCheckoutDialog
        plan={{ ...plan, code: 'PROFESSOR_PRO', price_monthly: 79, price_yearly: 929.04 }}
        accountId="00000000-0000-4000-8000-000000000201"
        accountName="Estúdio Marina"
        email="marina@example.invalid"
        initialBillingCycle="YEARLY"
        installmentConfig={{ enabled: true, max: 12, monthlyRatePct: 2.99 }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('hub-installments')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /cartão de crédito/i }));
    const select = screen.getByLabelText(/em quantas vezes/i);
    expect(select.querySelectorAll('option')).toHaveLength(12);
    fireEvent.change(select, { target: { value: '12' } });
    expect(screen.getByTestId('hub-installments')).toHaveTextContent('Total parcelado: R$ 1.119,36 (à vista: R$ 929,04)');
    expect(screen.getByTestId('hub-installments')).toHaveTextContent('R$ 190,32');
    expect(screen.getByTestId('hub-installments')).toHaveTextContent('2,99% ao mês; 42,41% ao ano');
    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), { target: { value: '11222333000181' } });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), { target: { value: '11999990000' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Termos de Uso/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Política de Privacidade/i }));
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));
    expect(screen.getByTestId('hub-installment-review')).toHaveTextContent('12× de R$ 93,28 no cartão = R$ 1.119,36');
    fireEvent.click(await screen.findByRole('button', { name: /continuar para o cartão/i }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0]?.[1]?.body).toMatchObject({ billingCycle: 'YEARLY', billingType: 'CREDIT_CARD', installmentCount: 12 });
  });

  it('sem parcelamento ligado o anual no cartão é à vista e não manda installmentCount', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'jwt-fixture' } } });
    invoke.mockResolvedValue({ data: { checkoutId: '00000000-0000-4000-8000-000000000303', amount: 1190 }, error: null });
    renderCheckout();
    fireEvent.click(screen.getByRole('button', { name: /cartão de crédito/i }));
    expect(screen.queryByTestId('hub-installments')).toBeNull();
    fireEvent.change(screen.getByLabelText(/cpf ou cnpj/i), { target: { value: '11222333000181' } });
    fireEvent.change(screen.getByLabelText(/telefone com ddd/i), { target: { value: '11999990000' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Termos de Uso/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Política de Privacidade/i }));
    fireEvent.click(screen.getByRole('button', { name: /revisar assinatura/i }));
    fireEvent.click(await screen.findByRole('button', { name: /continuar para o cartão/i }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0]?.[1]?.body).not.toHaveProperty('installmentCount');
  });

  it('nenhum texto do checkout fala em Asaas', () => {
    renderCheckout();
    expect(document.body.textContent).not.toMatch(/asaas/i);
  });
});
