// Relatório de presença do Meet (recurso do Google Workspace Business Plus).
//
// O Google gera, depois de cada reunião da sala da escola, uma planilha com
// nome, e-mail, horário de entrada, horário de saída e duração de cada
// participante, e a guarda no Drive do organizador. É o recurso que o próprio
// Google oferece para controle de presença — a integração NÃO coleta
// participantes pela API do Meet, que o Google diz não ser destinada a
// acompanhamento de desempenho.
//
// Aqui fica só o que é puro (sem rede): ler a planilha exportada em CSV,
// reconhecer as colunas em português ou inglês e resumir professor × aluno.
// O que o resumo vira (aviso na Central de Qualidade, nunca desconto) é
// decidido no banco, comparando com o lançamento da aula.

export type AttendanceRow = {
  name: string;
  email: string | null;
  /**
   * E-mail mascarado pelo Google no relatório de quem é de fora do Workspace
   * da escola ("dani*********@***.com"): mantém as 4 primeiras letras, o
   * tamanho do nome e o fim do domínio. Desde pelo menos 24/11/2026 TODOS os
   * professores e alunos vêm assim, e o professor nunca era reconhecido.
   */
  maskedEmail?: string | null;
  joinedAt: string | null;
  leftAt: string | null;
  durationSeconds: number | null;
};

// OTHER_TEACHER: conta de quem passou esta aula adiante (cobertura, reposição
// com outro professor). Entra na sala sem ser "o professor" da aula — e sem
// virar minutos do aluno (20260928110000).
export type ParticipantRole =
  | "TEACHER"
  | "ORGANIZER"
  | "STUDENT"
  | "OTHER_TEACHER";

export type AttendanceSummary = {
  teacherFirstJoinAt: string | null;
  teacherSeconds: number;
  studentFirstJoinAt: string | null;
  studentSeconds: number;
  participants: Array<AttendanceRow & { role: ParticipantRole }>;
};

