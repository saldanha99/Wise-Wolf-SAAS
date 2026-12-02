/**
 * O cadastro do professor conserta sozinho o que dá para consertar e só recusa
 * o que é inválido de verdade (pedido do Vinícius em 01/12/2026, caso Márcia).
 * Funções puras: devolvem o valor normalizado ou `null` quando não há o que
 * salvar; quem chama decide se `null` é recusa.
 */

/** Link opcional da sala. Nunca barra o cadastro (caso Márcia, 02/12/2026: o
 * campo é opcional e um texto colado junto do link recusava tudo no último
 * passo, depois do contrato). Acha o primeiro link http(s) no texto ("Link:
 * https://meet…", link com espaço no fim); sem esquema ganha https://; http
 * vira https. O que não for link https com domínio (texto solto, mailto:,
 * javascript:, usuário e senha no link) é ignorado: o campo fica em branco. */
export function normalizeMeetingLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let candidate: string | null = null;
  const embedded = /https?:\/\/[^\s<>"'`]+/i.exec(trimmed);
  if (embedded) {
    candidate = embedded[0].replace(/[).,;:!?\]}]+$/, "");
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    const bare = trimmed.replace(/^\/+/, "");
    if (/\s/.test(bare) || !/^[^/]+\.[^/]+/.test(bare)) return null;
    candidate = bare;
  }
  if (!candidate) return null;
  if (/^http:\/\//i.test(candidate)) candidate = candidate.slice(7);
  else if (/^https:\/\//i.test(candidate)) candidate = candidate.slice(8);
  try {
    const url = new URL(`https://${candidate}`);
    if (url.username || url.password || !url.hostname.includes(".")) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Só os dígitos do CPF (aceita pontos, traço, barra e espaços). */
export function cpfDigits(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  // Só pontuação sai: letra no meio é erro de digitação, não formatação.
  const digits = value.replace(/[.\-\/\s]/g, "");
  return /^\d{11}$/.test(digits) ? digits : null;
}

/** Data de nascimento em AAAA-MM-DD; aceita também DD/MM/AAAA e DD-MM-AAAA. */
export function isoBirthDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  let iso: string | null = null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const brMatch = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(trimmed);
  if (isoMatch) iso = trimmed;
  else if (brMatch) {
    iso = `${brMatch[3]}-${brMatch[2].padStart(2, "0")}-${
      brMatch[1].padStart(2, "0")
    }`;
  }
  if (!iso) return null;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== iso ||
    parsed >= new Date() ||
    parsed.getUTCFullYear() < 1900
  ) return null;
  return iso;
}

/** Espaços repetidos viram um só (nome, endereço, razão social). */
export function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
