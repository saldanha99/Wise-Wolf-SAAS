import { describe, expect, it } from 'vitest';
import { buildPixPayload, crc16, normalizePixKey, parsePixPayload, validatePixKey } from './pix';
import { chargeMessage, demoStudents, dueDateFor, emptyState, generateMonthCharges, type TeacherOpsState } from './store';

describe('Pix BR Code', () => {
  it('bate com o exemplo do Manual de Padrões do Pix (Banco Central)', () => {
    const payload = buildPixPayload({ key: '123e4567-e12b-12d1-a456-426655440000', keyType: 'random', receiverName: 'Fulano de Tal', city: 'BRASILIA', amount: 0, txid: '***' });
    expect(payload).toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  });

  it('com valor, identificador e descrição continua legível e com CRC certo', () => {
    const payload = buildPixPayload({ key: '(11) 98888-7777', keyType: 'phone', receiverName: 'Vinícius São João', city: 'São Paulo', amount: 320, txid: 'WWabc123-202612', description: 'Aulas 2026-12' });
    const { fields, crcOk } = parsePixPayload(payload);
    expect(crcOk).toBe(true);
    expect(fields['54']).toBe('320.00');
    expect(fields['59']).toBe('Vinicius Sao Joao');
    expect(fields['60']).toBe('Sao Paulo');
    expect((fields['26'] as Record<string, string>)['01']).toBe('+5511988887777');
    expect((fields['62'] as Record<string, string>)['05']).toBe('WWabc123202612');
    expect(crc16('123456789')).toBe('29B1');
  });

  it('valida e normaliza chaves', () => {
    expect(normalizePixKey('123.456.789-09', 'cpf')).toBe('12345678909');
    expect(validatePixKey('123', 'cpf')).toMatch(/11 dígitos/);
    expect(validatePixKey('Prof@Email.com', 'email')).toBeNull();
    expect(validatePixKey('11 98888-7777', 'phone')).toBeNull();
  });
});

describe('cobranças do mês', () => {
  it('gera uma por aluno, sem duplicar, com vencimento no dia certo', () => {
    let state: TeacherOpsState = { ...emptyState('Prof'), students: demoStudents(), payment: { method: 'pix' as const, keyType: 'email' as const, key: 'prof@example.com', receiverName: 'Prof Demo', city: 'Sao Paulo' } };
    const first = generateMonthCharges(state, '2026-02');
    expect(first.created).toBe(3);
    state = first.state;
    expect(generateMonthCharges(state, '2026-02').created).toBe(0);
    expect(dueDateFor('2026-02', 31)).toBe('2026-02-28');
    for (const c of state.charges) expect(parsePixPayload(c.payload).crcOk).toBe(true);
    const lia = state.students.find((s) => s.isMinor)!;
    const msg = chargeMessage(lia, state.charges.find((c) => c.studentId === lia.id)!, 'Prof');
    expect(msg).toContain('Olá, Marta! Segue a mensalidade das aulas de inglês de Lia de fevereiro de 2026');
    expect(msg).toMatch(/R\$\s280,00/);
  });

  it('sem chave Pix não gera e explica', () => {
    const r = generateMonthCharges({ ...emptyState(), students: demoStudents() }, '2026-02');
    expect(r.created).toBe(0);
    expect(r.error).toMatch(/chave Pix/);
  });
});
