// "Planejar com minha IA": o texto que o professor copia e cola na IA dele.
//
// Leva o resumo da aula, onde o aluno parou e a transcrição SEM dado pessoal:
// nome do aluno vira "Aluno", nome do professor vira "Professor", e somem
// e-mail, telefone, link e números longos (CPF, documento, cartão). A IA do
// professor não está entre os operadores do termo: por isso nunca vai o texto
// original, só este pacote.

export interface PlanningSummary {
  lesson_objective?: string;
  content_practiced?: string | string[];
  recurring_errors?: string | string[];
  strengths_observed?: string | string[];
  recommended_next_step?: string;
  homework_assigned?: string;
}

export interface PlanningPackInput {
  studentName?: string | null;
  teacherName?: string | null;
  level?: string | null;
  classDateLabel: string;
  summary?: PlanningSummary | null;
  summaryApproved?: boolean;
  material?: { title?: string | null; part_number?: number | null; reference?: string | null } | null;
  transcript?: string | null;
}

/** Limite do trecho da transcrição no pacote: cabe em qualquer IA gratuita. */
export const TRANSCRIPT_PACK_LIMIT = 18000;

const REMOVED = '[removido]';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Partes do nome com 3 letras ou mais ("de", "da" ficam de fora). */
const nameParts = (name?: string | null) =>
  Array.from(new Set(String(name || '').split(/\s+/).map(p => p.trim()).filter(p => p.length >= 3)));

// Cada letra casa com ela mesma acentuada: "Debora" acha "Débora" e vice-versa.
const ACCENTS: Record<string, string> = {
  a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç', n: 'nñ',
};
const accentInsensitive = (part: string) =>
  Array.from(fold(part).toLowerCase())
    .map(ch => (ACCENTS[ch] ? `[${ACCENTS[ch]}]` : escapeRegex(ch)))
    .join('');

/** Troca cada parte do nome, com ou sem acento, por um rótulo. */
function replaceName(text: string, name: string | null | undefined, label: string): string {
  let out = text;
  for (const part of nameParts(name)) {
    const pattern = new RegExp(`(?<![\\p{L}])${accentInsensitive(part)}(?![\\p{L}])`, 'giu');
    out = out.replace(pattern, label);
  }
  // "Aluno Aluno" (nome e sobrenome trocados) vira um só.
  const twice = new RegExp(`${label}(\\s+${label})+`, 'g');
  return out.replace(twice, label);
}

/**
 * Nomes de quem fala na transcrição. O Google usa o nome da CONTA Google, que
 * nem sempre é o do cadastro (ex.: um apelido da conta no lugar do nome
 * completo do cadastro). Pega "Nome: fala" no início da linha e "[Nome]" das próximas
 * etapas das anotações.
 */
