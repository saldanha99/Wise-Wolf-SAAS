\set ON_ERROR_STOP on
begin;
-- Baixa manual de TREINAMENTO (migration 20261130130000): a direção lança o
-- treinamento dado como aula. Vira class_log TREINAMENTO do professor que
-- treinou (agenda/histórico), entra na prévia e no fechamento por R$ 16,00 para
-- quem é trainer, sem duplicar e sem aviso. Identidades isoladas; rollback.
create or replace function pg_temp.bt_assert(v boolean, m text) returns void language plpgsql as $$
begin if not coalesce(v, false) then raise exception 'baixa manual treinamento: %', m; end if; end $$;

do $test$
declare
  tenant text := 'manual-training-' || gen_random_uuid();
  adm uuid := gen_random_uuid();
  trainer uuid := gen_random_uuid();
  comum uuid := gen_random_uuid();
  aluno uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  d date := today - 2;
  m text := to_char(today - 2, 'YYYY-MM');
  result jsonb;
  e uuid;
  failed boolean;
  q_before bigint;
begin
  perform set_config('request.headers', '{}', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  insert into public.tenants(id, name) values (tenant, 'BT fixture');
  insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data)
    select id, id || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}'
      from unnest(array[adm, trainer, comum, aluno]) as f(id);
  update public.profiles set tenant_id = tenant, role = 'SCHOOL_ADMIN', full_name = 'BT Direção', status = 'Ativo', lifecycle_status = 'active', is_test_account = true where id = adm;
  update public.profiles set tenant_id = tenant, role = 'TEACHER', full_name = 'BT Trainer', status = 'Ativo', lifecycle_status = 'active', hourly_rate = 8, is_trainer = true, is_test_account = true where id = trainer;
  update public.profiles set tenant_id = tenant, role = 'TEACHER', full_name = 'BT Comum', status = 'Ativo', lifecycle_status = 'active', hourly_rate = 8, is_test_account = true where id = comum;
  update public.profiles set tenant_id = tenant, role = 'STUDENT', full_name = 'BT Aluno', status = 'Ativo', lifecycle_status = 'active', is_test_account = true where id = aluno;
  insert into public.tenant_memberships(tenant_id, user_id, role, status)
    select tenant_id, id, role, 'ACTIVE' from public.profiles where id = any(array[adm, trainer, comum, aluno])
    on conflict (tenant_id, user_id) do update set role = excluded.role, status = 'ACTIVE';

  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  select count(*) into q_before from public.notification_queue where tenant_id = tenant;

  -- Trainer: R$ 16,00, class_log TREINAMENTO, entra na folha e no relatório do fechamento.
  result := public.create_manual_lesson_entry(trainer, 'TREINAMENTO', d, '21:00', 1, null, 'BT Professor novo', 'Treinamento dado ao professor novo; convite não aceito pelo link');
  e := (result ->> 'id')::uuid;
  perform pg_temp.bt_assert((result ->> 'valor')::numeric = 16, 'trainer: valor ' || coalesce(result ->> 'valor', 'nulo'));
  perform pg_temp.bt_assert(exists(select 1 from public.class_logs cl join public.manual_lesson_entry_logs l on l.class_log_id = cl.id
     where l.entry_id = e and cl.subtype = 'TREINAMENTO' and cl.teacher_id = trainer and cl.class_date = d
       and cl.start_time = '21:00' and cl.presence = 'COMPLETED' and cl.student_id is null), 'trainer: class_log TREINAMENTO');
  perform pg_temp.bt_assert((select coalesce(sum(rate_efetivo), 0) from public.v_payable_class_logs where teacher_id = trainer) = 16, 'trainer: folha');
  perform pg_temp.bt_assert(((public.get_teacher_closing_report(trainer, m) -> 'resumo' ->> 'valor_total')::numeric) = 16, 'trainer: relatorio do fechamento');

  -- Mesmo treinamento duas vezes: recusa.
  failed := false;
  begin perform public.create_manual_lesson_entry(trainer, 'TREINAMENTO', d, '20:00', 1, null, 'bt professor novo', 'Mesmo treinamento lançado de novo');
  exception when others then failed := sqlerrm = 'ja_lancado_para_esta_pessoa'; end;
  perform pg_temp.bt_assert(failed, 'duplicou o treinamento');

  -- Treinamento é de professor, não de aluno.
  failed := false;
  begin perform public.create_manual_lesson_entry(trainer, 'TREINAMENTO', d, '19:00', 1, aluno, null, 'Treinamento com aluno no lugar do nome');
  exception when others then failed := sqlerrm = 'treinamento_sem_nome'; end;
  perform pg_temp.bt_assert(failed, 'aceitou treinamento com aluno');

  -- Quem não é trainer recebe a própria tarifa.
  result := public.create_manual_lesson_entry(comum, 'TREINAMENTO', d, '21:00', 1, null, 'BT Outra professora nova', 'Treinamento dado por quem não é trainer');
  perform pg_temp.bt_assert((result ->> 'valor')::numeric = 8, 'nao trainer: valor ' || coalesce(result ->> 'valor', 'nulo'));

  -- Tipos antigos continuam.
  result := public.create_manual_lesson_entry(comum, 'TESTE_ORAL', d, '10:00', 1, null, 'BT Pessoa de fora', 'Prova oral de quem não é aluno');
  perform pg_temp.bt_assert((result ->> 'ok')::boolean, 'teste oral continua');

  -- Nenhum aviso.
  perform pg_temp.bt_assert((select count(*) from public.notification_queue where tenant_id = tenant) = q_before, 'gerou aviso');

  -- Cancelar tira o valor.
  perform public.cancel_manual_lesson_entry(e, 'Lançado no professor errado');
  perform pg_temp.bt_assert((select coalesce(sum(rate_efetivo), 0) from public.v_payable_class_logs where teacher_id = trainer) = 0, 'cancelar: valor ficou');

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
end;
$test$;
rollback;
