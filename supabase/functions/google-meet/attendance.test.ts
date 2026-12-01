/// <reference lib="deno.ns" />
import {
  attendanceEvaluationPayload,
  attendanceIdentity,
  combineAttendanceReports,
  csvHasMaskedEmail,
  findHeader,
  isMaskedEmail,
  looksLikeAttendanceReport,
  maskedEmailMatches,
  meetingCodeFromUri,
  mergeAttendanceRows,
  namesOtherMeeting,
  parseAttendanceReport,
  parseCsv,
  parseDuration,
  parseTimeOnDate,
  pickAttendanceReport,
  pickAttendanceReports,
  summarizeAttendance,
} from "./attendance.ts";

function assertEquals(actual: unknown, expected: unknown, message = "") {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${message}\n  esperado: ${e}\n  recebido: ${a}`);
  }
}

// Aula das 10:00 (BRT) = 13:00Z.
const START = "2026-09-26T13:00:00.000Z";

Deno.test("CSV com aspas, vírgula e quebra de linha dentro do campo", () => {
  assertEquals(
    parseCsv('﻿Nome,"Sobre, nome"\r\n"Ana ""A""",Silva\n'),
    [["Nome", "Sobre, nome"], ['Ana "A"', "Silva"]],
  );
});

Deno.test("acha o cabeçalho em português ou inglês, mesmo depois de linhas de título", () => {
  const pt = findHeader([
    ["Relatório de participação"],
    ["Código da reunião: abc-defg-hij"],
    [
      "Nome",
      "Sobrenome",
      "E-mail",
      "Duração",
      "Horário de entrada",
      "Horário de saída",
    ],
  ]);
  assertEquals(pt?.index, 2);
  assertEquals(pt?.columns.email, 2);
  assertEquals(pt?.columns.joined, 4);
  const en = findHeader([[
    "First name",
    "Last name",
    "Email",
    "Duration",
    "Time joined",
    "Time exited",
  ]]);
  assertEquals(en?.columns.exited, 5);
  assertEquals(findHeader([["Qualquer", "Coisa"]]), null);
});

Deno.test("duração em formatos do Google e ambígua vira nula", () => {
  assertEquals(parseDuration("35 min"), 2100);
  assertEquals(parseDuration("1 hr 5 min"), 3900);
  assertEquals(parseDuration("1 hora 2 minutos"), 3720);
  assertEquals(parseDuration("35 min 12 s"), 2112);
  assertEquals(parseDuration("00:35:12"), 2112);
  assertEquals(parseDuration("0:35"), null);
  assertEquals(parseDuration(""), null);
});

Deno.test("horário vira UTC no fuso da escola", () => {
  assertEquals(parseTimeOnDate("10:02", START), "2026-09-26T13:02:00.000Z");
  assertEquals(
    parseTimeOnDate("10:02:30 AM", START),
    "2026-09-26T13:02:30.000Z",
  );
  assertEquals(parseTimeOnDate("1:15 PM", START), "2026-09-26T16:15:00.000Z");
  assertEquals(
    parseTimeOnDate("26/09/2026 10:05", START),
    "2026-09-26T13:05:00.000Z",
  );
  assertEquals(
    parseTimeOnDate("Sep 26, 2026, 10:07:00 AM", START),
    "2026-09-26T13:07:00.000Z",
  );
  assertEquals(
    parseTimeOnDate("26 de set. de 2026 10:08", START),
    "2026-09-26T13:08:00.000Z",
  );
  assertEquals(
    parseTimeOnDate("2026-09-26T13:09:00Z", START),
    "2026-09-26T13:09:00.000Z",
  );
  assertEquals(parseTimeOnDate("", START), null);
  assertEquals(parseTimeOnDate("sem hora", START), null);
});

const REPORT = [
  "Relatório de participação",
  "Nome,Sobrenome,E-mail,Duração,Horário de entrada,Horário de saída",
  "Professora,Fixture,prof.fixture@example.com,28 min,10:04,10:32",
  "Aluno,Fixture,,25 min,10:06,10:31",
  "Wise,Wolf,escola@example.com,2 min,09:58,10:00",
].join("\n");

Deno.test("lê a planilha e separa professor, aluno e organizador", () => {
  const parsed = parseAttendanceReport(REPORT, START);
  if ("error" in parsed) throw new Error(parsed.error);
  assertEquals(parsed.rows.length, 3);
  assertEquals(parsed.rows[1].email, null);
  const summary = summarizeAttendance(parsed.rows, {
    teacherEmails: ["Prof.Fixture@example.com"],
    organizerEmail: "escola@example.com",
  });
  assertEquals(summary.participants.map((p) => p.role), [
    "TEACHER",
    "STUDENT",
    "ORGANIZER",
  ]);
  assertEquals(summary.teacherFirstJoinAt, "2026-09-26T13:04:00.000Z");
  assertEquals(summary.teacherSeconds, 1680);
  assertEquals(summary.studentFirstJoinAt, "2026-09-26T13:06:00.000Z");
  assertEquals(summary.studentSeconds, 1500);
});

Deno.test("professor só é reconhecido pela conta Google confirmada, nunca pelo nome", () => {
  const rows = [
    {
      // Convidado sem conta Google que digitou o nome da professora.
      name: "Professora Maria Fixture",
      email: null,
      joinedAt: START,
      leftAt: null,
      durationSeconds: 1800,
    },
    {
      // A conta pessoal que ela confirmou por login (coanfitriã da sala).
      name: "Maria F.",
      email: "maria.pessoal@example.com",
      joinedAt: START,
      leftAt: null,
      durationSeconds: 1500,
    },
  ];
  const summary = summarizeAttendance(rows, {
    teacherEmails: ["Maria.Pessoal@example.com", "maria.pessoal@example.com"],
    organizerEmail: null,
  });
  assertEquals(summary.participants.map((p) => p.role), ["STUDENT", "TEACHER"]);
  assertEquals(summary.teacherSeconds, 1500);
  // Sem conta confirmada, ninguém vira professor por semelhança de nome.
  const semIdentidade = summarizeAttendance(rows, {
    teacherEmails: [],
    organizerEmail: null,
  });
  assertEquals(semIdentidade.teacherSeconds, 0);
});

// ===== A sala acompanha a troca de professor (20260928110000) ================

Deno.test("aula coberta: a substituta é a professora; a titular que entra é 'outro professor', não aluno", () => {
  // O que session_state devolve depois da troca: a conta confirmada da
  // substituta é a professora; a da titular (que passou a aula adiante) não.
  const identity = attendanceIdentity({
    attendance_identity: {
      teacher_emails: ["Substituta@Example.com"],
      other_teacher_emails: ["titular@example.com"],
    },
    teacher_google_email: "substituta@example.com",
    // A sala ainda tinha a titular de coanfitriã (cobertura atestada depois).
    room: { cohost_email: "titular@example.com" },
  });
  assertEquals(identity, {
    teacherEmails: ["substituta@example.com"],
    otherTeacherEmails: ["titular@example.com"],
  });
  const rows = [
    {
      name: "Titular",
      email: "titular@example.com",
      joinedAt: START,
      leftAt: null,
      durationSeconds: 300,
    },
    {
      name: "Substituta",
      email: "substituta@example.com",
      joinedAt: "2026-09-26T13:02:00.000Z",
      leftAt: null,
      durationSeconds: 1680,
    },
    {
      name: "Aluno",
      email: "aluno@example.com",
      joinedAt: "2026-09-26T13:03:00.000Z",
      leftAt: null,
      durationSeconds: 1620,
    },
  ];
  const summary = summarizeAttendance(rows, {
    ...identity,
    organizerEmail: "escola@example.com",
  });
  assertEquals(summary.participants.map((p) => p.role), [
    "OTHER_TEACHER",
    "TEACHER",
    "STUDENT",
  ]);
  // A titular não vira "professor na sala" nem minutos do aluno.
  assertEquals(summary.teacherSeconds, 1680);
  assertEquals(summary.teacherFirstJoinAt, "2026-09-26T13:02:00.000Z");
  assertEquals(summary.studentSeconds, 1620);
  assertEquals(summary.studentFirstJoinAt, "2026-09-26T13:03:00.000Z");
});

Deno.test("identidade da presença: banco anterior (sem o campo) segue a regra da onda 1; lista estranha não vira professor", () => {
  assertEquals(
    attendanceIdentity({
      teacher_google_email: "Prof@Example.com",
      room: { cohost_email: "prof.antiga@example.com" },
    }),
    {
      teacherEmails: ["prof@example.com", "prof.antiga@example.com"],
      otherTeacherEmails: [],
    },
  );
  // O campo do banco manda: sem conta de professor, ninguém é o professor —
  // nem a coanfitriã que era de outra pessoa.
  assertEquals(
    attendanceIdentity({
      attendance_identity: { teacher_emails: [], other_teacher_emails: [] },
      teacher_google_email: null,
      room: { cohost_email: "titular@example.com" },
    }),
    { teacherEmails: [], otherTeacherEmails: [] },
  );
  // Conta que aparece nas duas listas é da professora (a volta ao titular).
  assertEquals(
    attendanceIdentity({
      attendance_identity: {
        teacher_emails: ["titular@example.com"],
        other_teacher_emails: ["titular@example.com", "substituta@example.com"],
      },
    }),
    {
      teacherEmails: ["titular@example.com"],
      otherTeacherEmails: ["substituta@example.com"],
    },
  );
  // Forma inesperada: cai na regra antiga, sem inventar professor.
  assertEquals(
    attendanceIdentity({ attendance_identity: "x", room: null }),
    { teacherEmails: [], otherTeacherEmails: [] },
  );
});

Deno.test("duração ausente sai de entrada × saída; planilha sem cabeçalho é erro", () => {
  const parsed = parseAttendanceReport(
    "First name,Last name,Email,Time joined,Time exited\nAna,Fixture,,10:00,10:30",
    START,
  );
  if ("error" in parsed) throw new Error(parsed.error);
  assertEquals(parsed.rows[0].durationSeconds, 1800);
  assertEquals(parseAttendanceReport("a,b\n1,2", START), {
    error: "attendance_header_not_found",
  });
});

Deno.test("escolhe a planilha da sala certa entre aulas simultâneas", () => {
  const candidates = [
    {
      id: "1",
      name: "abc-defg-hij - Relatório de participação",
      csv: "prof.a@example.com",
    },
    {
      id: "2",
      name: "xyz-wxyz-klm - Relatório de participação",
      csv: "prof.b@example.com",
    },
  ];
  assertEquals(pickAttendanceReport(candidates, "xyz-wxyz-klm", null)?.id, "2");
  const noCode = [
    { id: "1", name: "Relatório", csv: "prof.a@example.com" },
    { id: "2", name: "Relatório", csv: "prof.b@example.com" },
  ];
  assertEquals(
    pickAttendanceReport(noCode, "abc-defg-hij", "PROF.B@example.com")?.id,
    "2",
  );
  assertEquals(pickAttendanceReport(noCode, null, null), null);
  // A conta confirmada e a coanfitriã gravada na sala valem as duas.
  assertEquals(
    pickAttendanceReport(noCode, null, ["", "prof.b@example.com"])?.id,
    "2",
  );
  assertEquals(
    pickAttendanceReport(noCode, null, [
      "prof.a@example.com",
      "prof.b@example.com",
    ]),
    null,
  );
  assertEquals(
    meetingCodeFromUri("https://meet.google.com/abc-defg-hij"),
    "abc-defg-hij",
  );
  assertEquals(meetingCodeFromUri(null), null);
});

Deno.test("plano B só abre planilha com nome de relatório de presença", () => {
  // Nome real medido em 26/09/2026 na conta central.
  assertEquals(
    looksLikeAttendanceReport(
      "Relatório de participação em fxj-hykv-jev (2026-09-26 14:41)",
    ),
    true,
  );
  assertEquals(looksLikeAttendanceReport("Attendance report - abc"), true);
  assertEquals(looksLikeAttendanceReport("Lista de presença"), true);
  assertEquals(
    looksLikeAttendanceReport("Controle financeiro setembro"),
    false,
  );
  assertEquals(looksLikeAttendanceReport("Folha dos professores"), false);
});

Deno.test("aulas seguidas do mesmo professor: plano B não pega o relatório da aula anterior", () => {
  // 14:00 na sala abc-defg-hij, 14:30 na fxj-hykv-jev; o relatório das 14:30
  // ainda não saiu e o das 14:00 cita o mesmo professor.
  const anterior = {
    id: "anterior",
    name: "Relatório de participação em abc-defg-hij (2026-09-26 14:00)",
    csv: "Nome,E-mail\nProf,prof@example.com\nAluno A,aluno.a@example.com",
  };
  assertEquals(
    pickAttendanceReport([anterior], "fxj-hykv-jev", "prof@example.com"),
    null,
  );
  // Quando o relatório certo chega, é ele.
  const certo = {
    id: "certo",
    name: "Relatório de participação em fxj-hykv-jev (2026-09-26 14:30)",
    csv: "Nome,E-mail\nProf,prof@example.com",
  };
  assertEquals(
    pickAttendanceReport([anterior, certo], "fxj-hykv-jev", "prof@example.com")
      ?.id,
    "certo",
  );
  assertEquals(namesOtherMeeting(anterior.name, "fxj-hykv-jev"), true);
  assertEquals(namesOtherMeeting(certo.name, "fxj-hykv-jev"), false);
  assertEquals(namesOtherMeeting("Relatório", "fxj-hykv-jev"), false);
});

// ---- Queda e reentrada: mais de um relatório da MESMA sala (20260926170000) ----
const HEADER =
  "Nome,Sobrenome,E-mail,Duração,Horário de entrada,Horário de saída";
const PRIMEIRA = [
  HEADER,
  "Professora,Fixture,prof.fixture@example.com,12 min,10:03,10:15",
  "Aluno,Fixture,,11 min,10:04,10:15",
].join("\n");
// Caiu às 10:15, todos saíram; voltaram às 10:17 (nova conferência, nova planilha).
const SEGUNDA = [
  HEADER,
  "Professora,Fixture,prof.fixture@example.com,15 min,10:17,10:32",
  "Aluno,Fixture,,14 min,10:18,10:32",
].join("\n");

Deno.test("junta as linhas da mesma pessoa: primeira entrada, última saída e soma do tempo", () => {
  const a = parseAttendanceReport(PRIMEIRA, START);
  const b = parseAttendanceReport(SEGUNDA, START);
  if ("error" in a || "error" in b) {
    throw new Error("planilha de teste inválida");
  }
  const merged = mergeAttendanceRows([...a.rows, ...b.rows]);
  assertEquals(merged.length, 2);
  assertEquals(merged[0].email, "prof.fixture@example.com");
  assertEquals(merged[0].joinedAt, "2026-09-26T13:03:00.000Z");
  assertEquals(merged[0].leftAt, "2026-09-26T13:32:00.000Z");
  assertEquals(merged[0].durationSeconds, 27 * 60);
  // Sem e-mail, o aluno é juntado pelo nome.
  assertEquals(merged[1].durationSeconds, 25 * 60);
  assertEquals(merged[1].joinedAt, "2026-09-26T13:04:00.000Z");
  const summary = summarizeAttendance(merged, {
    teacherEmails: ["prof.fixture@example.com"],
    organizerEmail: null,
  });
  assertEquals(summary.teacherSeconds, 27 * 60);
  assertEquals(summary.studentSeconds, 25 * 60);
});

Deno.test("duração ausente dos dois lados continua ausente", () => {
  const merged = mergeAttendanceRows([
    {
      name: "Ana",
      email: null,
      joinedAt: null,
      leftAt: null,
      durationSeconds: null,
    },
    {
      name: "ana ",
      email: null,
      joinedAt: START,
      leftAt: null,
      durationSeconds: null,
    },
  ]);
  assertEquals(merged.length, 1);
  assertEquals(merged[0].durationSeconds, null);
  assertEquals(merged[0].joinedAt, START);
});

Deno.test("todas as planilhas com o código da sala entram; sem código, o plano B pega uma só", () => {
  const code = "fxj-hykv-jev";
  const candidates = [
    {
      id: "a",
      name: `Relatório de participação em ${code} (2026-09-26 10:15)`,
    },
    {
      id: "b",
      name: `Relatório de participação em ${code} (2026-09-26 10:32)`,
    },
    {
      id: "c",
      name: "Relatório de participação em abc-defg-hij (2026-09-26 10:30)",
    },
  ];
  assertEquals(pickAttendanceReports(candidates, code, null).map((c) => c.id), [
    "a",
    "b",
  ]);
  // Antes, duas com o mesmo código faziam o plano B desistir e a presença sumia.
  assertEquals(pickAttendanceReport(candidates, code, null), null);
  const semCodigo = [
    { id: "x", name: "Relatório", csv: "prof@example.com" },
    { id: "y", name: "Relatório", csv: "outra@example.com" },
  ];
  assertEquals(
    pickAttendanceReports(semCodigo, code, "prof@example.com").map((c) => c.id),
    ["x"],
  );
  assertEquals(pickAttendanceReports(semCodigo, code, null), []);
});

Deno.test("relatórios combinados: ordem de criação, ids guardados e planilha ilegível não derruba as outras", () => {
  const combined = combineAttendanceReports([
    {
      id: "b",
      name: "segunda",
      csv: SEGUNDA,
      createdTime: "2026-09-26T13:32:02Z",
    },
    {
      id: "ruim",
      name: "ruim",
      csv: "a,b\n1,2",
      createdTime: "2026-09-26T13:40:00Z",
    },
    {
      id: "a",
      name: "primeira",
      csv: PRIMEIRA,
      createdTime: "2026-09-26T13:15:02Z",
    },
  ], START);
  assertEquals(combined.documentIds, ["a", "b", "ruim"]);
  assertEquals(combined.documentId, "a");
  assertEquals(combined.documentName, "primeira + segunda + ruim");
  assertEquals(combined.parseError, null);
  assertEquals(combined.rows.length, 2);
  assertEquals(combined.sourceCsv.startsWith(PRIMEIRA), true);
  const nenhuma = combineAttendanceReports(
    [{ id: "ruim", name: "ruim", csv: "a,b\n1,2" }],
    START,
  );
  assertEquals(nenhuma.parseError, "attendance_header_not_found");
  assertEquals(nenhuma.rows, []);
});

Deno.test("avaliação de presença diz ao banco quando a reunião ainda está aberta (extrato não mede aula em andamento)", () => {
  const fechada = {
    name: "conferenceRecords/a",
    startTime: "2026-09-26T13:00:00Z",
    endTime: "2026-09-26T13:31:00Z",
  };
  assertEquals(
    attendanceEvaluationPayload([fechada], true),
    { conference_count: 1, report_found: true, conference_open: false },
  );
  // Queda e reentrada: a segunda conferência ainda não terminou.
  assertEquals(
    attendanceEvaluationPayload([fechada, {
      name: "conferenceRecords/b",
      startTime: "2026-09-26T13:33:00Z",
      endTime: "",
    }], false),
    { conference_count: 2, report_found: false, conference_open: true },
  );
  // Sala que nem abriu: nada aberto, zero conferências.
  assertEquals(
    attendanceEvaluationPayload([], false),
    { conference_count: 0, report_found: false, conference_open: false },
  );
});

// ── E-mail mascarado pelo Google (caso Daniel, 01/12/2026) ──────────────────
// Relatório real: "Nome,Sobrenome,Enviar e-mail,Duração,Horário de entrada,Horário de saída".
const MASKED_REPORT = [
  "Nome,Sobrenome,Enviar e-mail,Duração,Horário de entrada,Horário de saída",
  "Daniel Vitor,Barbosa Gonçalves Daniel,dani*********@***.com,22 min,10:02,10:24",
  "Jorge,Miyashiro,jorg*******@***.com,20 min,10:03,10:23",
].join("\n");

Deno.test("e-mail mascarado: reconhece o professor pela conta confirmada", () => {
  const parsed = parseAttendanceReport(MASKED_REPORT, START);
  if (!("rows" in parsed)) throw new Error("relatório não lido");
  assertEquals(parsed.rows.map((r) => r.email), [null, null]);
  assertEquals(parsed.rows.map((r) => r.maskedEmail), [
    "dani*********@***.com",
    "jorg*******@***.com",
  ]);
  const summary = summarizeAttendance(parsed.rows, {
    teacherEmails: ["danielvitorbg@gmail.com"],
    organizerEmail: "escola@wisewolflanguage.com.br",
  });
  assertEquals(summary.participants.map((p) => p.role), ["TEACHER", "STUDENT"]);
  assertEquals(summary.teacherSeconds, 22 * 60);
  assertEquals(summary.studentSeconds, 20 * 60);
  assertEquals(summary.teacherFirstJoinAt, "2026-09-26T13:02:00.000Z");
});

Deno.test("e-mail mascarado: mesmo começo e tamanho em duas linhas não vira professor", () => {
  const rows = [
    {
      name: "A",
      email: null,
      maskedEmail: "dani*********@***.com",
      joinedAt: null,
      leftAt: null,
      durationSeconds: 600,
    },
    {
      name: "B",
      email: null,
      maskedEmail: "dani*********@***.com",
      joinedAt: null,
      leftAt: null,
      durationSeconds: 600,
    },
  ];
  const summary = summarizeAttendance(rows, {
    teacherEmails: ["danielvitorbg@gmail.com"],
    organizerEmail: null,
  });
  assertEquals(summary.participants.map((p) => p.role), ["STUDENT", "STUDENT"]);
  assertEquals(summary.teacherSeconds, 0);
});

Deno.test("e-mail mascarado: tamanho, começo ou domínio diferente não casa", () => {
  assertEquals(isMaskedEmail("dani*********@***.com"), true);
  assertEquals(isMaskedEmail("daniel@gmail.com"), false);
  assertEquals(
    maskedEmailMatches("dani*********@***.com", "danielvitorbg@gmail.com"),
    true,
  );
  assertEquals(
    maskedEmailMatches("dani********@***.com", "danielvitorbg@gmail.com"),
    false,
  );
  assertEquals(
    maskedEmailMatches("mari*********@***.com", "danielvitorbg@gmail.com"),
    false,
  );
  assertEquals(
    maskedEmailMatches("dani*********@***.br", "danielvitorbg@gmail.com"),
    false,
  );
  assertEquals(
    maskedEmailMatches("lais********@***.com", "lais.conde07@gmail.com"),
    true,
  );
  assertEquals(
    maskedEmailMatches(
      "fern**************@***.com.br",
      "fernandesdebora240@uol.com.br",
    ),
    true,
  );
});

Deno.test("e-mail mascarado: plano B da planilha acha o professor", () => {
  assertEquals(
    csvHasMaskedEmail(MASKED_REPORT, "danielvitorbg@gmail.com"),
    true,
  );
  assertEquals(csvHasMaskedEmail(MASKED_REPORT, "outraconta@gmail.com"), false);
  const picked = pickAttendanceReport(
    [{ name: "Relatório sem código", csv: MASKED_REPORT }, {
      name: "Outro",
      csv: "Nome\nX",
    }],
    null,
    "danielvitorbg@gmail.com",
  );
  assertEquals(picked?.name, "Relatório sem código");
});

Deno.test("e-mail completo continua valendo e tem prioridade", () => {
  const rows = [
    {
      name: "Prof",
      email: "danielvitorbg@gmail.com",
      maskedEmail: null,
      joinedAt: null,
      leftAt: null,
      durationSeconds: 60,
    },
    {
      name: "Aluno",
      email: null,
      maskedEmail: "dani*********@***.com",
      joinedAt: null,
      leftAt: null,
      durationSeconds: 60,
    },
  ];
  const summary = summarizeAttendance(rows, {
    teacherEmails: ["danielvitorbg@gmail.com"],
    organizerEmail: null,
  });
  assertEquals(summary.participants.map((p) => p.role)[0], "TEACHER");
});
