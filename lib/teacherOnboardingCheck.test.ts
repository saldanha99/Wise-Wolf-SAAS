import { describe, expect, it } from 'vitest';
import { teacherFormProblem, type TeacherFormValues } from './teacherOnboardingCheck';

const ok: TeacherFormValues = {
  email: 'prof@example.com',
  password: '12345678',
  name: 'Maria Teste',
  phone: '(61) 98253-0000',
  pixKey: '',
  rg: '1234567',
  cpf: '529.982.247-25',
  address: 'Rua A, 10 - Brasília/DF',
  birthDate: '31/05/1990',
};

describe('teacherFormProblem (antes do contrato)', () => {
  it('formulário válido passa', () => {
    expect(teacherFormProblem(ok)).toBeNull();
  });

  it('senha curta é avisada antes do contrato, com a mensagem do servidor (caso Márcia)', () => {
    const problem = teacherFormProblem({ ...ok, password: '1234567' });
    expect(problem?.field).toBe('password');
    expect(problem?.message).toBe('A senha precisa ter de 8 a 128 caracteres.');
    expect(teacherFormProblem({ ...ok, password: 'x'.repeat(129) })?.field).toBe('password');
    // O servidor tira os espaços das pontas antes de contar.
    expect(teacherFormProblem({ ...ok, password: '1234567 ' })?.field).toBe('password');
  });

  it('confere WhatsApp, CPF, data e o resto na ordem do servidor', () => {
    expect(teacherFormProblem({ ...ok, email: 'sem-arroba' })?.field).toBe('email');
    expect(teacherFormProblem({ ...ok, phone: '12345' })?.field).toBe('phone');
    expect(teacherFormProblem({ ...ok, phone: '(61) 98253-0000 — só à tarde' })?.field).toBe('phone');
    expect(teacherFormProblem({ ...ok, cpf: '111.111.111-11' })?.field).toBe('cpf');
    expect(teacherFormProblem({ ...ok, cpf: '529.982.247-24' })?.field).toBe('cpf');
    expect(teacherFormProblem({ ...ok, birthDate: '31/02/1990' })?.field).toBe('birthDate');
    expect(teacherFormProblem({ ...ok, address: 'Rua' })?.field).toBe('address');
    expect(teacherFormProblem({ ...ok, rg: '1' })?.field).toBe('rg');
  });
});
