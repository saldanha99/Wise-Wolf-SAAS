/**
 * Link opcional da sala no cadastro do professor. A função register-teacher só
 * aceita https://; quem cola "meet.google.com/abc-defg-hij" levava recusa do
 * cadastro inteiro. Sem esquema, completamos com https://. Vazio continua vazio.
 */
export function normalizeMeetLink(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice(7)}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  const bare = trimmed.replace(/^\/+/, '');
  // Texto sem domínio ("nenhum", "depois") não é link: o servidor ignora o campo.
  if (/\s/.test(bare) || !/^[^/]+\.[^/]+/.test(bare)) return trimmed;
  return `https://${bare}`;
}
