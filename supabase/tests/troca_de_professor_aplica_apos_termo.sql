\set ON_ERROR_STOP on
-- Troca de professor aplica sozinha depois do termo assinado (30/11/2026).
-- Cobre: (1) todos assinam → APPLIED na hora, aulas recriadas com o novo
-- professor, histórico intacto, audit_logs e aviso com a agenda legível;
-- (2) assinatura faltando → continua PENDING, a varredura não aplica;
-- (3) dupla execução (regra e varredura de novo) → nada duplica;
-- (4) conflito de agenda → não aplica, registra e avisa a gestão uma vez só.
begin;
create or replace function pg_temp.ta_assert(v boolean, m text) returns void language plpgsql as $$
begin if not coalesce(v, false) then raise exception 'troca aplica após termo: %', m; end if; end $$;

do $test$
declare
  tenant text := 'transfer-auto-fixture-' || gen_random_uuid();
  t_from uuid := gen_random_uuid(); t_to uuid := gen_random_uuid(); director uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid(); s4 uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb; tr1 uuid; tr2 uuid; tr3 uuid; term1 uuid; term2 uuid; term3 uuid; h text;
  original_eligibility text; log_id uuid := gen_random_uuid();
  slots_tue jsonb := '[{"day_of_week":"Terça","time_slot":"10:00"},{"day_of_week":"Quinta","time_slot":"10:00"}]';
  slots_wed jsonb := '[{"day_of_week":"Quarta","time_slot":"11:00"}]';
  slots_fri jsonb := '[{"day_of_week":"Sexta","time_slot":"12:00"}]';
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- Agenda legível no aviso "Tudo assinado".
  perform pg_temp.ta_assert(private.teacher_transfer_agenda_text(slots_tue) = 'terças e quintas às 10:00',
    'agenda: ' || private.teacher_transfer_agenda_text(slots_tue));
  perform pg_temp.ta_assert(private.teacher_transfer_agenda_text(
    '[{"day_of_week":"Segunda","time_slot":"18:00"},{"day_of_week":"Quarta","time_slot":"18:00"},{"day_of_week":"Sexta","time_slot":"09:30"}]')
    = 'segundas e quartas às 18:00; sextas às 09:30', 'agenda com dois horários');
  perform pg_temp.ta_assert(private.teacher_transfer_agenda_text('[]') = '', 'agenda vazia');

  insert into public.tenants(id, name, slug, saas_status, school_info) values (tenant, 'Transfer auto fixture', tenant, 'active',
    jsonb_build_object('legalName','Escola Fixture Ltda','cnpj','11222333000181','address','Rua Fixture, 1','email','legal@example.invalid',
      'phone','5511999999999','city','Cidade Fixture','state','SP','legalRepresentativeName','Diretor Fixture',
      'legalRepresentativeSignaturePath', tenant || '/legal-representative-signature/00000000-0000-4000-8000-000000000001.png'));
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data)
    select id, id || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}' from unnest(array[t_from, t_to, director, s1, s2, s3, s4]) f(id);
  update public.profiles set tenant_id = tenant,
    full_name = case id when t_from then 'Bia Origem' when t_to then 'Davi Destino' when director then 'Diretor Fixture'
      when s1 then 'Aluno Um' when s2 then 'Aluno Dois' when s3 then 'Aluno Tres' else 'Aluno Quatro' end,
    role = case when id in (t_from, t_to) then 'TEACHER' when id = director then 'SCHOOL_ADMIN' else 'STUDENT' end,
    is_test_account = true,
    phone = case id when t_from then '11988880001' when t_to then '11988880002' else null end,
    teachers_group_id = case when id = director then '120363000000000001@g.us' else null end,
    status = 'Ativo', lifecycle_status = 'active', contract_accepted = true, hourly_rate = 8
  where id = any(array[t_from, t_to, director, s1, s2, s3, s4]);
  insert into public.tenant_memberships(user_id, tenant_id, role, status, is_primary)
    select id, tenant_id, role, 'ACTIVE', true from public.profiles where tenant_id = tenant
    on conflict (user_id, tenant_id) do update set role = excluded.role, status = 'ACTIVE';
  insert into public.tenant_user_contexts(user_id, tenant_id) select id, tenant_id from public.profiles where tenant_id = tenant
    on conflict (user_id) do update set tenant_id = excluded.tenant_id;
  -- Fixture não recebe mensagem de verdade: a elegibilidade só é trocada nesta transação.
  original_eligibility := pg_get_functiondef('public.teacher_opportunity_recipient_eligible(text,uuid)'::regprocedure);
  execute $stub$create or replace function public.teacher_opportunity_recipient_eligible(p_tenant text,p_teacher uuid) returns boolean language sql stable security definer set search_path='' as $body$ select exists(select 1 from public.profiles p join public.tenant_memberships m on m.user_id=p.id and m.tenant_id=p.tenant_id and m.status='ACTIVE' and m.role='TEACHER' where p.id=p_teacher and p.tenant_id=p_tenant and p.role='TEACHER' and p.lifecycle_status='active' and p.status='Ativo') $body$ $stub$;
  insert into private.teacher_service_identities(tenant_id, teacher_id, identity) values
    (tenant, t_to, '{"kind":"INDIVIDUAL","companyName":"Davi Destino (pessoa física, autônomo)","cnpj":"não se aplica (pessoa física)","companyAddress":"Rua do Professor, 10","representativeCpf":"52998224725","representativeHasAuthority":true}');

  -- Alunos com o professor de origem (antes de ligar o termo, como os antigos).
  update public.profiles set professor_id = t_from where id in (s1, s2, s3, s4);
  insert into public.bookings(tenant_id, teacher_id, student_id, day_of_week, time_slot, start_date, status) values
    (tenant, t_from, s1, 'Terça', '10:00', today - 60, 'SCHEDULED'),
    (tenant, t_from, s1, 'Quinta', '10:00', today - 60, 'SCHEDULED'),
    (tenant, t_from, s2, 'Quarta', '11:00', today - 60, 'SCHEDULED'),
    (tenant, t_from, s3, 'Sexta', '12:00', today - 60, 'SCHEDULED');
  insert into public.class_logs(id, tenant_id, teacher_id, student_id, class_date, approval_status)
    values (log_id, tenant, t_from, s1, today - 7, 'APPROVED');
  insert into public.teacher_availability(tenant_id, teacher_id, day_of_week, start_time, end_time) values
    (tenant, t_to, 2, '10:00', '10:30'), (tenant, t_to, 4, '10:00', '10:30'),
    (tenant, t_to, 3, '11:00', '11:30'), (tenant, t_to, 5, '12:00', '12:30');
  insert into private.teacher_student_term_policy(tenant_id, enabled) values (tenant, true);

  -- A gestão agenda as três trocas (mesmos horários): todas nascem PENDING com termo.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
  r := public.admin_schedule_student_transfer(s1, t_to, slots_tue, today, 'Professora de origem saiu da escola', gen_random_uuid());
  tr1 := (r->>'transfer_id')::uuid;
  r := public.admin_schedule_student_transfer(s2, t_to, slots_wed, today, 'Professora de origem saiu da escola', gen_random_uuid());
  tr2 := (r->>'transfer_id')::uuid;
  r := public.admin_schedule_student_transfer(s3, t_to, slots_fri, today, 'Professora de origem saiu da escola', gen_random_uuid());
  tr3 := (r->>'transfer_id')::uuid;
  perform pg_temp.ta_assert((select count(*) = 3 from public.teacher_transfers where id in (tr1, tr2, tr3) and status = 'PENDING'),
    'trocas não nasceram PENDING à espera do termo');
  select id into term1 from private.teacher_student_terms where source_kind = 'TRANSFER' and source_id = tr1;
  select id into term2 from private.teacher_student_terms where source_kind = 'TRANSFER' and source_id = tr2;
  select id into term3 from private.teacher_student_terms where source_kind = 'TRANSFER' and source_id = tr3;
  perform pg_temp.ta_assert(term1 is not null and term2 is not null and term3 is not null, 'termos da troca não preparados');

  -- (1) Escola e novo professor assinam: aplica sozinha, sem família (mesmos horários).
  select content_hash into h from private.teacher_student_terms where id = term1;
  r := public.teacher_student_terms('sign', term1, jsonb_build_object('content_hash', h, 'typed_name', 'Diretor Fixture', 'accepted', true, 'has_authority', true));
  perform pg_temp.ta_assert((select status = 'PENDING' from public.teacher_transfers where id = tr1), 'aplicou só com a escola');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t_to, 'role', 'authenticated')::text, true);
  r := public.teacher_student_terms('sign', term1, jsonb_build_object('content_hash', h, 'typed_name', 'Davi Destino', 'accepted', true, 'has_authority', true));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform pg_temp.ta_assert((select status = 'EXECUTED' from private.teacher_student_terms where id = term1), 'termo não executou: ' || r::text);
  perform pg_temp.ta_assert((select status = 'APPLIED' from public.teacher_transfers where id = tr1), 'troca assinada não aplicou sozinha');
  perform pg_temp.ta_assert((select professor_id = t_to from public.profiles where id = s1), 'vínculo não passou ao novo professor');
  perform pg_temp.ta_assert((select count(*) = 2 from public.bookings where student_id = s1 and teacher_id = t_to and status = 'SCHEDULED' and date is null),
    'aulas futuras não recriadas com o novo professor');
  perform pg_temp.ta_assert(not exists (select 1 from public.bookings where student_id = s1 and teacher_id = t_from and status = 'SCHEDULED'),
    'aula fixa ficou com o professor de origem');
  perform pg_temp.ta_assert((select teacher_id = t_from from public.class_logs where id = log_id), 'histórico de aula mudou de professor');
  perform pg_temp.ta_assert((select count(*) = 1 from public.audit_logs where action = 'teacher_transfer_auto_applied' and resource_id = tr1::text),
    'aplicação automática sem registro em audit_logs');
  perform pg_temp.ta_assert(exists (select 1 from public.notification_queue where idempotency_key = format('teacher-transfer:%s:applied:to', tr1)
      and message_body like '%📅 terças e quintas às 10:00, a partir de ' || to_char(today, 'DD/MM') || '%'),
    'aviso "Tudo assinado" sem a agenda legível');
  perform pg_temp.ta_assert(not exists (select 1 from public.notification_queue where idempotency_key = format('teacher-transfer:%s:applied:to', tr1)
      and message_body like '%📅 ,%'), 'agenda em branco no aviso');

  -- (2) Só a escola assinou: continua PENDING, a regra e a varredura não aplicam.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
  select content_hash into h from private.teacher_student_terms where id = term2;
  r := public.teacher_student_terms('sign', term2, jsonb_build_object('content_hash', h, 'typed_name', 'Diretor Fixture', 'accepted', true, 'has_authority', true));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform pg_temp.ta_assert(private.teacher_transfer_auto_apply(tr2, 'test')->>'state' = 'term_pending', 'regra aplicou sem a assinatura do professor');
  perform private.teacher_transfer_auto_apply_sweep();
  perform pg_temp.ta_assert((select status = 'PENDING' from public.teacher_transfers where id = tr2), 'troca sem assinatura saiu de PENDING');
  perform pg_temp.ta_assert((select professor_id = t_from from public.profiles where id = s2), 'aluno mudou de professor sem o termo');

  -- (3) Dupla execução: nada duplica.
  perform pg_temp.ta_assert(private.teacher_transfer_auto_apply(tr1, 'test')->>'state' = 'already_applied', 'segunda execução não reconheceu a troca aplicada');
  perform private.teacher_transfer_auto_apply_sweep();
  perform private.teacher_transfer_auto_apply_sweep();
  perform pg_temp.ta_assert((select count(*) = 2 from public.bookings where student_id = s1 and teacher_id = t_to and status = 'SCHEDULED'),
    'dupla execução recriou aulas');
  perform pg_temp.ta_assert((select count(*) = 1 from public.audit_logs where action = 'teacher_transfer_auto_applied' and resource_id = tr1::text),
    'dupla execução duplicou o registro');
  perform pg_temp.ta_assert((select count(*) = 1 from public.notification_queue where idempotency_key = format('teacher-transfer:%s:applied:to', tr1)),
    'dupla execução duplicou o aviso');

  -- (4) Conflito: o novo professor tirou o horário da disponibilidade antes de assinar.
  delete from public.teacher_availability where tenant_id = tenant and teacher_id = t_to and day_of_week = 5;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
  select content_hash into h from private.teacher_student_terms where id = term3;
  r := public.teacher_student_terms('sign', term3, jsonb_build_object('content_hash', h, 'typed_name', 'Diretor Fixture', 'accepted', true, 'has_authority', true));
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t_to, 'role', 'authenticated')::text, true);
  r := public.teacher_student_terms('sign', term3, jsonb_build_object('content_hash', h, 'typed_name', 'Davi Destino', 'accepted', true, 'has_authority', true));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform pg_temp.ta_assert((select status = 'PENDING' from public.teacher_transfers where id = tr3), 'troca com conflito foi aplicada');
  perform pg_temp.ta_assert((select professor_id = t_from from public.profiles where id = s3), 'aluno com conflito mudou de professor');
  perform pg_temp.ta_assert((select count(*) = 1 from public.bookings where student_id = s3 and teacher_id = t_from and status = 'SCHEDULED'),
    'agenda do aluno com conflito foi mexida');
  perform pg_temp.ta_assert((select count(*) = 1 from public.audit_logs where action = 'teacher_transfer_auto_apply_failed' and resource_id = tr3::text),
    'falha sem registro em audit_logs');
  perform pg_temp.ta_assert((select count(*) = 1 from public.notification_queue where tenant_id = tenant
      and idempotency_key like format('teacher-transfer:%s:auto-apply-failed:%%', tr3)
      and student_phone = '120363000000000001@g.us' and message_body like '%NÃO aplicada%Aluno Tres%já tem aula ou compromisso%'),
    'gestão não foi avisada do conflito');
  perform private.teacher_transfer_auto_apply_sweep();
  perform pg_temp.ta_assert((select count(*) = 1 from public.notification_queue where tenant_id = tenant
      and idempotency_key like format('teacher-transfer:%s:auto-apply-failed:%%', tr3)), 'varredura repetiu o aviso de falha');
  perform pg_temp.ta_assert((select count(*) = 1 from public.audit_logs where action = 'teacher_transfer_auto_apply_failed' and resource_id = tr3::text),
    'varredura repetiu o registro de falha');

  -- Conflito resolvido: a próxima varredura aplica.
  insert into public.teacher_availability(tenant_id, teacher_id, day_of_week, start_time, end_time) values (tenant, t_to, 5, '12:00', '12:30');
  perform private.teacher_transfer_auto_apply_sweep();
  perform pg_temp.ta_assert((select status = 'APPLIED' from public.teacher_transfers where id = tr3), 'varredura não aplicou depois do conflito resolvido');

  -- Nada exposto ao navegador.
  perform pg_temp.ta_assert(not has_function_privilege('authenticated', 'private.teacher_transfer_auto_apply(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'private.teacher_transfer_auto_apply_sweep()', 'EXECUTE'), 'regra exposta a anon/authenticated');
  perform pg_temp.ta_assert(exists (select 1 from cron.job where jobname = 'wisewolf-teacher-transfer-auto-apply' and active), 'varredura sem cron');

  execute original_eligibility;
end;
$test$;
rollback;
