// Dry run: rereads stored Meet attendance reports with the new parser.
// Usage: deno run --allow-read reparse.ts <attendance.ts path> <reports.jsonl>
const [modPath, file] = Deno.args;
const mod = await import(modPath);
const out: unknown[] = [];
for (const line of (await Deno.readTextFile(file)).split("\n")) {
  if (!line.trim()) continue;
  const r = JSON.parse(line);
  const chunks = String(r.csv || "").split(/\n\s*\n/).filter((c: string) =>
    c.trim()
  );
  const combined = mod.combineAttendanceReports(
    chunks.map((csv: string, i: number) => ({
      id: `${r.id}-${i}`,
      name: `chunk${i}`,
      createdTime: new Date(i * 1000).toISOString(),
      csv,
    })),
    r.start,
  );
  if (combined.parseError) {
    out.push({ id: r.id, session: r.session, parseError: combined.parseError });
    continue;
  }
  const s = mod.summarizeAttendance(combined.rows, {
    teacherEmails: r.identity?.teacher_emails || [],
    otherTeacherEmails: r.identity?.other_teacher_emails || [],
    organizerEmail: r.organizer || null,
  });
  const maskedRows = combined.rows.filter((x: { maskedEmail?: string }) =>
    x.maskedEmail
  ).length;
  out.push({
    id: r.id,
    session: r.session,
    teacher_id: r.teacher_id,
    rows: combined.rows.length,
    maskedRows,
    teacherRows: s.participants.filter((p: { role: string }) =>
      p.role === "TEACHER"
    ).length,
    ambiguous: (r.identity?.teacher_emails || []).some((e: string) =>
      combined.rows.filter((x: { maskedEmail?: string }) =>
        x.maskedEmail && mod.maskedEmailMatches(x.maskedEmail, e)
      ).length > 1
    ),
    teacher_seconds: s.teacherSeconds ?? null,
    teacher_first: s.teacherFirstJoinAt ?? null,
    student_seconds: s.studentSeconds ?? null,
    student_first: s.studentFirstJoinAt ?? null,
    participants: s.participants,
    old_teacher_seconds: r.old_teacher_seconds,
    old_student_seconds: r.old_student_seconds,
  });
}
console.log(JSON.stringify(out));
