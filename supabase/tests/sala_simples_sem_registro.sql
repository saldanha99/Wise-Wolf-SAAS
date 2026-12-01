-- Sala simples para quem recusou o registro (20261201060000). Roda em produção com ROLLBACK: nada fica.
\set ON_ERROR_STOP 1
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

-- Prova sobre dados reais (Mateus, recusa em 28/09) e uma aula com aceite (controle).
create temp table t_plain as
  select s.id from public.lesson_sessions s
   where s.status='SCHEDULED' and s.scheduled_start_at between now() and now()+interval '24 hours'
     and private.lesson_session_plain_room(s.id);
create temp table t_doc as
  select s.id from public.lesson_sessions s
   where s.status='SCHEDULED' and s.scheduled_start_at between now() and now()+interval '24 hours'
     and s.documentation_consent and not private.lesson_session_documentation_blocked(s.id)
   limit 1;
do $$
declare v_plain uuid; v_doc uuid; v_dir uuid; v_tenant text; j jsonb; v_claim uuid; v_n int; v_link text; v_before text;
begin
  select id into v_plain from t_plain order by id limit 1;
  select id into v_doc from t_doc;
  if v_plain is null then raise exception 'teste: nenhuma aula sem aceite nas próximas 24 h'; end if;
  select tenant_id into v_tenant from public.lesson_sessions where id=v_plain;
  select connected_by into v_dir from private.google_workspace_connections where tenant_id=v_tenant and status='CONNECTED';
  -- Fila da edge: a aula sem aceite entra para PREPARE_ROOM.
  select count(*) into v_n from public.get_pending_google_meet_sync_sessions() p
   where p::text like '%'||v_plain::text||'%' and p::text like '%PREPARE_ROOM%';
  if v_n <> 1 then raise exception 'teste: aula sem aceite fora da fila (%).', v_n; end if;
  -- Estado para a edge: sem aceite, mas com sala simples.
  j := public.google_meet_backend('session_state', v_tenant, v_dir, v_plain, '{}'::jsonb);
  if (j->'session'->>'documentation_consent')::boolean or not (j->'session'->>'plain_room')::boolean then
    raise exception 'teste: session_state errado %', j->'session'; end if;
  -- Reserva: sala nasce com a documentação DESLIGADA.
  j := public.google_meet_backend('room_claim', v_tenant, v_dir, v_plain, jsonb_build_object('organizer_sub', (select organizer_sub from private.google_workspace_connections where tenant_id=v_tenant and status='CONNECTED'), 'automatic', true));
  if not (j->>'claimed')::boolean or j->'room'->>'artifacts_state' <> 'DISABLED' then raise exception 'teste: claim %', j; end if;
  v_claim := (j->'room'->>'claim_id')::uuid;
  j := public.google_meet_backend('room_save', v_tenant, v_dir, v_plain, jsonb_build_object('state','COHOST_PENDING','claim_id',v_claim,'space_name','spaces/teste-sala-simples','meeting_uri','https://meet.google.com/tst-sala-smp'));
  j := public.google_meet_backend('room_save', v_tenant, v_dir, v_plain, jsonb_build_object('state','READY','cohost_email',(select cohost_email from private.google_meet_rooms where lesson_session_id=v_plain)));
  if j->>'state' <> 'READY' then raise exception 'teste: sala não ficou READY %', j; end if;
  -- Aviso ao professor e link oficial.
  j := private.teacher_meet_room_notice(v_plain, (select teacher_id from public.lesson_sessions where id=v_plain));
  if not coalesce((j->>'ok')::boolean,false) or j->>'message' not like '%https://meet.google.com/tst-sala-smp%' then raise exception 'teste: aviso %', j->>'reason'; end if;
  perform private.queue_teacher_meet_room_notices(v_tenant);
  select count(*) into v_n from public.notification_queue where notification_kind='TEACHER_MEET_ROOM' and source_id=v_plain
     and scheduled_for = greatest(now(), (select scheduled_start_at from public.lesson_sessions where id=v_plain) - interval '30 minutes');
  if v_n <> 1 then raise exception 'teste: aviso não entrou na fila 30 min antes (%).', v_n; end if;
  -- Documentação continua barrada: sem importação nem resumo da sala simples.
  begin
    perform public.google_meet_backend('artifact_status', v_tenant, v_dir, v_plain, '{}'::jsonb);
    raise exception 'teste: artifact_status devia recusar';
  exception when insufficient_privilege then null; end;
  -- Controle: aula com aceite segue documentada (não é sala simples).
  if v_doc is not null and (private.lesson_session_plain_room(v_doc) or not private.lesson_session_room_allowed(v_doc)) then
    raise exception 'teste: aula com aceite mudou de régua'; end if;
  -- Aula sem a marca de aceite ainda (chega perto da aula) e sem recusa: NÃO é sala simples.
  if exists (select 1 from public.lesson_sessions s where s.status='SCHEDULED' and not s.documentation_consent
      and s.scheduled_start_at between now() and now()+interval '7 days'
      and not private.lesson_recording_said_no_before(s.student_id, s.scheduled_end_at)
      and not private.lesson_recording_said_no_before(s.teacher_id, s.scheduled_end_at)
      and (private.lesson_session_plain_room(s.id) or private.lesson_session_room_allowed(s.id))) then
    raise exception 'teste: aula sem recusa virou sala simples'; end if;
  raise notice 'OK sala simples: sessão %, aviso na fila, documentação barrada; controle %', v_plain, v_doc;
end $$;
select count(*) as aulas_sem_aceite_24h from t_plain;
rollback;
