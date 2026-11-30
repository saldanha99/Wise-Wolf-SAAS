// Janela de datas da sincronização do extrato (regra pura, com teste).
export type StatementEntry = {
  id?: string;
  value?: number;
  balance?: number;
  type?: string;
  date?: string;
  description?: string;
  paymentId?: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FLOOR = "2026-01-01";

function saoPauloDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function planStatementWindow(input: {
  requestedStart: string | null;
  requestedEnd: string | null;
  cursorStart: string;
  today: Date;
}): { start: string; end: string } {
  const today = saoPauloDate(input.today);
  let start = input.requestedStart && DATE.test(input.requestedStart)
    ? input.requestedStart
    : DATE.test(input.cursorStart)
    ? input.cursorStart
    : FLOOR;
  if (start < FLOOR) start = FLOOR;
  let end = input.requestedEnd && DATE.test(input.requestedEnd)
    ? input.requestedEnd
    : today;
  if (end > today) end = today;
  if (start > end) start = end;
  return { start, end };
}

// Fatias de um mês civil dentro da janela (o Asaas responde devagar a janelas longas).
export function splitByMonth(
  start: string,
  end: string,
): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  let cur = start;
  while (cur <= end) {
    const [y, m] = cur.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const sliceEnd = last < end ? last : end;
    out.push({ start: cur, end: sliceEnd });
    cur = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  }
  return out;
}
