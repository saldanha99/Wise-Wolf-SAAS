-- Transcrições das aulas para o professor planejar a próxima.
--
-- A transcrição já existia em "Sala e resumo", escondida. Aqui ganha uma
-- leitura própria, com título "Teacher X · Aluno · dia dd/mm/aaaa às hh:mm",
-- para o professor achar a aula, ler, copiar um pacote para a IA dele (sem
-- dado pessoal, montado na tela) ou ir direto ao "Preparar aula".
--
-- Mesma régua da transcrição bruta em `google_meet_backend` (session_detail →
-- v_raw): o professor que DEU a aula, a coordenação e a direção da escola.
-- Aula barrada (pedido para não registrar, termo que caiu) não aparece. Cada
-- leitura fica em google_meet_access_events. Nada sai do sistema por aqui.
--
-- Reexecutável: roda de novo em todo ensaio do release.

create or replace function private.lesson_transcript_title(p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'Teacher ' || coalesce(nullif(split_part(trim(teacher.full_name), ' ', 1), ''), 'sem nome')
    || ' · ' || coalesce(nullif(trim(student.full_name), ''), 'Aluno')
    || ' · ' || (array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from s.class_date)::int + 1]
    || ' ' || to_char(s.class_date, 'DD/MM/YYYY')
    || coalesce(' às ' || to_char(s.scheduled_start_at at time zone 'America/Sao_Paulo', 'HH24:MI'), '')
  from public.lesson_sessions as s
  left join public.profiles as teacher on teacher.id = s.teacher_id
  left join public.profiles as student on student.id = s.student_id
  where s.id = p_session_id;
$$;

alter function private.lesson_transcript_title(uuid) owner to postgres;
revoke all on function private.lesson_transcript_title(uuid) from public, anon, authenticated;

-- Quem lê a transcrição desta sessão (a régua do v_raw), sem aula barrada.
create or replace function private.lesson_transcript_readable(p_session_id uuid, p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.lesson_sessions as s
      join public.profiles as actor on actor.id = p_actor
     where s.id = p_session_id
       and actor.tenant_id = s.tenant_id
       and (
         (actor.role = 'TEACHER' and s.teacher_id = actor.id)
         or actor.role in ('SCHOOL_ADMIN', 'COORDINATOR')
       )
       and private.active_tenant_role(p_actor) = actor.role
       and not private.lesson_session_documentation_blocked(s.id)
  );
$$;

alter function private.lesson_transcript_readable(uuid, uuid) owner to postgres;
revoke all on function private.lesson_transcript_readable(uuid, uuid) from public, anon, authenticated;

-- Lista das aulas com transcrição ou anotações, mais recentes primeiro.
create or replace function public.my_lesson_transcripts(
  p_student_id uuid default null,
  p_limit integer default 60
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 60), 200));
begin
  if v_actor is null then
    raise exception 'autenticacao_obrigatoria' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(item order by item ->> 'start_at' desc nulls last)
      from (
        select jsonb_build_object(
                 'session_id', s.id,
                 'title', private.lesson_transcript_title(s.id),
                 'class_date', s.class_date,
                 'start_at', s.scheduled_start_at,
                 'teacher_id', s.teacher_id,
                 'teacher_name', teacher.full_name,
                 'student_id', s.student_id,
                 'student_name', student.full_name,
                 'has_transcript', exists (select 1 from private.meeting_artifact_revisions ar
                    where ar.lesson_session_id = s.id and ar.kind = 'TRANSCRIPT' and ar.expires_at > now()),
                 'has_notes', exists (select 1 from private.meeting_artifact_revisions ar
                    where ar.lesson_session_id = s.id and ar.kind = 'SMART_NOTES' and ar.expires_at > now()),
                 'summary_status', (select sv.status from private.lesson_summary_versions sv
                    where sv.lesson_session_id = s.id order by sv.version desc limit 1),
                 'expires_at', (select max(ar.expires_at) from private.meeting_artifact_revisions ar
                    where ar.lesson_session_id = s.id and ar.expires_at > now())
               ) as item
          from public.lesson_sessions as s
          left join public.profiles as teacher on teacher.id = s.teacher_id
          left join public.profiles as student on student.id = s.student_id
         where (p_student_id is null or s.student_id = p_student_id)
           and exists (select 1 from private.meeting_artifact_revisions ar
                        where ar.lesson_session_id = s.id
                          and ar.kind in ('TRANSCRIPT', 'SMART_NOTES')
                          and ar.expires_at > now())
           and private.lesson_transcript_readable(s.id, v_actor)
         order by s.scheduled_start_at desc nulls last
         limit v_limit
      ) as rows
  ), '[]'::jsonb);
