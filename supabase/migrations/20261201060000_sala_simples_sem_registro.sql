-- Sala simples para quem recusou o registro das aulas (01/12/2026, decisão do
-- Vinícius via Chefe de Gabinete). Caso: o Teacher Mateus recusou pelo app, em
-- 28/09, o registro das próprias aulas, e desde então nenhuma aula dele tinha
-- sala do Meet nem link: a criação da sala, o link oficial e o aviso ao professor
-- exigiam o aceite de documentação.
--
-- Agora: com aceite em vigor, a sala documentada de sempre. Com RECUSA do
-- professor ou do aluno (lesson_recording_consents REFUSED/REVOKED), a "sala
-- simples": o mesmo link oficial
-- e o mesmo aviso TEACHER_MEET_ROOM 30 min antes, mas a edge cria o space SEM
-- transcrição, anotações e relatório de presença (artifacts OFF) e a sala nasce
-- com artifacts_state = DISABLED. A recusa continua valendo: importação,
-- presença, resumo e toda a documentação seguem exigindo o aceite (sem mudança).
-- Sem sala simples quando a aula é de outro professor ou a troca de professor não
-- foi aceita (mesma régua de antes).
--
-- Remendos por âncora: cada troca exige exatamente o número esperado de
-- ocorrências; se a definição viva mudou, a migration para sem gravar nada.
begin;

create or replace function private.lesson_session_plain_room(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    -- Só RECUSA de verdade (professor ou aluno disse não ao registro). Aula que
    -- ainda não teve o aceite marcado (a marca chega perto da aula) NÃO vira
    -- sala simples: senão uma aula documentada podia ganhar sala sem
    -- transcrição e sem presença antes da marca.
    select session.status <> 'SUPERSEDED'
      and (private.lesson_recording_said_no_before(session.student_id, session.scheduled_end_at)
        or private.lesson_recording_said_no_before(session.teacher_id, session.scheduled_end_at))
      and not private.lesson_session_taught_by_other(session.id)
      and not private.lesson_session_handover_unconsented(session.id)
    from public.lesson_sessions as session
    where session.id = p_session
  ), false);
$$;

-- Sala (documentada ou simples) e link oficial: aceite em vigor OU sala simples.
create or replace function private.lesson_session_room_allowed(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (session.documentation_consent
        and not private.lesson_session_documentation_blocked(session.id))
      or private.lesson_session_plain_room(session.id)
    from public.lesson_sessions as session
    where session.id = p_session
  ), false);
$$;

alter function private.lesson_session_plain_room(uuid) owner to postgres;
alter function private.lesson_session_room_allowed(uuid) owner to postgres;
revoke all on function private.lesson_session_plain_room(uuid) from public, anon, authenticated;
revoke all on function private.lesson_session_room_allowed(uuid) from public, anon, authenticated;

create or replace function pg_temp.patch_function(p_fn regprocedure, p_old text, p_new text, p_expected integer)
returns void
language plpgsql
as $$
declare v_def text; v_count integer;
begin
  v_def := pg_catalog.pg_get_functiondef(p_fn);
  v_count := (pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, p_old, '')))
    / pg_catalog.length(p_old);
  if v_count <> p_expected then
    raise exception 'sala_simples: âncora em % apareceu % vez(es), esperado %', p_fn, v_count, p_expected;
  end if;
  execute pg_catalog.replace(v_def, p_old, p_new);
end;
$$;

-- 1) Fila da edge: preparar a sala e acertar o coanfitrião.
select pg_temp.patch_function('public.get_pending_google_meet_sync_sessions()'::regprocedure,
$old$      where s.documentation_consent and s.status='SCHEDULED'
        and not private.lesson_session_documentation_blocked(s.id)
        and not private.lesson_session_taught_by_other(s.id)
        and s.scheduled_start_at between now() and now()+interval '24 hours'$old$,
$new$      where private.lesson_session_room_allowed(s.id) and s.status='SCHEDULED'
        and not private.lesson_session_taught_by_other(s.id)
        and s.scheduled_start_at between now() and now()+interval '24 hours'$new$, 1);

select pg_temp.patch_function('public.get_pending_google_meet_sync_sessions()'::regprocedure,
$old$        and s.documentation_consent and s.status<>'SUPERSEDED'
        and not private.lesson_session_documentation_blocked(s.id)
        and not private.lesson_session_taught_by_other(s.id)
        and s.scheduled_end_at>now()$old$,
$new$        and private.lesson_session_room_allowed(s.id) and s.status<>'SUPERSEDED'
        and not private.lesson_session_taught_by_other(s.id)
        and s.scheduled_end_at>now()$new$, 1);

