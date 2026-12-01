-- Presença do professor no relatório do Meet com e-mail mascarado.
--
-- Desde 28/09/2026 o Google entrega o relatório de presença com o e-mail de quem
-- é de fora do Workspace da escola mascarado ("dani*********@***.com"). O leitor
-- da Edge Function google-meet passa a guardar esse valor em maskedEmail
-- (commit dd791c2); aqui o banco aprende a mesma regra, para o extrato de
-- pontualidade e a recontagem depois de troca de professor reconhecerem o
-- professor. Só acrescenta duas funções e troca o filtro de duas existentes;
-- nada mexe em pagamento, falta ou Turbo.

create or replace function private.meet_masked_email_matches(p_masked text, p_email text)
returns boolean
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_masked text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_masked, '')));
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_masked_local text;
  v_masked_domain text;
  v_local text;
  v_domain text;
  v_visible text;
  v_suffix text;
begin
  if v_masked !~ '^[^[:space:]@*]{1,8}\*+@\*+(\.[a-z0-9-]+)+$' then
    return false;
  end if;
  v_masked_local := pg_catalog.split_part(v_masked, '@', 1);
  v_masked_domain := pg_catalog.split_part(v_masked, '@', 2);
  v_local := pg_catalog.split_part(v_email, '@', 1);
  v_domain := pg_catalog.split_part(v_email, '@', 2);
  if v_local = '' or v_domain = '' then
    return false;
  end if;
  v_visible := pg_catalog.regexp_replace(v_masked_local, '\*+$', '');
  if pg_catalog.length(v_masked_local) <> pg_catalog.length(v_local)
    or pg_catalog.left(v_local, pg_catalog.length(v_visible)) <> v_visible then
    return false;
  end if;
  v_suffix := pg_catalog.regexp_replace(v_masked_domain, '^\*+', '');
  return pg_catalog.length(v_suffix) > 1 and pg_catalog.right(v_domain, pg_catalog.length(v_suffix)) = v_suffix;
end;
$$;

-- A linha é do professor pelo e-mail mascarado? Só quando ela não tem e-mail
-- completo, casa com uma das contas e é a ÚNICA linha da planilha que casa.
create or replace function private.meet_masked_teacher_row(p_rows jsonb, p_row jsonb, p_emails text[])
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce(pg_catalog.cardinality(p_emails), 0) > 0
    and pg_catalog.jsonb_typeof(p_rows) = 'array'
    and coalesce(pg_catalog.btrim(p_row ->> 'email'), '') = ''
    and exists (
      select 1 from pg_catalog.unnest(p_emails) as email(value)
      where private.meet_masked_email_matches(p_row ->> 'maskedEmail', email.value))
    and (
      select pg_catalog.count(*)
      from pg_catalog.jsonb_array_elements(p_rows) as other(value)
      where coalesce(pg_catalog.btrim(other.value ->> 'email'), '') = ''
        and exists (
          select 1 from pg_catalog.unnest(p_emails) as email(value)
          where private.meet_masked_email_matches(other.value ->> 'maskedEmail', email.value))
    ) = 1;
$$;

