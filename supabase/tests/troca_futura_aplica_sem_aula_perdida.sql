\set ON_ERROR_STOP on
-- Troca com início futuro aplica já quando o professor de origem não tem mais aula antes do início (03/12/2026).
-- (A) aula do professor de origem entre hoje e o início → continua ACCEPTED, agenda intacta;
-- (B) nenhuma aula antes do início → APPLIED já, aulas novas com start_date = início, antigas canceladas;
-- (C) aula do professor de origem HOJE (qualquer hora) → não antecipa;
-- (D) a rotina diária (apply_due_teacher_transfers) antecipa a (B) e deixa a (A); helper fora do navegador.
-- (E) cobertura antiga já confirmada (sem lançamento) na aula de origem não trava a antecipação (como no dia do início).
begin;
create or replace function pg_temp.tf_assert(v boolean, m text) returns void language plpgsql as $$
begin if not coalesce(v, false) then raise exception 'troca futura: %', m; end if; end $$;

do $test$
declare
  tenant text := 'transfer-future-fixture-' || gen_random_uuid();
  t_from uuid := gen_random_uuid(); t_to uuid := gen_random_uuid();
  sa uuid := gen_random_uuid(); sb uuid := gen_random_uuid(); sc uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  names text[] := array['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
  dn text; d1 text; d3 text; d4 text;
  tra uuid := gen_random_uuid(); trb uuid := gen_random_uuid(); trc uuid := gen_random_uuid();
  n integer;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  dn := names[extract(dow from today)::int + 1];
  d1 := names[extract(dow from today + 1)::int + 1];
  d3 := names[extract(dow from today + 3)::int + 1];
  d4 := names[extract(dow from today + 4)::int + 1];

  insert into public.tenants(id, name, slug, saas_status) values (tenant, 'Transfer future fixture', tenant, 'active');
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data)
    select id, id || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}' from unnest(array[t_from, t_to, sa, sb, sc]) f(id);
  update public.profiles set tenant_id = tenant, full_name = 'Fixture ' || left(id::text, 4),
    role = case when id in (t_from, t_to) then 'TEACHER' else 'STUDENT' end,
    is_test_account = true, status = 'Ativo', lifecycle_status = 'active', contract_accepted = true, hourly_rate = 8,
    professor_id = case when id in (sa, sb, sc) then t_from else null end
  where id = any(array[t_from, t_to, sa, sb, sc]);
  insert into public.tenant_memberships(user_id, tenant_id, role, status, is_primary)
    select id, tenant_id, role, 'ACTIVE', true from public.profiles where tenant_id = tenant
    on conflict (user_id, tenant_id) do update set role = excluded.role, status = 'ACTIVE';
  insert into public.tenant_user_contexts(user_id, tenant_id) select id, tenant_id from public.profiles where tenant_id = tenant
    on conflict (user_id) do update set tenant_id = excluded.tenant_id;
  insert into public.teacher_availability(tenant_id, teacher_id, day_of_week, start_time, end_time)
    select tenant, t_to, g, '09:00', '12:00' from generate_series(0, 6) g;

  -- (A) aula de origem amanhã, início em 3 dias. (B) aulas de origem só no dia do início e depois. (C) aula hoje, início amanhã.
  insert into public.bookings(tenant_id, teacher_id, student_id, day_of_week, time_slot, start_date, status) values
    (tenant, t_from, sa, d1, '20:00', today - 30, 'SCHEDULED'),
    (tenant, t_from, sb, d3, '20:00', today - 30, 'SCHEDULED'),
    (tenant, t_from, sb, d4, '20:00', today - 30, 'SCHEDULED'),
    (tenant, t_from, sc, dn, '00:00', today - 30, 'SCHEDULED');
  -- (E) cobertura de 11 dias atrás, confirmada e ainda sem lançamento, na aula de origem da (B). Só a linha
  -- (sem falta e convite), com gatilhos desligados nesta transação: o que se testa é a guarda das aulas.
  perform set_config('session_replication_role', 'replica', true);
  insert into public.class_coverages(original_teacher_id, cover_teacher_id, student_id, booking_id, tenant_id, class_date, class_time, status, confirmed_at, confirmed_by)
    select t_from, t_to, sb, b.id, tenant, today - 11, '20:00', 'confirmed', now() - interval '11 days', t_from
      from public.bookings b where b.student_id = sb and b.day_of_week = d3;
  perform set_config('session_replication_role', 'origin', true);
  insert into public.teacher_transfers(id, tenant_id, student_id, from_teacher_id, to_teacher_id, proposed_slots, cutover_date, reason, status, token, decided_at) values
    (tra, tenant, sa, t_from, t_to, jsonb_build_array(jsonb_build_object('day_of_week', d1, 'time_slot', '09:00')), today + 3, 'fixture', 'ACCEPTED', 'direct:' || gen_random_uuid(), now()),
    (trb, tenant, sb, t_from, t_to, jsonb_build_array(jsonb_build_object('day_of_week', d3, 'time_slot', '09:00'), jsonb_build_object('day_of_week', d4, 'time_slot', '09:00')), today + 3, 'fixture', 'ACCEPTED', 'direct:' || gen_random_uuid(), now()),
    (trc, tenant, sc, t_from, t_to, jsonb_build_array(jsonb_build_object('day_of_week', dn, 'time_slot', '10:00')), today + 1, 'fixture', 'ACCEPTED', 'direct:' || gen_random_uuid(), now());

  perform pg_temp.tf_assert(private.teacher_transfer_old_lessons_before_cutover(tra), '(A) não viu a aula de amanhã');
  perform pg_temp.tf_assert(not private.teacher_transfer_old_lessons_before_cutover(trb), '(B) viu aula onde não há');
  perform pg_temp.tf_assert(private.teacher_transfer_old_lessons_before_cutover(trc), '(C) não viu a aula de hoje (já passada)');

  -- (A) e (C): apply direto não antecipa.
  perform public.apply_teacher_transfer(tra);
  perform public.apply_teacher_transfer(trc);
  perform pg_temp.tf_assert((select count(*) = 2 from public.teacher_transfers where id in (tra, trc) and status = 'ACCEPTED'), '(A)/(C) aplicaram antes da hora');
  perform pg_temp.tf_assert((select count(*) = 2 from public.bookings where student_id in (sa, sc) and teacher_id = t_from and status = 'SCHEDULED'), '(A)/(C) mexeu na agenda de origem');
  perform pg_temp.tf_assert((select professor_id = t_from from public.profiles where id = sa), '(A) vínculo mudou');

  -- (D) rotina diária: antecipa só a (B).
  -- A rotina roda para todas as escolas: conta só as trocas desta fixture.
  perform public.apply_due_teacher_transfers();
  select count(*) into n from public.teacher_transfers where tenant_id = tenant and status = 'APPLIED';
  perform pg_temp.tf_assert(n = 1, '(D) rotina aplicou ' || n || ' trocas da fixture');
  perform pg_temp.tf_assert((select status = 'APPLIED' from public.teacher_transfers where id = trb), '(B) não aplicou já');
  perform pg_temp.tf_assert((select count(*) = 2 from public.bookings where student_id = sb and teacher_id = t_to and status = 'SCHEDULED' and date is null and start_date = today + 3),
    '(B) aulas novas sem start_date = início');
  perform pg_temp.tf_assert(not exists (select 1 from public.bookings where student_id = sb and teacher_id = t_from and status = 'SCHEDULED'), '(B) aula antiga ficou');
  perform pg_temp.tf_assert((select professor_id = t_to from public.profiles where id = sb), '(B) vínculo não passou');
  perform pg_temp.tf_assert((select count(*) = 2 from public.teacher_transfers where id in (tra, trc) and status = 'ACCEPTED'), '(D) rotina antecipou (A)/(C)');

  -- Início chegou para a (A): o caminho de sempre continua valendo.
  update public.teacher_transfers set cutover_date = today where id = tra;
  perform public.apply_teacher_transfer(tra);
  perform pg_temp.tf_assert((select status = 'APPLIED' from public.teacher_transfers where id = tra), 'troca no dia do início não aplicou');

  perform pg_temp.tf_assert(not has_function_privilege('authenticated', 'private.teacher_transfer_old_lessons_before_cutover(uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'private.teacher_transfer_old_lessons_before_cutover(uuid)', 'EXECUTE'), 'helper exposto');
end;
$test$;
rollback;
