-- Wolfie ao vivo: mini, teto diário e ociosidade (migration 20261130170000). Roda com rollback.
begin;
do $t$
declare v_actor uuid := private.management_group_default_actor('school-wise-wolf');
        s record; v_grant uuid; v_old uuid; n int; r jsonb;
begin
  r := public.wolfie_realtime_settings_for('school-wise-wolf');
  if r->>'model_mode' <> 'MINI' or (r->>'daily_cap_minutes')::int <> 20 then raise exception 'padrão da Wise Wolf: %', r; end if;
  if public.wolfie_realtime_settings_for('escola-que-nao-existe') <> '{}'::jsonb then raise exception 'sem linha deveria ser {}'; end if;

  -- sessão real de um aluno (só para as chaves estrangeiras; tudo some no rollback)
  select ws.id as session_id, ws.student_id, ws.tenant_id into s from public.wolfie_sessions ws where ws.tenant_id = 'school-wise-wolf' order by ws.created_at desc limit 1;
  delete from public.wolfie_live_grants where tenant_id = s.tenant_id and student_id = s.student_id and status in ('RESERVED','ACTIVE','CLOSING');

  -- já usado hoje: 300 s encerrados + 120 reservados vivos
  insert into public.wolfie_live_grants (tenant_id, student_id, session_id, status, reserved_seconds, client_max_seconds, reserved_plan_seconds, consumed_seconds, reservation_expires_at, lease_expires_at, started_at, settled_at)
  values (s.tenant_id, s.student_id, s.session_id, 'SETTLED', 400, 380, 400, 300, now(), now(), now() - interval '20 min', now()) returning id into v_old;
  insert into public.wolfie_live_grants (tenant_id, student_id, session_id, status, reserved_seconds, client_max_seconds, reserved_plan_seconds, reservation_expires_at, lease_expires_at, started_at)
  values (s.tenant_id, s.student_id, s.session_id, 'ACTIVE', 120, 100, 120, now() + interval '1 min', now() + interval '2 min', now() - interval '3 min') returning id into v_grant;
  n := public.wolfie_live_seconds_today(s.tenant_id, s.student_id);
  if n < 420 then raise exception 'uso de hoje deveria contar 420+ s, veio %', n; end if;

  -- ociosa: começou há 3 min e nenhuma fala depois de started_at-? (força a última fala para 2 min atrás)
  update public.wolfie_live_grants set started_at = now() - interval '3 min' where id = v_grant;
  perform private.wolfie_live_close_idle();
  if (select lease_expires_at from public.wolfie_live_grants where id = v_grant) > now() then
    -- pode haver fala recente real da sessão: confere com idle maior que ela
    if (select max(created_at) from public.wolfie_turns where session_id = s.session_id) < now() - interval '75 seconds' then
      raise exception 'sessão ociosa não teve a concessão vencida';
    end if;
  end if;
  -- não ociosa: fala há 10 s
  update public.wolfie_live_grants set lease_expires_at = now() + interval '2 min', started_at = now() - interval '10 seconds' where id = v_grant;
  perform private.wolfie_live_close_idle();
  if (select lease_expires_at from public.wolfie_live_grants where id = v_grant) <= now() then raise exception 'sessão recente foi encerrada'; end if;

  -- tela da direção
  perform set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_actor::text, true);
  set local role authenticated;
  perform public.wolfie_realtime_settings_save('{"model_mode":"FULL","daily_cap_minutes":30,"idle_seconds":90,"max_output_tokens":350}'::jsonb);
  r := public.wolfie_realtime_settings_get();
  if r->>'model_mode' <> 'FULL' or (r->>'daily_cap_minutes')::int <> 30 then raise exception 'salvar/ler: %', r; end if;
  begin perform public.wolfie_realtime_settings_save('{"daily_cap_minutes":999}'::jsonb); raise exception 'aceitou teto fora da faixa';
  exception when sqlstate '22023' then null; end;
  reset role;
end
$t$;
do $t$
declare v_teacher uuid;
begin
  select id into v_teacher from public.profiles where tenant_id = 'school-wise-wolf' and role = 'TEACHER' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_teacher::text, true);
  set local role authenticated;
  begin perform public.wolfie_realtime_settings_save('{"model_mode":"FULL"}'::jsonb); raise exception 'professor mudou a trava';
  exception when sqlstate '42501' then null; end;
  begin perform public.wolfie_realtime_settings_for('school-wise-wolf'); raise exception 'authenticated leu a configuração interna';
  exception when insufficient_privilege then null; end;
  reset role;
end
$t$;
select 'ok wolfie_ao_vivo_mini_e_travas' as resultado;
rollback;
