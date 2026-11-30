import { describe, expect, it } from 'vitest';
import { demoStudents, emptyState, generateMonthCharges, type TeacherOpsState } from './store';
import { hasBrowserData, normalizeServerState, planSync } from './sync';

const withPix = (s: TeacherOpsState): TeacherOpsState => ({
  ...s,
  payment: { method: 'pix', keyType: 'email', key: 'prof@example.com', receiverName: 'Prof Demo', city: 'Sao Paulo' },
});

describe('planSync: mudança na tela vira chamada ao servidor', () => {
  it('sem mudança, nada é enviado', () => {
    const s = emptyState('Prof');
    expect(planSync(s, { ...s })).toEqual([]);
  });

  it('configuração (perfil, Pix, passos) vai numa chamada só', () => {
    const s = emptyState('Prof');
    const next = withPix({ ...s, steps: { ...s.steps, payment: true } });
    const ops = planSync(s, next);
    expect(ops.map((o) => o.kind)).toEqual(['settings']);
  });

  it('aluno novo, aluno editado e aluno excluído', () => {
    const [a, b, c] = demoStudents();
    const prev = { ...emptyState(), students: [a, b] };
    const next = { ...emptyState(), students: [{ ...a, monthlyFee: 350.5 }, c] };
    const ops = planSync(prev, next);
    expect(ops).toEqual([
      { kind: 'upsert_student', payload: { ...a, monthlyFee: 350.5 } },
      { kind: 'upsert_student', payload: c },
      { kind: 'delete_student', id: b.id },
    ]);
  });

  it('cobranças geradas vão juntas, depois dos alunos; pago/desfazer vira mudança de status', () => {
    const base = withPix({ ...emptyState('Prof'), students: demoStudents() });
    const generated = generateMonthCharges(base, '2026-12').state;
    const ops = planSync(base, generated);
    expect(ops).toHaveLength(1);
    expect(ops[0].kind).toBe('upsert_charges');
    expect(ops[0].kind === 'upsert_charges' && ops[0].payload.every((c) => c.payload.startsWith('000201'))).toBe(true);

    const paid = { ...generated, charges: generated.charges.map((c, i) => (i === 0 ? { ...c, status: 'PAID' as const, paidAt: '2026-12-02T10:00:00Z' } : c)) };
    expect(planSync(generated, paid)).toEqual([{ kind: 'charge_status', id: generated.charges[0].id, status: 'PAID' }]);
  });
});

describe('importação do navegador', () => {
  it('só importa se houver algo além do estado vazio', () => {
    expect(hasBrowserData(null)).toBe(false);
    expect(hasBrowserData(emptyState('Prof'))).toBe(false);
    expect(hasBrowserData({ ...emptyState(), students: demoStudents() })).toBe(true);
    expect(hasBrowserData({ ...emptyState(), steps: { ...emptyState().steps, profile: true } })).toBe(true);
  });
});

describe('normalizeServerState', () => {
  it('aceita números como texto e datas com hora, e preenche o que faltar', () => {
    const base = emptyState('Prof');
    const s = normalizeServerState({
      steps: { profile: true },
      students: [{ id: 'x', name: 'Ana', monthlyFee: '320.50', dueDay: '5' }],
      charges: [{ id: 'c', studentId: 'x', month: '2026-12', amount: '320.5', dueDate: '2026-12-05T00:00:00', status: 'PAID' }],
    }, base);
    expect(s.profile.name).toBe('Prof');
    expect(s.steps).toEqual({ profile: true, students: false, payment: false, whatsapp: false, done: false });
    expect(s.students[0].monthlyFee).toBe(320.5);
    expect(s.students[0].dueDay).toBe(5);
    expect(s.charges[0]).toMatchObject({ amount: 320.5, dueDate: '2026-12-05', status: 'PAID' });
  });
  it('resposta vazia vira o estado vazio', () => {
    const s = normalizeServerState(null, emptyState('Prof'));
    expect(s.students).toEqual([]);
    expect(s.charges).toEqual([]);
  });
});
