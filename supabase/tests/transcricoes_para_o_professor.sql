-- Transcrições para o professor: quem lê, o título e quem não lê.
begin;

do $$
declare
  v_session public.lesson_sessions%rowtype;
  v_other uuid;
  v_title text;
  v_list jsonb;
  v_detail jsonb;
begin
  -- Anônimo e usuário logado de outra função não chamam as internas.
  if has_function_privilege('anon', 'public.my_lesson_transcripts(uuid, integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_lesson_transcript(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.lesson_transcript_readable(uuid, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.lesson_transcript_title(uuid)', 'EXECUTE') then
    raise exception 'privilégio aberto demais nas transcrições';
  end if;
  if not has_function_privilege('authenticated', 'public.get_lesson_transcript(uuid)', 'EXECUTE') then
    raise exception 'professor logado precisa ler a transcrição';
  end if;

  -- Uma sessão real com transcrição válida, se existir (o banco do clone pode não ter).
  select s.* into v_session
    from public.lesson_sessions s
    join public.profiles t on t.id = s.teacher_id and t.role = 'TEACHER'
   where exists (select 1 from private.meeting_artifact_revisions ar
                  where ar.lesson_session_id = s.id and ar.kind = 'TRANSCRIPT' and ar.expires_at > now())
     and not private.lesson_session_documentation_blocked(s.id)
     and private.active_tenant_role(s.teacher_id) = 'TEACHER'
   order by s.scheduled_start_at desc
   limit 1;
  if v_session.id is null then
    raise notice 'sem transcrição no banco: só os privilégios foram conferidos';
    return;
  end if;

  v_title := private.lesson_transcript_title(v_session.id);
  if v_title !~ '^Teacher .+ · .+ · (dom|seg|ter|qua|qui|sex|sáb) \d{2}/\d{2}/\d{4}( às \d{2}:\d{2})?$' then
    raise exception 'título fora do formato: %', v_title;
  end if;

  if not private.lesson_transcript_readable(v_session.id, v_session.teacher_id) then
    raise exception 'o professor da aula precisa ler a transcrição';
  end if;

  -- Outro professor da mesma escola que não deu a aula não lê.
  select p.id into v_other from public.profiles p
   where p.tenant_id = v_session.tenant_id and p.role = 'TEACHER' and p.id <> v_session.teacher_id
   limit 1;
  if v_other is not null and private.lesson_transcript_readable(v_session.id, v_other) then
    raise exception 'professor que não deu a aula não pode ler a transcrição';
  end if;

  -- Pelas RPCs, como o professor da aula.
  perform set_config('request.jwt.claims', json_build_object('sub', v_session.teacher_id, 'role', 'authenticated')::text, true);
  v_list := public.my_lesson_transcripts(null, 200);
  if not exists (select 1 from jsonb_array_elements(v_list) e where (e ->> 'session_id')::uuid = v_session.id) then
    raise exception 'a aula do professor precisa aparecer na lista dele';
  end if;
  if exists (select 1 from jsonb_array_elements(v_list) e where (e ->> 'teacher_id')::uuid <> v_session.teacher_id) then
    raise exception 'a lista do professor não pode trazer aula de outro professor';
  end if;
  v_detail := public.get_lesson_transcript(v_session.id);
  if coalesce(length(v_detail ->> 'transcript'), 0) = 0 or v_detail ->> 'title' <> v_title then
    raise exception 'detalhe sem transcrição ou com título diferente';
  end if;
  if not exists (select 1 from private.google_meet_access_events
                  where lesson_session_id = v_session.id and action = 'READ_LESSON_TRANSCRIPT') then
    raise exception 'a leitura precisa ficar registrada';
  end if;
end $$;

rollback;