-- 2) Reserva da sala: sem aceite, só a sala simples, que nasce com a
--    documentação desligada; session_state/session_detail dizem à edge se cabe.
select pg_temp.patch_function('public.google_meet_backend(text,text,uuid,uuid,jsonb)'::regprocedure,
$old$    if p_action='room_claim' then
      if not v_consent then raise exception 'documentation_consent_required' using errcode='42501'; end if;$old$,
$new$    if p_action='room_claim' then
      if not v_consent and not private.lesson_session_plain_room(s.id) then raise exception 'documentation_consent_required' using errcode='42501'; end if;$new$, 1);

select pg_temp.patch_function('public.google_meet_backend(text,text,uuid,uuid,jsonb)'::regprocedure,
$old$        insert into private.google_meet_rooms(lesson_session_id,tenant_id,organizer_sub,cohost_email,state,created_by,claim_id,creation_attempts)
        values(s.id,s.tenant_id,p_payload->>'organizer_sub',t.google_email,'CREATING',a.id,pg_catalog.gen_random_uuid(),1)$old$,
$new$        insert into private.google_meet_rooms(lesson_session_id,tenant_id,organizer_sub,cohost_email,state,created_by,claim_id,creation_attempts,artifacts_state)
        values(s.id,s.tenant_id,p_payload->>'organizer_sub',t.google_email,'CREATING',a.id,pg_catalog.gen_random_uuid(),1,
          case when v_consent then 'ENABLED' else 'DISABLED' end)$new$, 1);

select pg_temp.patch_function('public.google_meet_backend(text,text,uuid,uuid,jsonb)'::regprocedure,
$old$'documentation_blocked',s.documentation_consent and not v_consent,$old$,
$new$'documentation_blocked',s.documentation_consent and not v_consent,
          'plain_room',(not v_consent and private.lesson_session_plain_room(s.id)),$new$, 2);

-- Nova tentativa da reserva (sala ainda sem link): a documentação segue o aceite
-- de agora (o aceite pode ter mudado entre tentativas que falharam).
select pg_temp.patch_function('public.google_meet_backend(text,text,uuid,uuid,jsonb)'::regprocedure,
$old$           set state='CREATING', claim_id=pg_catalog.gen_random_uuid(),
               creation_attempts=room.creation_attempts+1,$old$,
$new$           set state='CREATING', claim_id=pg_catalog.gen_random_uuid(),
               creation_attempts=room.creation_attempts+1,
               artifacts_state=case when v_consent then 'ENABLED' else 'DISABLED' end,$new$, 1);

-- 3) Aviso ao professor com o link (TEACHER_MEET_ROOM).
select pg_temp.patch_function('private.teacher_meet_room_notice(uuid,uuid)'::regprocedure,
$old$    or not s.documentation_consent or private.lesson_session_documentation_blocked(s.id)
$old$,
$new$    or not private.lesson_session_room_allowed(s.id)
$new$, 1);

-- 4) Link oficial da aula (app, lembretes e aviso).
select pg_temp.patch_function('public.official_lesson_link(text,text,text,date,uuid,time without time zone,uuid)'::regprocedure,
$old$    and session.documentation_consent
$old$,
$new$    and private.lesson_session_room_allowed(session.id)
$new$, 1);

select pg_temp.patch_function('public.official_lesson_link(text,text,text,date,uuid,time without time zone,uuid)'::regprocedure,
$old$    and not private.lesson_session_documentation_blocked(session.id)
$old$,
'', 1);

-- 5) Salas e links do app (professor e aluno).
select pg_temp.patch_function('public.get_my_lesson_rooms(date,date)'::regprocedure,
$old$      and s.documentation_consent
      and not private.lesson_session_documentation_blocked(s.id)
$old$,
$new$      and private.lesson_session_room_allowed(s.id)
$new$, 1);

select pg_temp.patch_function('public.my_lesson_links(date,date)'::regprocedure,
$old$              select s.documentation_consent
                     and not private.lesson_session_documentation_blocked(s.id)
$old$,
$new$              select private.lesson_session_room_allowed(s.id)
$new$, 1);

commit;

-- Rollback: devolver as 6 funções pelo backup (functions-before.sql) e
-- drop function private.lesson_session_room_allowed(uuid), private.lesson_session_plain_room(uuid);
-- Salas simples já criadas ficam (só têm o link; artifacts_state = DISABLED).
