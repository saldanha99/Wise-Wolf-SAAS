import {
  cpfDigits,
  isoBirthDate,
} from '../supabase/functions/register-teacher/normalize';
import { registrationInputMessage } from '../supabase/functions/register-teacher/input-errors';

/**
 * Confere no formulário, ANTES do contrato, o que o register-teacher recusa.
 * Caso Márcia (01–02/12/2026): a senha curta e o link da sala só eram
 * recusados no último clique, depois de ler e assinar o contrato, e ela
 * voltava ao formulário achando que tinha de refazer tudo. Mesmas regras e
 * mesmas mensagens do servidor (importadas de lá), para não divergirem.
 */
export type TeacherFormValues = {
  email: string;
  password: string;
  name: string;
  phone: string;
  pixKey: string;
  rg: string;
  cpf: string;
  address: string;
  birthDate: string;
};

export type TeacherFormProblem = { field: keyof TeacherFormValues; message: string };

export const TEACHER_PASSWORD_MIN = 8;
export const TEACHER_PASSWORD_MAX = 128;

export function teacherFormProblem(values: TeacherFormValues): TeacherFormProblem | null {
  const problem = (field: keyof TeacherFormValues): TeacherFormProblem => ({
    field,
    message: registrationInputMessage(field),
  });
  const email = values.email.trim().toLowerCase();
  if (email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return problem('email');
  }
  // O servidor conta a senha sem os espaços das pontas (requiredString).
  const password = values.password.trim();
  if (password.length < TEACHER_PASSWORD_MIN || password.length > TEACHER_PASSWORD_MAX) {
    return problem('password');
  }
  const name = values.name.trim();
  if (name.length < 2 || name.length > 120) return problem('name');
  // O servidor mede o texto (8–24) antes de tirar o que não é dígito (10–15).
  const phoneText = values.phone.trim();
  const phoneDigits = phoneText.replace(/\D/g, '');
  if (phoneText.length < 8 || phoneText.length > 24 || phoneDigits.length < 10 || phoneDigits.length > 15) {
    return problem('phone');
  }
  if (values.pixKey.trim().length > 160) return problem('pixKey');
  const rg = values.rg.trim();
  if (rg.length < 3 || rg.length > 30) return problem('rg');
  const cpf = cpfDigits(values.cpf);
  if (!cpf || !validCpf(cpf)) return problem('cpf');
  const address = values.address.trim();
  if (address.length < 5 || address.length > 300) return problem('address');
  if (!isoBirthDate(values.birthDate)) return problem('birthDate');
  return null;
}

function validCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const digitAt = (position: number): number => {
    let sum = 0;
    for (let index = 0; index < position - 1; index += 1) {
      sum += Number(cpf[index]) * (position - index);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return digitAt(10) === Number(cpf[9]) && digitAt(11) === Number(cpf[10]);
}