export function speakerLabels(text: string): string[] {
  const count = new Map<string, number>();
  const found = new Set<string>();
  for (const m of String(text || '').matchAll(/^[ \t]*([\p{Lu}][\p{L} .'-]{1,40}?):[ \t]/gmu)) {
    const label = m[1].trim();
    count.set(label, (count.get(label) || 0) + 1);
  }
  // Título de seção ("Revisão Gramatical: ...") aparece uma vez; quem fala, várias.
  for (const [label, n] of count) if (n >= 2) found.add(label);
  for (const m of String(text || '').matchAll(/\[([\p{Lu}][\p{L} .'-]{1,40})\]/gu)) found.add(m[1].trim());
  // Nome de pessoa: até 4 palavras, todas com inicial maiúscula.
  return Array.from(found).filter(label => {
    const words = label.split(/\s+/).filter(w => w.length >= 3);
    return words.length >= 1 && words.length <= 4 && words.every(w => /^\p{Lu}/u.test(w));
  });
}

const IGNORED_LABELS = new Set(['resumo', 'detalhes', 'transcricao', 'nota', 'obs', 'observacao', 'exemplo', 'example', 'teacher', 'student', 'professor', 'aluno']);

export function sanitizeForExternalAi(
  text: string,
  people: { studentName?: string | null; teacherName?: string | null },
): string {
  let out = String(text || '');
  out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, REMOVED);
  out = out.replace(/https?:\/\/\S+|www\.\S+/gi, REMOVED);
  // Telefone, CPF, cartão: 8+ dígitos, com ou sem separadores.
  out = out.replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, m => (m.replace(/\D/g, '').length >= 8 ? REMOVED : m));
  out = out.replace(/\d{6,}/g, REMOVED);

  // Quem fala: o rótulo que tem parte do nome do professor vira Professor; do
  // aluno, Aluno; qualquer outro, Participante.
  const lower = (v: string) => fold(v).toLowerCase();
  const teacherParts = nameParts(people.teacherName).map(lower);
  const studentParts = nameParts(people.studentName).map(lower);
  const extras: { name: string; label: string }[] = [];
  for (const label of speakerLabels(out)) {
    const parts = nameParts(label).map(lower);
    if (!parts.length || IGNORED_LABELS.has(lower(label))) continue;
    // Rótulo com dígito ou frase longa não é nome de pessoa.
    if (parts.length > 4) continue;
    const role = parts.some(p => teacherParts.includes(p))
      ? 'Professor'
      : parts.some(p => studentParts.includes(p))
      ? 'Aluno'
      : 'Participante';
    extras.push({ name: label, label: role });
  }
  out = replaceName(out, people.studentName, 'Aluno');
  out = replaceName(out, people.teacherName, 'Professor');
  for (const extra of extras) out = replaceName(out, extra.name, extra.label);
  return out;
}

const asList = (value?: string | string[]) =>
  (Array.isArray(value) ? value : value ? [value] : []).map(v => String(v).trim()).filter(Boolean);

export function buildPlanningPack(input: PlanningPackInput): string {
  const people = { studentName: input.studentName, teacherName: input.teacherName };
  const clean = (value: string) => sanitizeForExternalAi(value, people);
  const s = input.summary || {};
  const lines: string[] = [];

  lines.push('Você é meu assistente para planejar aulas individuais de inglês online, de 30 minutos.');
  lines.push(`Nível do aluno: ${input.level?.trim() || 'não informado'}.`);
  if (input.material?.title) {
    const part = input.material.part_number != null ? `, parte ${input.material.part_number}` : '';
    const ref = input.material.reference ? ` (parou em: ${clean(input.material.reference)})` : '';
    lines.push(`Material em uso: ${clean(input.material.title)}${part}${ref}.`);
  }
  lines.push('');
  lines.push(`Resumo da última aula (${input.classDateLabel})${input.summaryApproved ? '' : ' — rascunho, ainda não revisado'}:`);
  const field = (label: string, value?: string | string[]) => {
    const items = asList(value).map(clean);
    if (items.length) lines.push(`- ${label}: ${items.join('; ')}`);
  };
  field('Objetivo', s.lesson_objective);
  field('O que foi praticado', s.content_practiced);
  field('Erros recorrentes', s.recurring_errors);
  field('Pontos fortes', s.strengths_observed);
  field('Próximo passo sugerido', s.recommended_next_step);
  field('Tarefa passada', s.homework_assigned);
  if (!asList(s.lesson_objective).length && !asList(s.content_practiced).length) {
    lines.push('- (sem resumo desta aula; use a transcrição abaixo)');
  }

  const transcript = clean(input.transcript || '').trim();
  if (transcript) {
    const cut = transcript.length > TRANSCRIPT_PACK_LIMIT;
    lines.push('');
    lines.push(`Transcrição da aula, sem dados pessoais${cut ? ' (trecho final)' : ''}:`);
    lines.push('"""');
    lines.push(cut ? transcript.slice(-TRANSCRIPT_PACK_LIMIT) : transcript);
    lines.push('"""');
  }

  lines.push('');
  lines.push('Com base nisso, monte o plano da PRÓXIMA aula, com tempos:');
  lines.push('1. Aquecimento (3 min) retomando o que foi visto.');
  lines.push('2. Correção dos erros recorrentes, com exemplos e exercícios curtos.');
  lines.push('3. Atividade principal do próximo passo, no nível do aluno.');
  lines.push('4. Conversação guiada sobre os interesses que aparecem na aula.');
  lines.push('5. Tarefa de casa curta.');
  lines.push('Escreva as perguntas e os exercícios em inglês e as instruções para mim em português.');
  return lines.join('\n');
}