end;
$$;

alter function public.my_lesson_transcripts(uuid, integer) owner to postgres;
revoke all on function public.my_lesson_transcripts(uuid, integer) from public, anon;
grant execute on function public.my_lesson_transcripts(uuid, integer) to authenticated;

-- Uma aula: transcrição, anotações do Google, resumo e onde parou no material.
create or replace function public.get_lesson_transcript(p_session_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  s public.lesson_sessions%rowtype;
  v_summary jsonb;
begin
  if v_actor is null then
    raise exception 'autenticacao_obrigatoria' using errcode = '42501';
  end if;
  select * into s from public.lesson_sessions where id = p_session_id;
  if s.id is null or not private.lesson_transcript_readable(s.id, v_actor) then
    raise exception 'transcricao_indisponivel' using errcode = '42501';
  end if;

  -- Resumo: o aprovado mais recente; sem aprovado, o rascunho mais recente
  -- (quem lê aqui já vê a fonte, e o rascunho vem marcado como tal).
  select jsonb_build_object('status', sv.status, 'content', sv.content - 'evidence', 'version', sv.version)
    into v_summary
    from private.lesson_summary_versions sv
   where sv.lesson_session_id = s.id and sv.status in ('VERIFIED', 'PROPOSED')
   order by (sv.status = 'VERIFIED') desc, sv.version desc
   limit 1;

  insert into private.google_meet_access_events (tenant_id, actor_id, lesson_session_id, action)
  values (s.tenant_id, v_actor, s.id, 'READ_LESSON_TRANSCRIPT');

  return jsonb_build_object(
    'session_id', s.id,
    'title', private.lesson_transcript_title(s.id),
    'class_date', s.class_date,
    'start_at', s.scheduled_start_at,
    'teacher_name', (select full_name from public.profiles where id = s.teacher_id),
    'student_id', s.student_id,
    'student_name', (select full_name from public.profiles where id = s.student_id),
    -- Nível da última avaliação do professor (profiles.module é o módulo,
    -- nem sempre o CEFR).
    'student_level', coalesce(
      (select nullif(trim(cl.assessment_level), '') from public.class_logs cl
        where cl.student_id = s.student_id and cl.class_date <= s.class_date
          and nullif(trim(cl.assessment_level), '') is not null
        order by cl.class_date desc limit 1),
      (select module from public.profiles where id = s.student_id)),
    'transcript', (select ar.source_text from private.meeting_artifact_revisions ar
       where ar.lesson_session_id = s.id and ar.kind = 'TRANSCRIPT' and ar.expires_at > now()
       order by ar.imported_at desc limit 1),
    'notes', (select ar.source_text from private.meeting_artifact_revisions ar
       where ar.lesson_session_id = s.id and ar.kind = 'SMART_NOTES' and ar.expires_at > now()
       order by ar.imported_at desc limit 1),
    'expires_at', (select max(ar.expires_at) from private.meeting_artifact_revisions ar
       where ar.lesson_session_id = s.id and ar.expires_at > now()),
    'summary', v_summary,
    'material', (select jsonb_build_object('title', coalesce(m.collection_title, m.material_title),
         'part_number', m.part_number, 'reference', m.reference, 'class_date', m.class_date)
       from public.class_log_materials m
      where m.student_id = s.student_id and m.class_date <= s.class_date
      order by m.class_date desc, m.updated_at desc limit 1)
  );
end;
$$;

alter function public.get_lesson_transcript(uuid) owner to postgres;
revoke all on function public.get_lesson_transcript(uuid) from public, anon;
grant execute on function public.get_lesson_transcript(uuid) to authenticated;