-- Mesmo dono das funções SECDEF que as chamam (postgres): sem isso, aplicada
-- como supabase_admin, a chamada de dentro delas dá "permission denied".
alter function private.meet_masked_email_matches(text, text) owner to postgres;
alter function private.meet_masked_teacher_row(jsonb, jsonb, text[]) owner to postgres;
revoke all on function private.meet_masked_email_matches(text, text) from public, anon, authenticated;
revoke all on function private.meet_masked_teacher_row(jsonb, jsonb, text[]) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.teacher_lesson_presence_record(p_session uuid, p_conference_count integer DEFAULT NULL::integer, p_conference_open boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.lesson_sessions;
  v_since timestamptz;
  v_presence text;
  v_report private.meeting_attendance_reports;
  v_existing text;
  v_status text;
  v_emails text[];
  v_first timestamptz;
  v_last timestamptz;
  v_seconds numeric;
  v_minutes integer;
  v_late integer;
  v_left_early integer;
  v_room_usable boolean;
begin
  select * into v_session from public.lesson_sessions where id = p_session;
  if not found then
    return null;
  end if;

  -- Desligado para a escola (ou aula de antes de ligar): nada é calculado.
  v_since := private.teacher_punctuality_enabled_since(v_session.tenant_id);
  if v_since is null or v_session.scheduled_start_at < v_since then
    return 'DISABLED';
  end if;

  -- Aula arquivada, falta do professor lançada ou aula dada por outro professor:
  -- não é aula dele no extrato (e não vira aula de ninguém sem prova).
  v_presence := private.lesson_session_logged_presence(v_session.id);
  if v_session.status = 'SUPERSEDED' or v_presence = 'TEACHER_ABSENCE'
    or private.teacher_lesson_presence_given_by_other(v_session.id) then
    delete from public.teacher_lesson_presence where lesson_session_id = v_session.id;
    return 'SKIPPED';
  end if;

  -- Antes do fim previsto, ou com a conferência ainda aberta, não há o que medir.
  if pg_catalog.now() < v_session.scheduled_end_at or coalesce(p_conference_open, false) then
    return 'WAITING';
  end if;

  select report.* into v_report
  from private.meeting_attendance_reports as report
  where report.lesson_session_id = v_session.id
    and report.tenant_id = v_session.tenant_id
    and report.parse_error is null
  order by report.imported_at desc
  limit 1;

  if private.google_meet_room_withheld_at_lesson(v_session.id) then
    -- A troca de professor reteve a sala no início da aula: ninguém recebeu o
    -- link a tempo. O que houver na planilha não mede a pontualidade de ninguém.
    v_status := 'NO_ROOM';
  elsif v_report.id is not null then
    v_status := 'FOUND';
  elsif exists (
    select 1 from private.meeting_attendance_reports as report
    where report.lesson_session_id = v_session.id
      and report.tenant_id = v_session.tenant_id
      and report.parse_error is not null
  ) then
    v_status := 'UNPARSED';
  elsif p_conference_count = 0 then
    v_status := 'NO_CONFERENCE';
  elsif p_conference_count > 0 then
    v_status := 'NOT_FOUND';
  else
    -- Varredura: vale o que a última avaliação disse; senão, a sala existia?
    select presence.status into v_existing
    from public.teacher_lesson_presence as presence
    where presence.lesson_session_id = v_session.id;
    if v_existing in ('NOT_FOUND', 'NO_CONFERENCE') then
      v_status := v_existing;
    else
      v_room_usable := v_session.documentation_consent
        and not private.lesson_session_documentation_blocked(v_session.id)
        and exists (
          select 1 from private.google_meet_rooms as room
          where room.lesson_session_id = v_session.id
            and room.tenant_id = v_session.tenant_id
            and room.state = 'READY'
            and room.meeting_uri is not null
        );
      v_status := case when v_room_usable then 'NOT_FOUND' else 'NO_ROOM' end;
    end if;
  end if;

  if v_status = 'FOUND' then
    -- Quem é o professor da aula HOJE (conta confirmada de quem dá a aula e a
    -- coanfitriã quando é dele). Planilha guardada antes de uma troca tem os
    -- papéis da hora; o e-mail de cada linha decide de novo.
    select coalesce(pg_catalog.array_agg(pg_catalog.lower(email.value)), '{}')
      into v_emails
    from pg_catalog.jsonb_array_elements_text(
      coalesce(private.lesson_session_attendance_identity(v_session.id) -> 'teacher_emails', '[]'::jsonb)
    ) as email(value);

    -- Sem conta que o identifique na planilha, ou com a aula recebida sem o
    -- aceite do termo: não há número dele. Os campos teacher_* da importação
    -- NUNCA entram — eles foram calculados com a conta de quem era o professor
    -- na hora (o titular, numa troca depois da aula).
    if pg_catalog.cardinality(v_emails) = 0
      or private.lesson_session_handover_unconsented(v_session.id) then
      v_status := 'TEACHER_NOT_READY';
    end if;
  end if;

  if v_status = 'FOUND' then
    select pg_catalog.min(private.teacher_presence_timestamp(row_data ->> 'joinedAt')),
           pg_catalog.max(private.teacher_presence_timestamp(row_data ->> 'leftAt')),
           coalesce(pg_catalog.sum(case
             when pg_catalog.jsonb_typeof(row_data -> 'durationSeconds') = 'number'
               then greatest((row_data ->> 'durationSeconds')::numeric, 0)
             else 0 end), 0)
      into v_first, v_last, v_seconds
    from pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(v_report.participants) = 'array'
        then v_report.participants else '[]'::jsonb end
    ) as participant(row_data)
    where pg_catalog.lower(participant.row_data ->> 'email') = any (v_emails)
      -- Relatório com e-mail mascarado (de fora do Workspace): a conta do
      -- professor casa pelo começo, tamanho e domínio, se só uma linha casar.
      or private.meet_masked_teacher_row(v_report.participants, participant.row_data, v_emails);

    v_minutes := pg_catalog.round(coalesce(v_seconds, 0) / 60.0)::integer;
    if v_first is null or v_first >= v_session.scheduled_end_at then
      -- Não aparece na planilha, ou entrou depois do fim previsto (aula
      -- remarcada no dia): nem pontual nem atraso.
      v_late := null;
      v_left_early := null;
    else
      v_late := greatest(0, pg_catalog.floor(
        extract(epoch from (v_first - v_session.scheduled_start_at)) / 60))::integer;
      v_left_early := case when v_last is null then null
        else greatest(0, pg_catalog.floor(
          extract(epoch from (v_session.scheduled_end_at - v_last)) / 60))::integer end;
    end if;
  end if;

  insert into public.teacher_lesson_presence as presence (
    lesson_session_id, tenant_id, teacher_id, class_date, scheduled_start_at, scheduled_minutes,
    first_join_at, minutes_in_room, late_minutes, left_early_minutes, status, measured_at, expires_at
  )
  values (
    v_session.id, v_session.tenant_id, v_session.teacher_id, v_session.class_date,
    v_session.scheduled_start_at,
    greatest(1, pg_catalog.round(
      extract(epoch from (v_session.scheduled_end_at - v_session.scheduled_start_at)) / 60)::integer),
    case when v_status = 'FOUND' then v_first end,
    case when v_status = 'FOUND' then v_minutes end,
    case when v_status = 'FOUND' then v_late end,
    case when v_status = 'FOUND' then v_left_early end,
    v_status,
    pg_catalog.now(),
    v_session.scheduled_end_at + pg_catalog.make_interval(days => private.teacher_punctuality_retention_days())
  )
  on conflict (lesson_session_id) do update
  set tenant_id = excluded.tenant_id,
      teacher_id = excluded.teacher_id,
      class_date = excluded.class_date,
      scheduled_start_at = excluded.scheduled_start_at,
      scheduled_minutes = excluded.scheduled_minutes,
      first_join_at = excluded.first_join_at,
      minutes_in_room = excluded.minutes_in_room,
      late_minutes = excluded.late_minutes,
      left_early_minutes = excluded.left_early_minutes,
      status = excluded.status,
      measured_at = excluded.measured_at,
      expires_at = excluded.expires_at;

  return v_status;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.meet_attendance_numbers(p_session uuid, p_report uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_report private.meeting_attendance_reports;
  v_identity jsonb;
  v_teacher text[];
  v_other text[];
  v_result jsonb;
begin
  select report.* into v_report
  from private.meeting_attendance_reports as report
  where report.id = p_report and report.lesson_session_id = p_session;
  if not found then
    return null;
  end if;

  if not exists (
    select 1 from private.lesson_session_teacher_handovers as handover where handover.session_id = p_session
  ) then
    return pg_catalog.jsonb_build_object(
      'source', 'IMPORT',
      'teacher_identified', true,
      'teacher_first_join_at', v_report.teacher_first_join_at,
      'teacher_seconds', v_report.teacher_seconds,
      'student_first_join_at', v_report.student_first_join_at,
      'student_seconds', v_report.student_seconds,
      'participants', coalesce(v_report.participants, '[]'::jsonb));
  end if;

  if pg_catalog.jsonb_typeof(v_report.participants) = 'array'
    and pg_catalog.jsonb_array_length(v_report.participants) > 0 then
    v_identity := private.lesson_session_attendance_identity(p_session);
    select coalesce(pg_catalog.array_agg(distinct pg_catalog.lower(pg_catalog.btrim(email.value))), '{}')
      into v_teacher
    from pg_catalog.jsonb_array_elements_text(coalesce(v_identity -> 'teacher_emails', '[]'::jsonb)) as email(value)
    where pg_catalog.btrim(email.value) <> '';
    select coalesce(pg_catalog.array_agg(distinct pg_catalog.lower(pg_catalog.btrim(email.value))), '{}')
      into v_other
    from pg_catalog.jsonb_array_elements_text(coalesce(v_identity -> 'other_teacher_emails', '[]'::jsonb)) as email(value)
    where pg_catalog.btrim(email.value) <> '';

    with rows as (
      select participant.value as row_data, participant.ordinality,
        case
          when participant.value ->> 'role' = 'ORGANIZER' then 'ORGANIZER'
          when nullif(pg_catalog.lower(pg_catalog.btrim(participant.value ->> 'email')), '') = any (v_teacher)
            then 'TEACHER'
          when nullif(pg_catalog.lower(pg_catalog.btrim(participant.value ->> 'email')), '') = any (v_other)
            then 'OTHER_TEACHER'
          when private.meet_masked_teacher_row(v_report.participants, participant.value, v_teacher)
            then 'TEACHER'
          when private.meet_masked_teacher_row(v_report.participants, participant.value, v_other)
            then 'OTHER_TEACHER'
          -- Conta que a importação marcou como professor e que hoje não é a de
          -- quem dá a aula: nunca vira minutos do aluno.
          when participant.value ->> 'role' in ('TEACHER', 'OTHER_TEACHER') then 'OTHER_TEACHER'
          else 'STUDENT'
        end as role,
        private.teacher_presence_timestamp(participant.value ->> 'joinedAt') as joined_at,
        case when pg_catalog.jsonb_typeof(participant.value -> 'durationSeconds') = 'number'
          then greatest((participant.value ->> 'durationSeconds')::numeric, 0) else 0 end as seconds
      from pg_catalog.jsonb_array_elements(v_report.participants) with ordinality as participant(value, ordinality)
    )
    select pg_catalog.jsonb_build_object(
      'source', 'REPORT_ROWS',
      'teacher_identified', pg_catalog.cardinality(v_teacher) > 0,
      'teacher_first_join_at', (select pg_catalog.min(rows.joined_at) from rows where rows.role = 'TEACHER'),
      'teacher_seconds', case when pg_catalog.cardinality(v_teacher) > 0 then
        (select pg_catalog.round(coalesce(pg_catalog.sum(rows.seconds), 0))::integer from rows where rows.role = 'TEACHER') end,
      'student_first_join_at', (select pg_catalog.min(rows.joined_at) from rows where rows.role = 'STUDENT'),
      'student_seconds',
        (select pg_catalog.round(coalesce(pg_catalog.sum(rows.seconds), 0))::integer from rows where rows.role = 'STUDENT'),
      'participants', (select pg_catalog.jsonb_agg(rows.row_data || pg_catalog.jsonb_build_object('role', rows.role)
        order by rows.ordinality) from rows))
      into v_result;
    return v_result;
  end if;

  return pg_catalog.jsonb_build_object(
    'source', 'UNKNOWN_AFTER_HANDOVER',
    'teacher_identified', false,
    'teacher_first_join_at', null,
    'teacher_seconds', null,
    'student_first_join_at', null,
    'student_seconds', null,
    'participants', coalesce(v_report.participants, '[]'::jsonb));
end;
$function$
;
