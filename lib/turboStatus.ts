// Status do Turbo que o servidor NÃO conseguiu calcular para quem pergunta
// (sem permissão, professor inválido, data inválida ou resposta vazia). Nesses
// casos a tela não pode dizer "bloqueado" nem "0 dias sem falta": de 26/08 a
// 01/12/2026 todo professor via isso porque o servidor respondia `sem_permissao`.
const UNKNOWN_BLOCKERS = new Set(['sem_permissao', 'professor_invalido', 'data_invalida']);

export function isTurboStatusUnknown(turbo: unknown): boolean {
  if (!turbo || typeof turbo !== 'object') return true;
  const t = turbo as Record<string, unknown>;
  if (t.status === 'UNKNOWN') return true;
  if (typeof t.blocked_by === 'string' && UNKNOWN_BLOCKERS.has(t.blocked_by)) return true;
  // Status real sempre traz a ofensiva; sem ela não há o que mostrar.
  return t.days_clean == null && t.streak_days == null;
}

export const TURBO_UNKNOWN_TEXT =
  'Não conseguimos carregar o seu Turbo agora. Os dias sem falta e a situação do Turbo aparecem aqui assim que a consulta voltar. Isso não muda o seu pagamento.';
