import React from 'react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ContractDocument, getSchoolContractIdentity, type SchoolInfo } from './ContractDocument';
import { TeacherContractDocument, getTeacherContractReadiness } from './TeacherContractDocument';
import { SUPABASE_URL } from '../lib/supabase-config';

const signedSignatureUrl = (tenantId: string) =>
  `${SUPABASE_URL}/storage/v1/object/sign/tenant-legal-assets/${tenantId}/legal-representative-signature/00000000-0000-4000-8000-000000000001.png?token=short-lived-token`;

const completeSchool = (overrides: SchoolInfo = {}): SchoolInfo => ({
  legalName: 'Escola Tenant Exemplo Ltda.',
  cnpj: '11.222.333/0001-81',
  address: 'Endereço jurídico configurado pelo tenant',
  email: 'juridico@tenant.example',
  phone: '(11) 90000-0000',
  city: 'Cidade Exemplo',
  state: 'sp',
  legalRepresentativeName: 'Responsável do Tenant',
  legalRepresentativeSignatureUrl: signedSignatureUrl('tenant-a'),
  ...overrides,
});

describe('identidade jurídica multi-tenant dos contratos', () => {
  it('não herda marca, PII ou assinatura quando o tenant não configurou dados', () => {
    const identity = getSchoolContractIdentity(null);

    expect(identity.isReady).toBe(false);
    expect(identity.name).toContain('NÃO CONFIGURADO');
    expect(identity.name).not.toMatch(/wise wolf/i);
    expect(identity.directorName).not.toMatch(/d[eé]bora/i);
    expect(identity.signatureUrl).toBeNull();
    expect(identity.missingFields).toContain('assinatura privada válida do responsável legal');
  });

  it('preserva exclusivamente a identidade fornecida pelo próprio tenant', () => {
    const identity = getSchoolContractIdentity(completeSchool());

    expect(identity.isReady).toBe(true);
    expect(identity.name).toBe('Escola Tenant Exemplo Ltda.');
    expect(identity.directorName).toBe('Responsável do Tenant');
    expect(identity.state).toBe('SP');
    expect(identity.signatureUrl).toBe(signedSignatureUrl('tenant-a'));
  });

  it('aceita os nomes de campos legados sem criar fallback global', () => {
    const identity = getSchoolContractIdentity(completeSchool({
      legalName: undefined,
      name: 'Nome explícito do tenant',
      legalRepresentativeName: undefined,
      directorName: 'Diretor explícito do tenant',
      legalRepresentativeSignatureUrl: undefined,
      directorSignatureUrl: signedSignatureUrl('tenant-b'),
    }));

    expect(identity.isReady).toBe(true);
    expect(identity.name).toBe('Nome explícito do tenant');
    expect(identity.directorName).toBe('Diretor explícito do tenant');
    expect(identity.signatureUrl).toContain('/tenant-b/');
  });

  it('recusa assinatura pública, externa, relativa ou URL insegura', () => {
    for (const signatureUrl of [
      '/director-signature.png',
      'http://cdn.example.test/signature.png',
      'https://cdn.example.test/signature.png',
      'https://evil.example.test/storage/v1/object/sign/tenant-legal-assets/tenant-a/legal-representative-signature/00000000-0000-4000-8000-000000000001.png?token=fake',
      'https://storage.example.test/storage/v1/object/public/tenant-branding/tenant-a/signature/00000000-0000-4000-8000-000000000001.png',
      'javascript:alert(1)',
    ]) {
      const identity = getSchoolContractIdentity(completeSchool({
        legalRepresentativeSignatureUrl: signatureUrl,
      }));

      expect(identity.isReady).toBe(false);
      expect(identity.signatureUrl).toBeNull();
      expect(identity.missingFields).toContain('assinatura privada válida do responsável legal');
    }
  });

  it('bloqueia CNPJ apenas formatado, mas juridicamente inválido', () => {
    const identity = getSchoolContractIdentity(completeSchool({ cnpj: '00.000.000/0001-00' }));

    expect(identity.isReady).toBe(false);
    expect(identity.missingFields).toContain('CNPJ válido');
  });

  it('mantém uma marca da plataforma apenas quando ela veio explicitamente do tenant', () => {
    const absent = getSchoolContractIdentity(undefined);
    const explicit = getSchoolContractIdentity(completeSchool({ legalName: 'WISE WOLF LANGUAGE' }));

    expect(absent.name).not.toMatch(/wise wolf/i);
    expect(explicit.name).toBe('WISE WOLF LANGUAGE');
  });

  it('não inventa valor financeiro no contrato do professor', () => {
    const missingRate = getTeacherContractReadiness(completeSchool(), undefined);
    const explicitRate = getTeacherContractReadiness(completeSchool(), 42.5);

    expect(missingRate.isReady).toBe(false);
    expect(missingRate.hourlyRate).toBeNull();
    expect(missingRate.missingFields).toContain('valor por aula');
    expect(explicitRate.isReady).toBe(true);
    expect(explicitRate.hourlyRate).toBe(42.5);
  });
});


