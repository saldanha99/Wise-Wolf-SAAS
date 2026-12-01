import { describe, expect, it } from 'vitest';
import {
  HIDDEN_ADDRESS_NOTE, isStudentContractContext, parseSignedStudentContract, parseStudentContractSigningView,
  signedContractDocumentProps, signingViewDocumentProps, studentContractEnd, studentContractOfferSituation,
  studentContractSignError,
} from './studentContract';

const view = {
  status: 'PENDING_SIGNATURE', contratante_name: 'Aluno Sintetico', dependent_name: null, signed_as_guardian: false,
  cpf_masked: '***.***.***-44', email_masked: 'a***@example.invalid', phone_masked: '(**) *****-0001',
  needs_postal_code: true, needs_address_number: false, plan_name: 'Plano Semestral', term_months: 6,
  monthly_fee: 208.05, total_value: 1248.3, classes_per_week: 3, due_day: 10,
  contract_start: '2026-11-10', contract_end: '2027-05-10', terms_version: 2, expires_at: '2026-11-21T12:00:00Z',
};

describe('página do contrato por link', () => {
  it('leva ao documento só os dados mascarados, e o endereço fica de fora', () => {
    const props = signingViewDocumentProps(parseStudentContractSigningView(view));
    expect(props.studentCPF).toBe('***.***.***-44');
    expect(props.studentAddress).toBe(HIDDEN_ADDRESS_NOTE);
    expect(props.planValue).toBe('208,05');
    expect(props.totalValue).toBe('1.248,30');
    expect(props.startDate).toBe('10/11/2026');
    expect(props.termsVersion).toBe(2);
  });

  it('recusa resposta estranha, inclusive CPF que veio aberto', () => {
    for (const broken of [
      { ...view, term_months: 3 }, { ...view, monthly_fee: 0 }, { ...view, contract_start: 'amanhã' },
      { ...view, contratante_name: ' ' }, { ...view, terms_version: 0 }, { ...view, cpf_masked: '123.456.789-00' },
      null,
    ]) {
      expect(() => parseStudentContractSigningView(broken)).toThrow('invalid_contract');
    }
  });

  it('explica cada recusa da assinatura e cai numa mensagem genérica no resto', () => {
    expect(studentContractSignError('condicoes_mudaram')).toMatch(/novo/);
    expect(studentContractSignError('assinatura_invalida')).toMatch(/nome completo/);
    expect(studentContractSignError('qualquer')).toMatch(/Tente de novo/);
  });
});

describe('contrato assinado', () => {
  const signed = {
    party: { name: 'Responsavel Sintetico', cpf: '11122233344', email: 'r@example.invalid', phone: '5511999990001', address: 'Rua Sintetica, 10 - 01000000', dependentName: 'Aluno Sintetico', signedAsGuardian: true },
    commercial: { planName: 'Plano Anual', termMonths: 12, monthlyFee: 100, totalValue: 1200, classesPerWeek: 2, dueDay: 5, contractStart: '2026-11-07', contractEnd: '2027-11-07', contractTermsVersion: 2 },
    accepted_at: '2026-11-07T15:00:00Z', accepted_ip: '10.0.0.1',
  };

  it('o documento mostra a cópia congelada, com os dados completos', () => {
    const props = signedContractDocumentProps(parseSignedStudentContract(signed)!);
    expect(props.studentName).toBe('Responsavel Sintetico');
    expect(props.dependentName).toBe('Aluno Sintetico');
    expect(props.studentCPF).toBe('11122233344');
    expect(props.studentPhone).toBe('(11) 99999-0001');
    expect(props.endDate).toBe('07/11/2027');
    expect(props.acceptedAt).toBe(signed.accepted_at);
    expect(props.userIp).toBe('10.0.0.1');
    expect(props.termsVersion).toBe(2);
    expect(props.contractRecordId).toBeUndefined();
  });

  it('o id do registro da assinatura vira o protocolo do PDF', () => {
    const props = signedContractDocumentProps(parseSignedStudentContract({ ...signed, record_id: 'ab9b7b3c-0000-4000-8000-000000000000' })!);
    expect(props.contractRecordId).toBe('ab9b7b3c-0000-4000-8000-000000000000');
  });

  it('cópia incompleta não vira documento', () => {
    expect(parseSignedStudentContract(null)).toBeNull();
    expect(parseSignedStudentContract({ ...signed, commercial: { ...signed.commercial, contractTermsVersion: undefined } })).toBeNull();
    expect(parseSignedStudentContract({ ...signed, accepted_at: null })).toBeNull();
  });
});

describe('tela da direção', () => {
  it('vigência fecha no último dia do mês quando o dia não existe', () => {
    expect(studentContractEnd('2026-08-31', 6)).toBe('2027-02-28');
    expect(studentContractEnd('2026-11-10', 12)).toBe('2027-11-10');
  });

  it('situação do link', () => {
    const base = { status: 'PENDING_SIGNATURE', expired: false, opened_at: null } as never;
    expect(studentContractOfferSituation(base).label).toBe('Aguardando o aluno');
    expect(studentContractOfferSituation({ ...(base as object), opened_at: '2026-11-07' } as never).tone).toBe('wait');
    expect(studentContractOfferSituation({ ...(base as object), expired: true } as never).tone).toBe('bad');
    expect(studentContractOfferSituation({ ...(base as object), status: 'SIGNED' } as never).tone).toBe('ok');
  });

  it('contexto só vale com o formato completo', () => {
    expect(isStudentContractContext({ ok: false })).toBe(false);
    expect(isStudentContractContext({ ok: true, student: { id: 'x' }, signer: {}, blockers: [], start: { min: '2026-11-07' } })).toBe(true);
  });
});
