import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearTeacherDraft,
  formFieldForServerField,
  loadTeacherDraft,
  saveTeacherDraft,
  teacherDraftKey,
} from './teacherOnboardingDraft';

const OFFER = 'a56cdd9b-02f3-4b7b-bae8-c00cbe5a20f7';
const NOW = Date.parse('2026-12-01T19:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => localStorage.clear());

describe('rascunho do cadastro do professor', () => {
  it('salva e recupera os campos do formulário por convite', () => {
    saveTeacherDraft(OFFER, { name: 'Márcia', cpf: '529.982.247-25', cnpj: '11.222.333/0001-81' }, NOW);
    expect(loadTeacherDraft(OFFER, NOW + 1000)).toEqual({ name: 'Márcia', cpf: '529.982.247-25', cnpj: '11.222.333/0001-81' });
    expect(loadTeacherDraft('outro-convite', NOW)).toBeNull();
  });

  it('nunca grava senha, aceite, assinatura, prova do Google nem PDF', () => {
    saveTeacherDraft(OFFER, {
      name: 'Márcia',
      password: 'segredo123',
      contractAccepted: true,
      signature: 'x',
      googleProof: 'abc',
      contractPdfBase64: 'JVBERi0',
    }, NOW);
    const raw = localStorage.getItem(teacherDraftKey(OFFER)) || '';
    expect(raw).not.toMatch(/segredo123|contractAccepted|signature|googleProof|JVBERi0|password/);
    expect(loadTeacherDraft(OFFER, NOW)).toEqual({ name: 'Márcia' });
  });

  it('descarta chave estranha gravada à mão no navegador', () => {
    localStorage.setItem(teacherDraftKey(OFFER), JSON.stringify({ savedAt: NOW, expiresAt: NOW + DAY, fields: { name: 'A', password: 'x' } }));
    expect(loadTeacherDraft(OFFER, NOW)).toEqual({ name: 'A' });
  });

  it('expira em 7 dias, ou antes se o convite vencer antes', () => {
    saveTeacherDraft(OFFER, { name: 'Márcia' }, NOW);
    expect(loadTeacherDraft(OFFER, NOW + 7 * DAY - 1)).not.toBeNull();
    expect(loadTeacherDraft(OFFER, NOW + 7 * DAY)).toBeNull();
    expect(localStorage.getItem(teacherDraftKey(OFFER))).toBeNull();

    saveTeacherDraft(OFFER, { name: 'Márcia' }, NOW, new Date(NOW + 2 * DAY).toISOString());
    expect(loadTeacherDraft(OFFER, NOW + 2 * DAY + 1)).toBeNull();
  });

  it('formulário vazio não deixa rascunho e limpar apaga', () => {
    saveTeacherDraft(OFFER, { name: 'Márcia' }, NOW);
    saveTeacherDraft(OFFER, { name: '   ', email: '' }, NOW);
    expect(localStorage.getItem(teacherDraftKey(OFFER))).toBeNull();
    saveTeacherDraft(OFFER, { name: 'Márcia' }, NOW);
    clearTeacherDraft(OFFER);
    expect(loadTeacherDraft(OFFER, NOW)).toBeNull();
  });

  it('rascunho corrompido é apagado sem quebrar a tela', () => {
    localStorage.setItem(teacherDraftKey(OFFER), '{quebrado');
    expect(loadTeacherDraft(OFFER, NOW)).toBeNull();
    expect(localStorage.getItem(teacherDraftKey(OFFER))).toBeNull();
  });

  it('campo recusado pelo servidor aponta o campo do formulário', () => {
    expect(formFieldForServerField('cpf')).toBe('cpf');
    expect(formFieldForServerField('providerIdentity')).toBe('companyName');
    expect(formFieldForServerField('password')).toBe('password');
    expect(formFieldForServerField('contractPdfBase64')).toBeNull();
    expect(formFieldForServerField(undefined)).toBeNull();
  });
});