describe('remuneração por aula no contrato', () => {
  const render = (rate: number, extra = {}) => renderToStaticMarkup(React.createElement(TeacherContractDocument, {
    teacherName: 'Professor de teste', teacherRG: '', teacherCPF: '', teacherAddress: '', teacherBirthDate: '',
    school: completeSchool(), hourlyRate: rate, showPrintButton: false, ...extra,
  }));
  it.each([8, 12.5])('exibe R$ %s integral por aula sem converter para hora', (rate) => {
    const html = render(rate);
    expect(html).toContain(`R$ ${rate.toFixed(2).replace('.', ',')} por aula de 30`);
    expect(html).not.toContain('equivalente a');
  });
  it('preserva valores dos contratos antigos já assinados', () => {
    expect(render(16, { acceptedAt: '2026-09-09T17:00:00Z' })).toContain('R$ 8,00 por cada 30');
  });
  it('mantém o valor integral na consulta de um novo contrato assinado', () => {
    expect(render(8, { acceptedAt: '2026-09-09T19:00:00Z', rateUnit: 'PER_LESSON' })).toContain('R$ 8,00 por aula de 30');
  });
});

describe('termos comerciais do contrato do aluno', () => {
  const render = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ContractDocument, {
    studentName: 'Aluna de teste', studentCPF: '52998224725', studentAddress: 'Endereço de teste',
    studentEmail: 'aluna@example.test', studentPhone: '5511999999999', planName: 'Plano Semestral',
    planValue: '261,00', totalValue: '1.566,00', planDuration: 6, startDate: '23/09/2026',
    endDate: '23/03/2027', dueDay: 10, classFrequency: 2, school: completeSchool(),
    showPrintButton: false, ...extra,
  }));

  it('preserva os seis meses escolhidos e quatro reposições por mês', () => {
    const html = render();
    expect(html).toContain('6 (seis) meses');
    expect(html).toContain('4 (quatro) aulas por mês');
    expect(html).not.toContain('4 (uma) aula por mês');
  });

  it('flexiona corretamente uma reposição quando houver exceção explícita', () => {
    expect(render({ repositionLimit: 1 })).toContain('1 (uma) aula por mês');
  });

  it('mantém os termos anuais da oferta 4x sem herdar o semestral nem uma reposição', () => {
    const html = render({
      studentName: 'Aluno de teste', planName: 'Plano Anual',
      planValue: '299,00', totalValue: '3.637,90', planDuration: 12,
      startDate: '05/10/2026', endDate: '05/10/2027', dueDay: 5,
      classFrequency: 4, enrollmentFee: 49.90,
    });
    expect(html).toContain('Plano Anual');
    expect(html).toContain('12 (doze) meses');
    expect(html).toContain('12 (doze) parcelas mensais');
    expect(html).toContain('4 (quatro) vezes por semana');
    expect(html).toContain('4 (quatro) aulas por mês');
    expect(html).toContain('Dia 5 de cada mês');
    expect(html).toContain('05/10/2026 a 05/10/2027');
    expect(html).toContain('R$ 3.637,90');
    expect(html).not.toContain('Plano Semestral');
    expect(html).not.toContain('6 (seis) meses');
    expect(html).not.toContain('1 (uma) aula por mês');
  });
});

/**
 * Cláusula do registro das aulas (decisão da direção de 27/09/2026) e a regra
 * que protege quem já assinou: contrato assinado NUNCA muda de texto.
 *
 * Os hashes abaixo são do texto das cláusulas (das partes até a declaração
 * final — sem data de assinatura, que depende do fuso) renderizado pelos
 * componentes de 59dda7b4, ANTES da cláusula nova, com as mesmas props. Na
 * troca, o HTML do contrato assinado sem versão foi conferido byte a byte com
 * o componente antigo (a4 e tela; aluno recorrente e avulso; professor por
 * aula e horista antigo). Se um destes testes falhar, o texto de um contrato
 * JÁ ASSINADO mudou: não edite o texto antigo — crie versão nova em
 * lib/contractTerms.ts.
 */
