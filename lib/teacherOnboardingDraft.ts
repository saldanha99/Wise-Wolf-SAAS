/**
 * Rascunho do cadastro do professor pelo convite (pedido do Vinícius, 01/12/2026,
 * caso Márcia: ela preencheu tudo, deu erro e, ao reabrir o link, teve de
 * começar do zero).
 *
 * Onde fica: só no `localStorage` do navegador e do aparelho em que a pessoa
 * preencheu, numa chave por convite. Não vai ao servidor, não aparece em outro
 * navegador nem em outro aparelho, e some quando o cadastro é concluído, no
 * botão "Limpar e recomeçar" ou em 7 dias (ou na validade do convite, se vier
 * antes).
 *
 * NUNCA guarda senha, aceite do contrato, assinatura, prova do Google nem PDF:
 * só os campos da lista abaixo; qualquer outra chave é descartada ao salvar e
 * ao ler.
 */
export const TEACHER_DRAFT_FIELDS = [
  'name',
  'email',
  'phone',
  'pixKey',
  'meetLink',
  'avatarUrl',
  'rg',
  'cpf',
  'address',
  'birthDate',
  'companyName',
  'cnpj',
  'companyAddress',
] as const;

export type TeacherDraftField = typeof TEACHER_DRAFT_FIELDS[number];
export type TeacherDraft = Partial<Record<TeacherDraftField, string>>;

const PREFIX = 'ww-teacher-onboarding-draft:v1:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FIELD_LENGTH = 400;

type StoredDraft = { savedAt: number; expiresAt: number; fields: TeacherDraft };

export function teacherDraftKey(offerId: string): string {
  return `${PREFIX}${offerId}`;
}

function pickFields(source: unknown): TeacherDraft {
  const out: TeacherDraft = {};
  if (!source || typeof source !== 'object') return out;
  const record = source as Record<string, unknown>;
  for (const field of TEACHER_DRAFT_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value.length > 0) out[field] = value.slice(0, MAX_FIELD_LENGTH);
  }
  return out;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null; // modo privado ou bloqueado: segue sem rascunho
  }
}

export function hasDraftContent(fields: TeacherDraft): boolean {
  return Object.values(fields).some((value) => typeof value === 'string' && value.trim().length > 0);
}

/** Grava (ou apaga, se nada foi preenchido). `offerExpiresAt` encurta a validade. */
export function saveTeacherDraft(
  offerId: string,
  fields: Record<string, unknown>,
  now = Date.now(),
  offerExpiresAt?: string | number | null,
): void {
  const store = storage();
  if (!store || !offerId) return;
  const picked = pickFields(fields);
  if (!hasDraftContent(picked)) {
    clearTeacherDraft(offerId);
    return;
  }
  const offerLimit = offerExpiresAt ? new Date(offerExpiresAt).getTime() : NaN;
  const expiresAt = Number.isFinite(offerLimit) ? Math.min(now + MAX_AGE_MS, offerLimit) : now + MAX_AGE_MS;
  const payload: StoredDraft = { savedAt: now, expiresAt, fields: picked };
  try {
    store.setItem(teacherDraftKey(offerId), JSON.stringify(payload));
  } catch {
    /* sem espaço: o cadastro segue, só sem rascunho */
  }
}

/** Lê o rascunho válido; vencido ou corrompido é apagado e volta `null`. */
export function loadTeacherDraft(offerId: string, now = Date.now()): TeacherDraft | null {
  const store = storage();
  if (!store || !offerId) return null;
  const key = teacherDraftKey(offerId);
  let raw: string | null = null;
  try {
    raw = store.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft>;
    const expiresAt = Number(parsed.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) {
      store.removeItem(key);
      return null;
    }
    const fields = pickFields(parsed.fields);
    return hasDraftContent(fields) ? fields : null;
  } catch {
    store.removeItem(key);
    return null;
  }
}

export function clearTeacherDraft(offerId: string): void {
  const store = storage();
  if (!store || !offerId) return;
  try {
    store.removeItem(teacherDraftKey(offerId));
  } catch {
    /* nada a fazer */
  }
}

/** Campo do servidor (register-teacher `field`) → campo do formulário para o foco. */
export function formFieldForServerField(field: unknown): string | null {
  if (typeof field !== 'string') return null;
  if (field === 'providerIdentity') return 'companyName';
  if (field === 'password') return 'password';
  return (TEACHER_DRAFT_FIELDS as readonly string[]).includes(field) ? field : null;
}