/** CSV do Drive (RFC 4180): vírgula, aspas duplas, quebra de linha dentro de aspas. */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let field = "", row: string[] = [], quoted = false;
  const textInput = input.replace(/^﻿/, "");
  for (let i = 0; i < textInput.length; i++) {
    const char = textInput[i];
    if (quoted) {
      if (char === '"' && textInput[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && textInput[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((cell) => cell.trim()));
}

const fold = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

type Columns = {
  firstName: number;
  lastName: number;
  name: number;
  email: number;
  joined: number;
  exited: number;
  duration: number;
};

const HEADER_PATTERNS: Record<keyof Columns, RegExp[]> = {
  firstName: [/^first name$/, /^nome$/, /^primeiro nome$/],
  lastName: [/^last name$/, /^sobrenome$/, /^ultimo nome$/],
  name: [/^name$/, /^participant$/, /^participante$/, /^nome completo$/],
  // "Enviar e-mail": cabeçalho real do relatório em português (01/12/2026);
  // sem ele a coluna de e-mail nunca era lida.
  email: [
    /^e-?mail$/,
    /^endereco de e-?mail$/,
    /^email address$/,
    /^enviar e-?mail$/,
    /^send e-?mail$/,
  ],
  joined: [/joined/, /entrou/, /entrada/, /^join time$/],
  exited: [/exited/, /left/, /^saiu/, /saida/, /^leave time$/],
  duration: [/duration/, /duracao/, /tempo/],
};

/** Acha a linha de cabeçalho: a planilha pode ter linhas de título antes dela. */
export function findHeader(
  rows: string[][],
): { index: number; columns: Columns } | null {
  for (let index = 0; index < Math.min(rows.length, 15); index++) {
    const cells = rows[index].map(fold);
    const columns: Columns = {
      firstName: -1,
      lastName: -1,
      name: -1,
      email: -1,
      joined: -1,
      exited: -1,
      duration: -1,
    };
    cells.forEach((cell, position) => {
      for (const key of Object.keys(HEADER_PATTERNS) as (keyof Columns)[]) {
        if (
          columns[key] === -1 &&
          HEADER_PATTERNS[key].some((re) => re.test(cell))
        ) {
          columns[key] = position;
          break;
        }
      }
    });
    const hasName = columns.name >= 0 || columns.firstName >= 0;
    const hasTime = columns.joined >= 0 || columns.duration >= 0;
    if (hasName && hasTime) return { index, columns };
  }
  return null;
}

/** "1 h 5 min", "35 min", "35 min 12 s", "00:35:12", "35:12", "2100 s", "1h05". */
export function parseDuration(value: string): number | null {
  const raw = fold(value);
  if (!raw) return null;
  const clock = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (clock) {
    const [, a, b, c] = clock;
    // "0:35" pode ser h:mm ou m:ss — ambíguo; quem decide é entrada × saída.
    if (c === undefined) return null;
    return Number(a) * 3600 + Number(b) * 60 + Number(c);
  }
  let seconds = 0, matched = false;
  const units: [RegExp, number][] = [
    [/(\d+)\s*(h|hr|hrs|hora|horas|hour|hours)\b/, 3600],
    [/(\d+)\s*(min|mins|minuto|minutos|minute|minutes|m)\b/, 60],
    [/(\d+)\s*(s|seg|segundo|segundos|sec|secs|second|seconds)\b/, 1],
  ];
  for (const [re, factor] of units) {
    const found = raw.match(re);
    if (found) {
      seconds += Number(found[1]) * factor;
      matched = true;
    }
  }
  const compact = raw.match(/^(\d+)h(\d{1,2})$/);
  if (!matched && compact) {
    return Number(compact[1]) * 3600 + Number(compact[2]) * 60;
  }
  return matched ? seconds : null;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  fev: 2,
  feb: 2,
  mar: 3,
  abr: 4,
  apr: 4,
  mai: 5,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  aug: 8,
  set: 9,
  sep: 9,
  out: 10,
  oct: 10,
  nov: 11,
  dez: 12,
  dec: 12,
};

/**
 * Horário da planilha → ISO UTC. A planilha usa o fuso da conta organizadora
 * (a escola: America/Sao_Paulo, UTC-3 sem horário de verão). Horário sem data
 * usa a data (local) do início da reunião.
 */
export function parseTimeOnDate(
  value: string,
  conferenceStartIso: string,
  offsetMinutes = -180,
): string | null {
  const raw = fold(value).replace(/\s+/g, " ");
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}/.test(raw)) {
    const parsed = Date.parse(value.trim());
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  const start = Date.parse(conferenceStartIso);
  if (!Number.isFinite(start)) return null;
  const local = new Date(start + offsetMinutes * 60000);
  let year = local.getUTCFullYear(),
    month = local.getUTCMonth() + 1,
    day = local.getUTCDate();

  const dmy = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const ymd = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  const named = raw.match(/([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/) ||
    raw.match(/(\d{1,2}) de ([a-z]{3})[a-z]*\.? de (\d{4})/);
  if (dmy) {
    [day, month, year] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  } else if (ymd) {
    [year, month, day] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  } else if (named) {
    const isEnglish = /^[a-z]/.test(named[1]);
    const monthName = isEnglish ? named[1] : named[2];
    if (MONTHS[monthName]) {
      month = MONTHS[monthName];
      day = Number(isEnglish ? named[2] : named[1]);
      year = Number(named[3]);
    }
  }

  const clock = raw.match(
    /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.? ?m\.?|p\.? ?m\.?)?/,
  );
  if (!clock) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2]), second = Number(clock[3] || 0);
  const meridiem = clock[4]?.replace(/[^ap]/g, "");
  if (meridiem === "p" && hour < 12) hour += 12;
  if (meridiem === "a" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const utc = Date.UTC(year, month - 1, day, hour, minute, second) -
    offsetMinutes * 60000;
  return Number.isFinite(utc) ? new Date(utc).toISOString() : null;
}

export function parseAttendanceReport(
  csv: string,
  conferenceStartIso: string,
): { rows: AttendanceRow[] } | {
  error: "attendance_header_not_found" | "attendance_rows_empty";
} {
  const table = parseCsv(csv);
  const header = findHeader(table);
  if (!header) return { error: "attendance_header_not_found" };
  const { columns } = header;
  const cell = (row: string[], position: number) =>
    position >= 0 && position < row.length ? row[position] : "";
  const rows: AttendanceRow[] = [];
  for (const row of table.slice(header.index + 1)) {
    if (!row.some((value) => value)) continue;
    const name = columns.name >= 0
      ? cell(row, columns.name)
      : [cell(row, columns.firstName), cell(row, columns.lastName)].filter(
        Boolean,
      ).join(" ");
    const emailCell = cell(row, columns.email).toLowerCase();
    const joinedAt = parseTimeOnDate(
      cell(row, columns.joined),
      conferenceStartIso,
    );
    const leftAt = parseTimeOnDate(
      cell(row, columns.exited),
      conferenceStartIso,
    );
    let durationSeconds = parseDuration(cell(row, columns.duration));
    if (durationSeconds === null && joinedAt && leftAt) {
      durationSeconds = Math.max(
        0,
        Math.round((Date.parse(leftAt) - Date.parse(joinedAt)) / 1000),
      );
    }
    if (!name && !emailCell) continue;
    rows.push({
      name: name.slice(0, 200),
      email: /^[^\s@*]+@[^\s@*]+\.[^\s@*]+$/.test(emailCell)
        ? emailCell.slice(0, 254)
        : null,
      maskedEmail: isMaskedEmail(emailCell) ? emailCell.slice(0, 254) : null,
      joinedAt,
      leftAt,
      durationSeconds,
    });
  }
  return rows.length ? { rows } : { error: "attendance_rows_empty" };
}

/**
 * Queda e reentrada: quando todos saem e alguém volta, o Google abre outra
 * conferência na MESMA sala e gera outro relatório. Junta as linhas da mesma
 * pessoa (e-mail; sem e-mail, o nome): primeira entrada, última saída e a SOMA
 * das durações — sem isso o aluno que caiu e voltou aparecia com só o tempo de
 * um dos pedaços.
 */
export function mergeAttendanceRows(rows: AttendanceRow[]): AttendanceRow[] {
  const merged = new Map<string, AttendanceRow>();
  const minIso = (a: string | null, b: string | null) =>
    !a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b;
  const maxIso = (a: string | null, b: string | null) =>
    !a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b;
  for (const row of rows) {
    const key = row.email
      ? `email:${row.email.toLowerCase()}`
      : row.maskedEmail
      ? `masked:${row.maskedEmail.toLowerCase()}|${
        fold(row.name).replace(/\s+/g, " ")
      }`
      : `name:${fold(row.name).replace(/\s+/g, " ")}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...row });
      continue;
    }
    merged.set(key, {
      name: current.name || row.name,
      email: current.email || row.email,
      maskedEmail: current.maskedEmail || row.maskedEmail || null,
      joinedAt: minIso(current.joinedAt, row.joinedAt),
      leftAt: maxIso(current.leftAt, row.leftAt),
      durationSeconds:
        current.durationSeconds === null && row.durationSeconds === null
          ? null
          : (current.durationSeconds || 0) + (row.durationSeconds || 0),
    });
  }
  return [...merged.values()];
}

export type AttendanceSource = {
  id: string;
  name: string;
  csv: string;
  createdTime?: string;
};

/**
 * As planilhas da mesma sala viram UM registro de presença: linhas juntadas
 * por pessoa (mergeAttendanceRows), CSVs guardados em sequência (ordem de
 * criação) e a lista de ids para rastrear de onde veio cada pedaço. Planilha
 * ilegível não derruba as outras; só se nenhuma for lida o erro fica gravado.
 */
export function combineAttendanceReports(
  reports: AttendanceSource[],
  conferenceStartIso: string,
): {
  documentId: string;
  documentName: string;
  documentIds: string[];
  sourceCsv: string;
  rows: AttendanceRow[];
  parseError: "attendance_header_not_found" | "attendance_rows_empty" | null;
} {
  if (!reports.length) throw new Error("attendance_reports_required");
  const ordered = [...reports].sort((a, b) =>
    (Date.parse(a.createdTime || "") || 0) -
    (Date.parse(b.createdTime || "") || 0)
  );
  const rows: AttendanceRow[] = [];
  let parseError:
    | "attendance_header_not_found"
    | "attendance_rows_empty"
    | null = null;
  let parsedAny = false;
  for (const report of ordered) {
    const parsed = parseAttendanceReport(report.csv, conferenceStartIso);
    if ("error" in parsed) {
      parseError = parseError || parsed.error;
      continue;
    }
    parsedAny = true;
    rows.push(...parsed.rows);
  }
  return {
    documentId: ordered[0].id,
    documentName: ordered.map((report) => report.name).join(" + ").slice(
      0,
      300,
    ),
    documentIds: ordered.map((report) => report.id),
    sourceCsv: ordered.map((report) => report.csv).join("\n\n"),
    rows: parsedAny ? mergeAttendanceRows(rows) : [],
    parseError: parsedAny ? null : parseError,
  };
}

/** E-mails da identidade do professor, normalizados (vazio e repetido saem). */
const emailList = (value: string | string[] | null | undefined): string[] => [
  ...new Set(
    (Array.isArray(value) ? value : value ? [value] : [])
      .map((email) => String(email || "").trim().toLowerCase())
      .filter(Boolean),
  ),
];

/**
 * Contas que o relatório reconhece, vindas do banco (`session_state.attendance_identity`,
 * migration 20260928110000): `teacher_emails` = a conta confirmada de quem DÁ a
 * aula e a coanfitriã da sala quando ela é dele; `other_teacher_emails` = as de
 * quem passou a aula adiante. Numa aula coberta, a titular que entra na sala
 * não "deu" a aula da substituta — e a sala pode seguir com ela de coanfitriã
 * quando a cobertura chega depois da aula. Banco anterior (sem o campo): a
 * regra da onda 1, conta confirmada do professor da sessão + coanfitriã.
 */
export function attendanceIdentity(detail: {
  attendance_identity?: unknown;
  teacher_google_email?: string | null;
  room?: { cohost_email?: string | null } | null;
}): { teacherEmails: string[]; otherTeacherEmails: string[] } {
  const identity = detail.attendance_identity;
  if (
    identity && typeof identity === "object" && !Array.isArray(identity) &&
    Array.isArray((identity as Record<string, unknown>).teacher_emails)
  ) {
    const record = identity as Record<string, unknown>;
    const teacherEmails = emailList(
      (record.teacher_emails as unknown[]).map((email) => String(email ?? "")),
    );
    const others = Array.isArray(record.other_teacher_emails)
      ? (record.other_teacher_emails as unknown[]).map((email) =>
        String(email ?? "")
      )
      : [];
    return {
      teacherEmails,
      otherTeacherEmails: emailList(others).filter((email) =>
        !teacherEmails.includes(email)
      ),
    };
  }
  return {
    teacherEmails: emailList([
      detail.teacher_google_email || "",
      detail.room?.cohost_email || "",
    ]),
    otherTeacherEmails: [],
  };
}

/**
 * Quem é quem numa sala exclusiva da aula: o organizador é a conta da escola,
 * o professor é a conta Google que ELE confirmou por login (a coanfitriã da
 * sala; o e-mail do cadastro não conta), quem passou a aula adiante é "outro
 * professor" (não conta nem como professor nem como aluno), e qualquer outra
 * pessoa é o aluno (ou o responsável, na aula de criança). Participante sem
 * e-mail nunca é o professor: antes o nome servia de reserva, e qualquer
 * convidado que digitasse o nome do professor "estava" na aula por ele.
 */
export function summarizeAttendance(
  rows: AttendanceRow[],
  identity: {
    teacherEmails: string[];
    organizerEmail: string | null;
    otherTeacherEmails?: string[];
  },
): AttendanceSummary {
  const teacherEmails = new Set(emailList(identity.teacherEmails));
  const otherTeacherEmails = new Set(emailList(identity.otherTeacherEmails));
  const organizerEmail = identity.organizerEmail?.toLowerCase() || null;
  // E-mail mascarado só vale quando UMA única pessoa da planilha casa com a
  // conta: duas linhas com o mesmo começo, tamanho e domínio ficam como aluno.
  const maskedOwner = (candidates: string[]): Map<number, true> => {
    const hits = new Map<number, true>();
    if (!candidates.length) return hits;
    const matching = rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) =>
        !row.email && row.maskedEmail &&
        candidates.some((email) => maskedEmailMatches(row.maskedEmail!, email))
      );
    if (matching.length === 1) hits.set(matching[0].index, true);
    return hits;
  };
  const maskedTeacher = maskedOwner([...teacherEmails]);
  const maskedOrganizer = maskedOwner(organizerEmail ? [organizerEmail] : []);
  const maskedOther = maskedOwner([...otherTeacherEmails]);
  const participants = rows.map((row, index) => {
    let role: ParticipantRole = "STUDENT";
    const email = row.email?.toLowerCase() || null;
    if (email && organizerEmail && email === organizerEmail) {
      role = "ORGANIZER";
    } else if (email && teacherEmails.has(email)) {
      role = "TEACHER";
    } else if (email && otherTeacherEmails.has(email)) {
      role = "OTHER_TEACHER";
    } else if (!email && maskedOrganizer.has(index)) {
      role = "ORGANIZER";
    } else if (!email && maskedTeacher.has(index)) {
      role = "TEACHER";
    } else if (!email && maskedOther.has(index)) {
      role = "OTHER_TEACHER";
    }
    return { ...row, role };
  });
  const earliest = (list: typeof participants) =>
    list.map((p) => p.joinedAt).filter((v): v is string => !!v).sort()[0] ||
    null;
  const total = (list: typeof participants) =>
    list.reduce((sum, p) => sum + (p.durationSeconds || 0), 0);
  const teacher = participants.filter((p) => p.role === "TEACHER");
  const student = participants.filter((p) => p.role === "STUDENT");
  return {
    teacherFirstJoinAt: earliest(teacher),
    teacherSeconds: total(teacher),
    studentFirstJoinAt: earliest(student),
    studentSeconds: total(student),
    participants,
  };
}

/**
 * O que a avaliação de presença manda ao banco (`attendance_evaluate`). A
 * conferência ainda aberta vai junto: o extrato de pontualidade do professor
 * (migration 20260928120000) não mede aula em andamento — sem isso ela viraria
 * "relatório não encontrado" até a rodada seguinte. Banco anterior ignora o campo.
 */
export function attendanceEvaluationPayload(
  conferences: Array<{ endTime?: string | null }>,
  reportFound: boolean,
): {
  conference_count: number;
  report_found: boolean;
  conference_open: boolean;
} {
  return {
    conference_count: conferences.length,
    report_found: reportFound,
    conference_open: conferences.some((conference) => !conference.endTime),
  };
}

const MEETING_CODE = /[a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4}/gi;

/**
 * O nome traz o código de OUTRA sala? O relatório real se chama "Relatório de
 * participação em <código> (...)": com código diferente, é a planilha de outra
 * aula — muitas vezes a anterior do mesmo professor, que cita o mesmo e-mail.
 */
export const namesOtherMeeting = (
  name: string,
  meetingCode: string | null,
): boolean =>
  (name.match(MEETING_CODE) || []).some((found) =>
    found.toLowerCase() !== (meetingCode || "").toLowerCase()
  );

/**
 * Planilha da reunião certa: nome com o código da sala; senão, a que cita a
 * conta Google confirmada do professor.
 */
export function pickAttendanceReport<T extends { name: string; csv?: string }>(
  candidates: T[],
  meetingCode: string | null,
  teacherEmails: string | string[] | null,
): T | null {
  const code = meetingCode?.toLowerCase() || "";
  if (code) {
    const byName = candidates.filter((c) =>
      c.name.toLowerCase().includes(code)
    );
    if (byName.length === 1) return byName[0];
    // Plano B nunca escolhe planilha com código de outra sala.
    candidates = candidates.filter((c) => !namesOtherMeeting(c.name, code));
  }
  const emails = emailList(teacherEmails);
  if (emails.length) {
    const byTeacher = candidates.filter((c) => {
      const csv = (c.csv || "").toLowerCase();
      return emails.some((email) =>
        csv.includes(email) || csvHasMaskedEmail(csv, email)
      );
    });
    if (byTeacher.length === 1) return byTeacher[0];
  }
  return null;
}

/**
 * Todas as planilhas da sala: uma por conferência (queda e reentrada geram mais
 * de uma, todas com o mesmo código no nome). Sem nenhuma pelo código, cai no
 * plano B de uma planilha só (a que cita o professor), como antes.
 */
export function pickAttendanceReports<
  T extends { name: string; csv?: string },
>(
  candidates: T[],
  meetingCode: string | null,
  teacherEmails: string | string[] | null,
): T[] {
  const code = meetingCode?.toLowerCase() || "";
  if (code) {
    const byName = candidates.filter((c) =>
      c.name.toLowerCase().includes(code)
    );
    if (byName.length) return byName;
  }
  const single = pickAttendanceReport(candidates, meetingCode, teacherEmails);
  return single ? [single] : [];
}

/**
 * Nome de relatório de presença do Meet ("Relatório de participação em
 * abc-defg-hij (...)", medido em 26/09/2026; em inglês "attendance"/"participant").
 * O plano B (procurar o e-mail do professor dentro da planilha) só abre planilhas
 * com esse nome — com drive.readonly, qualquer planilha da escola criada na
 * janela da aula seria candidata.
 */
export const looksLikeAttendanceReport = (name: string): boolean =>
  /particip|attendance|presen[cç]a/i.test(name);

export const meetingCodeFromUri = (
  uri: string | null | undefined,
): string | null => {
  const match = String(uri || "").match(
    /meet\.google\.com\/([a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4})/i,
  );
  return match ? match[1].toLowerCase() : null;
};

/** "dani*********@***.com": começo visível, asteriscos, domínio mascarado. */
export function isMaskedEmail(value: string): boolean {
  return /^[^\s@*]{1,8}\*+@\*+(\.[a-z0-9-]+)+$/i.test(value.trim());
}

/**
 * O e-mail mascarado do relatório é desta conta? Mesmo começo, mesmo tamanho
 * do nome (cada letra escondida vira um *) e mesmo fim de domínio (".com",
 * ".com.br"). Não identifica sozinho: quem chama exige um único candidato.
 */
export function maskedEmailMatches(masked: string, email: string): boolean {
  const m = masked.trim().toLowerCase();
  const e = email.trim().toLowerCase();
  if (!isMaskedEmail(m)) return false;
  const [maskedLocal, maskedDomain] = m.split("@");
  const [local, domain] = e.split("@");
  if (!local || !domain) return false;
  const visible = maskedLocal.replace(/\*+$/, "");
  if (maskedLocal.length !== local.length) return false;
  if (!local.startsWith(visible)) return false;
  const suffix = maskedDomain.replace(/^\*+/, "");
  return suffix.length > 1 && domain.endsWith(suffix);
}

/** A planilha cita esta conta mascarada (mesmo começo, tamanho e domínio)? */
export function csvHasMaskedEmail(csv: string, email: string): boolean {
  const found =
    csv.toLowerCase().match(/[^\s,;"@*]{1,8}\*+@\*+(?:\.[a-z0-9-]+)+/g) || [];
  return found.some((masked) => maskedEmailMatches(masked, email));
}