describe('versão do texto do contrato: a cláusula do registro das aulas', () => {
  const LEGACY_CLAUSES_SHA256 = {
    student: '74045a8d1f360ae8ada153c72d825c7fec862bf28a26a404df648908ee2c0e32',
    studentOneTime: '8880eb71dc3ee9ebd58fc703e01338991535707ff9bfb623633df903edf65e35',
    teacher: '76fbe0bd9f9e1194dde9e047bb4ac6d646a795eb9e42cff2658bb0cc55b4a1ac',
    teacherHourly: '911ece8b5aed8710bc22bcebc8420e8c38d67789cbdb40c8859f0b0312591c46',
  };

  const school = completeSchool({ legalName: 'Escola Tenant Exemplo Ltda.', address: 'Endereço jurídico configurado pelo tenant' });
  const studentProps = {
    studentName: 'Aluna de teste', studentCPF: '52998224725', studentAddress: 'Endereço de teste',
    studentEmail: 'aluna@example.test', studentPhone: '5511999999999', planName: 'Plano Semestral',
    planValue: '261,00', totalValue: '1.566,00', planDuration: 6, startDate: '23/09/2026',
    endDate: '23/03/2027', dueDay: 10, classFrequency: 2, school, showPrintButton: false,
    userIp: '203.0.113.9', subscriptionId: 'sub_legacy_0001',
  };
  const teacherProps = {
    teacherName: 'Professor de teste', teacherRG: '12.345.678-9', teacherCPF: '529.982.247-25',
    teacherAddress: 'Rua Teste, 1', teacherBirthDate: '01/01/1990', school, hourlyRate: 8,
    rateUnit: 'PER_LESSON', showPrintButton: false, userIp: '203.0.113.10',
    subscriptionId: 'teacher-legacy-0001',
  };
  const SIGNED_AT = '2026-09-20T15:00:00Z';

  const text = (html: string) => html
    .replace(/<style>[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const clausesOf = (html: string, start: string, end: string) => {
    const content = text(html);
    const from = content.indexOf(start);
    const to = content.indexOf(end);
    expect(from, `marcador "${start}"`).toBeGreaterThanOrEqual(0);
    expect(to, `marcador "${end}"`).toBeGreaterThan(from);
    return content.slice(from, to);
  };
  const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
  const student = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(React.createElement(ContractDocument, { ...studentProps, ...extra }));
  const teacher = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(React.createElement(TeacherContractDocument, { ...teacherProps, ...extra }));
  const studentClauses = (html: string) => clausesOf(html, 'I. Das Partes', 'Por estarem justas');
  const teacherClauses = (html: string) => clausesOf(html, 'CONTRATANTE:', 'E, por estarem justos');

  it('aluno que assinou antes (sem versão gravada) vê exatamente o texto que assinou', () => {
    const html = student({ acceptedAt: SIGNED_AT });
    expect(sha256(studentClauses(html))).toBe(LEGACY_CLAUSES_SHA256.student);
    expect(sha256(studentClauses(student({ acceptedAt: SIGNED_AT, planDuration: 0 }))))
      .toBe(LEGACY_CLAUSES_SHA256.studentOneTime);
    expect(html).toContain('Cláusula 8 — Do Foro');
    expect(html).not.toContain('Registro das Aulas');
    expect(html).not.toContain('Versão do texto');
  });

  it('versão 1 gravada e versão desconhecida valem como o texto de antes', () => {
    const legacy = student({ acceptedAt: SIGNED_AT });
    expect(student({ acceptedAt: SIGNED_AT, termsVersion: 1 })).toBe(legacy);
    expect(student({ acceptedAt: SIGNED_AT, termsVersion: 99 })).toBe(legacy);
  });

  it('contrato não assinado sem a versão da escola mostra o texto de antes (nunca uma cláusula não decidida)', () => {
    const html = student();
    expect(studentClauses(html)).toContain('Cláusula 8 — Do Foro');
    expect(html).not.toContain('Registro das Aulas');
    // Escola que não decidiu registrar as aulas oferece a versão 1.
    expect(studentClauses(student({ termsVersion: 1 }))).toBe(studentClauses(html));
    expect(teacher()).not.toContain('REGISTRO DAS AULAS');
  });

  it('versão 3 (24/11/2026): Cláusula 9 dos feriados e do recesso, Foro na 10; v2 assinada não muda; avulso fica fora', () => {
    const v3 = studentClauses(student({ termsVersion: 3 }));
    expect(v3).toContain('Cláusula 8 — Do Registro das Aulas');
    expect(v3).toContain('Cláusula 9 — Dos Feriados e do Recesso');
    expect(v3).toContain('Cláusula 10 — Do Foro');
    expect(v3).toMatch(/sem direito a reposição nem a abatimento/);
    expect(v3).toMatch(/antecedência mínima de (<strong>)?20 \(vinte\) dias/);
    expect(v3.indexOf('Cláusula 8 — Do Registro das Aulas')).toBeLessThan(v3.indexOf('Cláusula 9 — Dos Feriados e do Recesso'));
    // Quem assinou a v2 continua vendo a v2, sem a cláusula nova.
    const v2Signed = studentClauses(student({ acceptedAt: SIGNED_AT, termsVersion: 2 }));
    expect(v2Signed).not.toContain('Dos Feriados e do Recesso');
    expect(v2Signed).toContain('Cláusula 9 — Do Foro');
    expect(v2Signed).toBe(studentClauses(student({ termsVersion: 2 })));
    // Avulso na v3: sem a cláusula dos feriados, Foro na 9 (texto da v2).
    const oneTime = studentClauses(student({ termsVersion: 3, planDuration: 0 }));
    expect(oneTime).not.toContain('Dos Feriados e do Recesso');
    expect(oneTime).toBe(studentClauses(student({ termsVersion: 2, planDuration: 0 })));
  });

  it('versão 4 (27/11/2026): Cláusula 10 da inadimplência e da pausa, Foro na 11; v3 assinada não muda; avulso fica fora', () => {
    const v4 = studentClauses(student({ termsVersion: 4 }));
    expect(v4).toContain('Cláusula 9 — Dos Feriados e do Recesso');
    expect(v4).toContain('Cláusula 10 — Da Inadimplência e da Pausa das Aulas');
    expect(v4).toContain('Cláusula 11 — Do Foro');
    expect(v4).toMatch(/7º \(sétimo\) dia útil após o vencimento/);
    expect(v4).toMatch(/15 \(quinze\) dias corridos/);
    expect(v4).toMatch(/cadastros de proteção ao crédito/);
    expect(v4.indexOf('Cláusula 9 — Dos Feriados e do Recesso')).toBeLessThan(v4.indexOf('Cláusula 10 — Da Inadimplência'));
    const v3Signed = studentClauses(student({ acceptedAt: SIGNED_AT, termsVersion: 3 }));
    expect(v3Signed).not.toContain('Da Inadimplência e da Pausa');
    expect(v3Signed).toBe(studentClauses(student({ termsVersion: 3 })));
    const oneTime = studentClauses(student({ termsVersion: 4, planDuration: 0 }));
    expect(oneTime).not.toContain('Da Inadimplência e da Pausa');
    expect(oneTime).toBe(studentClauses(student({ termsVersion: 2, planDuration: 0 })));
  });

  it('contrato ainda não assinado na escola que oferece a versão 2: Cláusula 8 do registro e o Foro na 9', () => {
    const html = student({ termsVersion: 2 });
    const clauses = studentClauses(html);
    expect(clauses).toContain('Cláusula 8 — Do Registro das Aulas');
    expect(clauses).toContain('Cláusula 9 — Do Foro');
    expect(clauses).not.toContain('Cláusula 8 — Do Foro');
    expect(clauses.indexOf('Cláusula 7 — Da Proteção de Dados')).toBeLessThan(clauses.indexOf('Cláusula 8 — Do Registro das Aulas'));
    expect(clauses.indexOf('Cláusula 8 — Do Registro das Aulas')).toBeLessThan(clauses.indexOf('Cláusula 9 — Do Foro'));
    // As cláusulas 1 a 7 não mudam uma vírgula.
    const legacyClauses = studentClauses(student({ acceptedAt: SIGNED_AT }));
    const upToLgpd = (value: string) => value.slice(0, value.indexOf('Cláusula 8'));
    expect(upToLgpd(clauses)).toBe(upToLgpd(legacyClauses));
  });

  it('quem assinou a versão 2 continua vendo a cláusula, com a versão no selo', () => {
    const html = student({ acceptedAt: SIGNED_AT, termsVersion: 2 });
    expect(studentClauses(html)).toBe(studentClauses(student({ termsVersion: 2 })));
    expect(html).toContain('Cláusula 8 — Do Registro das Aulas');
    expect(text(html)).toContain('Versão do texto: 2');
  });

  it('a cláusula do aluno resume o essencial do aviso completo', () => {
    const clause = studentClauses(student({ termsVersion: 2 }));
    for (const expected of [
      'sem gravação em vídeo',
      'transcrição automática',
      'relatório com os horários de entrada e saída',
      'aprovado pelo professor',
      'planejar as próximas aulas e as tarefas',
      'link que só abre com login',
      'Google Workspace',
      'OpenRouter',
      'treinar modelos desligado',
      '90 (noventa) dias',
      'pedir, pelo WhatsApp da CONTRATADA, que as aulas deixem de ser registradas',
      'a exclusão do que já foi registrado',
      'menor de 18 (dezoito) anos, este contrato é assinado pelo seu responsável legal',
      'aviso completo',
      // Prazos como o sistema faz e o termo v3 diz: cópias contam de quando
      // chegam ao sistema; trechos copiados e originais, da aula.
      'contados de quando chegam ao sistema (logo depois da aula)',
      'os trechos da aula copiados para o resumo são apagados',
      'elimina os arquivos originais de sua conta Google',
      // O caso aberto pela divergência de presença guarda os horários.
      'registro do caso aberto para a coordenação',
      'ressalvado o registro de caso previsto no Parágrafo 4º',
      // O cartão inteiro, inclusive o texto livre do professor, e as sugestões da IA.
      'temas a evitar',
      'observações pedagógicas anotados pelo professor',
      'itens para o cartão pedagógico do aluno',
      // Operadores não são "terceiros" da Cláusula 7, e o registro integra a
      // execução do contrato — o modelo "autorizado pela escola com direito de
      // recusa" (aviso v4), não um termo de consentimento.
      'não são terceiros para os fins da Cláusula 7',
      'integra a execução deste contrato',
      'sem prejuízo das aulas',
      'pelo contato de privacidade da CONTRATADA',
      'inclusive o pedido para que as aulas deixem de ser registradas',
      // O relatório de presença não vira um segundo meio de prova ao lado do
      // link de confirmação da Cláusula 4(e), nem mexe na cobrança.
      'sem substituir a confirmação prevista na Cláusula 4, alínea (e)',
      'sem alterar a apuração nem a cobrança das aulas',
      'só abre uma verificação pela coordenação',
    ]) {
      expect(clause, expected).toContain(expected);
    }
    // A versão 2 ainda não foi assinada por ninguém (27/09/2026) e deixou de
    // falar como termo de consentimento: quem assina fica ciente e pode recusar.
    expect(clause).not.toMatch(/consente|autorizo/i);
    expect(clause).not.toContain('que concorda, em nome do aluno');
    // A primeira redação prometia 90 dias depois da aula para tudo, e o
    // sistema conta as cópias de quando chegam.
    expect(clause).not.toContain('inclusive os trechos copiados para o resumo, são eliminados');
  });

  it('professor que assinou antes (sem versão gravada) vê exatamente o texto que assinou', () => {
    const html = teacher({ acceptedAt: SIGNED_AT });
    expect(sha256(teacherClauses(html))).toBe(LEGACY_CLAUSES_SHA256.teacher);
    expect(sha256(teacherClauses(teacher({ acceptedAt: SIGNED_AT, hourlyRate: 16, rateUnit: undefined }))))
      .toBe(LEGACY_CLAUSES_SHA256.teacherHourly);
    expect(html).not.toContain('REGISTRO DAS AULAS');
    expect(html).not.toContain('Versão do texto');
    expect(teacher({ acceptedAt: SIGNED_AT, termsVersion: 1 })).toBe(html);
  });

  it('contrato do professor ainda não assinado traz a Cláusula 11ª no fim, sem renumerar nada', () => {
    const clauses = teacherClauses(teacher({ termsVersion: 2 }));
    expect(clauses).toContain('CLÁUSULA 11ª – REGISTRO DAS AULAS');
    expect(clauses.indexOf('CLÁUSULA 10ª')).toBeLessThan(clauses.indexOf('CLÁUSULA 11ª'));
    const legacy = teacherClauses(teacher({ acceptedAt: SIGNED_AT }));
    expect(clauses.slice(0, clauses.indexOf('CLÁUSULA 11ª')).trim()).toBe(legacy.trim());
    for (const expected of [
      'sem gravação em vídeo',
      'coanfitrião pela conta Google',
      'aprovado pelo CONTRATADO',
      'EXTRATO DE PONTUALIDADE',
      'sem nota, sem ranking e sem comparação com outros professores',
      'não altera a remuneração prevista na Cláusula 3ª',
      'nenhum ajuste de pagamento é automático',
      'Google Workspace',
      'OpenRouter',
      '90 (noventa) dias',
      'que as suas aulas deixem de ser registradas',
      'aviso completo',
      'contados de quando chegam ao sistema (logo depois da aula)',
      'elimina os arquivos originais de sua conta Google',
      'registro do caso aberto para a coordenação',
      'ressalvado o registro de caso previsto no item 11.6',
      'atuam como operadores',
      'Para os fins da Cláusula 8ª',
      // O cartão inteiro e as sugestões da IA, como no aviso v4.
      'temas a evitar',
      'observações pedagógicas',
      'itens para o cartão do aluno',
      // Direito de recusa pelo app ou pelo WhatsApp, sem prejuízo, e o contato de privacidade.
      'sem prejuízo das suas aulas nem da remuneração prevista na Cláusula 3ª',
      'no aplicativo da CONTRATANTE ou pelo WhatsApp dela',
      'pelo contato de privacidade da CONTRATANTE',
    ]) {
      expect(clauses, expected).toContain(expected);
    }
    expect(clauses).not.toMatch(/consente|autorizo|de forma expressa/i);
    expect(clauses).not.toContain('inclusive os trechos copiados para o resumo, são eliminados');
  });

  it('professor que assinou a versão 2 continua vendo a Cláusula 11ª', () => {
    const html = teacher({ acceptedAt: SIGNED_AT, termsVersion: 2 });
    expect(html).toContain('CLÁUSULA 11ª – REGISTRO DAS AULAS');
    expect(text(html)).toContain('Versão do texto: 2');
  });
});

/**
 * O contrato novo (versão 2) e o aviso v4 do registro das aulas autorizado pela
 * escola (private.lesson_recording_terms, kind NOTICE, migration 20260929100000)
 * falam do MESMO registro: o que é registrado, para quê, quem processa, prazos e
 * direitos — inclusive o pedido para não ser registrado pelo WhatsApp da escola.
 * Mudou um, mude o outro (e, no contrato já assinado, crie versão nova).
 */
describe('cláusula do contrato novo × aviso v4 do registro das aulas', () => {
  const migration = readFileSync(
    join(__dirname, '..', 'supabase', 'migrations', '20260929100000_registro_autorizado_pela_escola.sql'),
    'utf8',
  );
  const notices = [...migration.matchAll(/\$notice\$([\s\S]*?)\$notice\$/g)].map(match => match[1]);
  const [studentNotice, teacherNotice] = notices;
  const school = completeSchool();
  const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  const studentClause = plain(renderToStaticMarkup(React.createElement(ContractDocument, {
    studentName: 'Aluna de teste', studentCPF: '52998224725', studentAddress: 'Endereço de teste',
    studentEmail: 'aluna@example.test', studentPhone: '5511999999999', planName: 'Plano Semestral',
    planValue: '261,00', totalValue: '1.566,00', planDuration: 6, startDate: '23/09/2026',
    endDate: '23/03/2027', dueDay: 10, classFrequency: 2, school, showPrintButton: false, termsVersion: 2,
  })));
  const teacherClause = plain(renderToStaticMarkup(React.createElement(TeacherContractDocument, {
    teacherName: 'Professor de teste', teacherRG: '', teacherCPF: '', teacherAddress: '', teacherBirthDate: '',
    school, hourlyRate: 8, rateUnit: 'PER_LESSON', showPrintButton: false, termsVersion: 2,
  })));

  it('o aviso v4 existe para aluno e professor', () => {
    expect(notices).toHaveLength(2);
    expect(studentNotice).toContain('Aviso sobre o registro das aulas');
    expect(teacherNotice).toContain('Aviso sobre o registro das suas aulas');
  });

  it.each([
    ['aluno', () => studentNotice, () => studentClause],
    ['professor', () => teacherNotice, () => teacherClause],
  ])('%s: o que, para quê, quem processa, prazos e direitos batem', (_label, notice, clause) => {
    const pairs: Array<[RegExp, RegExp]> = [
      [/não é gravada em vídeo/, /sem gravação em vídeo/],
      [/transcreve a aula/, /transcrição automática/],
      [/anotações automáticas/, /anotações automáticas/],
      [/entrou e saiu|entrada e saída/, /entrada e saída/],
      [/inteligência artificial \(IA\)/, /inteligência artificial/],
      [/Planejar a próxima aula/, /planeja(r as|mento das) próximas aulas/],
      [/link que só abre com login/, /link que só abre com login/],
      [/temas a evitar/, /temas a evitar/],
      [/observações pedagógicas/, /observações pedagógicas/],
      [/saúde, religião, política, família ou dinheiro/, /saúde, religião, política, família ou dinheiro/],
      [/Google Workspace/, /Google Workspace/],
      [/OpenRouter/, /OpenRouter/],
      [/treinar modelos desligado/, /treinar modelos desligado/],
      [/suporte técnico/, /suporte técnico/],
      [/90 dias, contados de quando chegam ao sistema/, /90 \(noventa\) dias, contados de quando chegam ao sistema/],
      [/lixeira do Google, que os elimina de vez em até 30 dias/, /lixeira do Google, que os elimina de vez em até 30 \(trinta\) dias/],
      [/90 dias depois que ele deixar a escola/, /90 \(noventa\) dias após a sua saída/],
      [/caso aberto para a coordenação/, /caso aberto para a coordenação/],
      [/pedir para não ser registrado/i, /deixem de ser registradas/],
      [/WhatsApp da escola/, /WhatsApp da CONTRATAD[AO]|WhatsApp dela/],
      [/exclusão do que já foi registrado/, /exclu(são|ído)/],
      [/contato de privacidade/, /contato de privacidade/],
    ];
    for (const [inNotice, inClause] of pairs) {
      expect(notice(), `aviso: ${inNotice}`).toMatch(inNotice);
      expect(clause(), `cláusula: ${inClause}`).toMatch(inClause);
    }
    // Nenhum dos dois é termo de consentimento.
    expect(notice()).not.toMatch(/autorizo|consente/i);
    expect(clause()).not.toMatch(/autorizo|consente/i);
  });

  it('professor: sem prejuízo do pagamento e recusa também no app, nos dois textos', () => {
    expect(teacherNotice).toContain('sem prejuízo das suas aulas nem do seu pagamento');
    expect(teacherClause).toContain('sem prejuízo das suas aulas nem da remuneração');
    expect(teacherNotice).toContain('pelo WhatsApp da escola');
    expect(teacherClause).toContain('no aplicativo da CONTRATANTE ou pelo WhatsApp dela');
  });

  it('aluno: a presença pelo Meet não substitui o link de confirmação (Cláusula 4, e) nem muda a cobrança, nos dois textos', () => {
    // A Cláusula 4(e) faz do link de confirmação a forma oficial de provar a
    // aula, inclusive para a cobrança; o relatório do Google só abre caso na
    // Central de Qualidade. Sem a ressalva, o contrato teria dois meios de
    // prova sem ordem entre eles.
    expect(studentNotice).toContain('não substitui a confirmação da aula pelo link que a escola envia');
    expect(studentNotice).toContain('não muda a cobrança');
    expect(studentNotice).toContain('só abre uma verificação pela coordenação');
    expect(studentClause).toContain('sem substituir a confirmação prevista na Cláusula 4, alínea (e)');
    expect(studentClause).toContain('sem alterar a apuração nem a cobrança das aulas');
    expect(studentClause).toContain('só abre uma verificação pela coordenação');
    // O professor já tinha a ressalva do pagamento nos dois textos.
    expect(teacherNotice).toContain('Nada disso muda o seu pagamento automaticamente');
    expect(teacherClause).toContain('nenhum ajuste de pagamento é automático');
  });

  it('aluno: o responsável pelo menor pode pedir para não registrar, nos dois textos', () => {
    expect(studentNotice).toContain('o pedido pode ser feito pelo responsável legal');
    expect(studentClause).toContain('inclusive o pedido para que as aulas deixem de ser registradas');
  });
});
