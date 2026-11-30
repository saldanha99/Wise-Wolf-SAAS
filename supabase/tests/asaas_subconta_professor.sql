-- Teste da cobrança do professor na subconta Asaas (migration 20261201010000).
-- Roda como supabase_admin, numa transação desfeita no fim. Sai com erro na
-- primeira falha (ON_ERROR_STOP), então o código de saída do psql vale.
\set ON_ERROR_STOP on
begin;

do $t$
declare
  v_owner uuid;
  v_owner_b uuid;
  v_acc_a uuid; v_acc_b uuid;
  v_learner_a uuid; v_learner_b uuid;
  v_hash_a text := repeat('a', 64);
  v_hash_b text := repeat('b', 64);
  v_res jsonb;
  v_ok boolean;
  v_cus text;
  v_charge uuid;
begin
  -- Dois usuários sem conta pessoal no Hub (a conta pessoal é única por dono).
  select u.id into v_owner from auth.users u
   where not exists (select 1 from public.hub_accounts h where h.owner_user_id = u.id)
   order by u.id limit 1;
  select u.id into v_owner_b from auth.users u
   where not exists (select 1 from public.hub_accounts h where h.owner_user_id = u.id)
     and u.id <> v_owner
   order by u.id limit 1;
  if v_owner is null or v_owner_b is null then raise exception 'precisa de dois usuários sem conta do Hub'; end if;

  insert into public.tenants (id, name, tenant_type, saas_status, slug)
  values ('t-prof-a-test', 'Prof A', 'teacher', 'trial', 't-prof-a-test'),
         ('t-prof-b-test', 'Prof B', 'teacher', 'trial', 't-prof-b-test');

  insert into public.hub_accounts (name, owner_user_id, linked_tenant_id)
  values ('Conta A', v_owner, 't-prof-a-test') returning id into v_acc_a;
  insert into public.hub_accounts (name, owner_user_id, linked_tenant_id)
  values ('Conta B', v_owner_b, 't-prof-b-test') returning id into v_acc_b;
  insert into public.hub_educator_learners (account_id, created_by, display_name)
  values (v_acc_a, v_owner, 'Aluno A') returning id into v_learner_a;
  insert into public.hub_educator_learners (account_id, created_by, display_name)
  values (v_acc_b, v_owner_b, 'Aluno B') returning id into v_learner_b;

  -- 1) Escola não pode virar subconta; tenant "school" também não.
  begin
    perform public.store_teacher_asaas_subaccount('demo-escola', 'sandbox',
      'key_demo_escola_123456', 'acc1', 'wal1', v_hash_a, null);
    raise exception 'FALHA: escola virou subconta';
  exception when sqlstate '23514' then null;
  end;
  begin
    insert into private.tenant_integration_connections (tenant_id, provider, mode, status)
    values ('school-wise-wolf-x', 'asaas', 'PLATFORM_MANAGED_SUBACCOUNT', 'configured');
    raise exception 'FALHA: conexão de subconta fora de tenant teacher';
  exception when sqlstate '23514' or sqlstate '23503' then null;
  end;

  -- 2) Professor A e B gravam as subcontas.
  v_res := public.store_teacher_asaas_subaccount('t-prof-a-test', 'sandbox',
    'sandbox_key_prof_a_0001', 'acc_a', 'wallet_a', v_hash_a, v_owner);
  if v_res ->> 'onboardingStatus' <> 'AWAITING_DOCUMENTS' then raise exception 'FALHA: status inicial'; end if;
  perform public.store_teacher_asaas_subaccount('t-prof-b-test', 'sandbox',
    'sandbox_key_prof_b_0002', 'acc_b', 'wallet_b', v_hash_b, v_owner);
  begin
    perform public.store_teacher_asaas_subaccount('t-prof-a-test', 'sandbox',
      'sandbox_key_prof_a_9999', 'acc_a2', 'wallet_a2', repeat('c', 64), v_owner);
    raise exception 'FALHA: segunda subconta para o mesmo tenant';
  exception when sqlstate '23505' then null;
  end;

  -- 3) Chave fica no Vault, não em texto em tabela nossa.
  if exists (select 1 from private.teacher_asaas_accounts where row_to_json(teacher_asaas_accounts)::text like '%sandbox_key_prof_a%') then
    raise exception 'FALHA: chave em texto na tabela de contas';
  end if;

  -- 4) Resolver: devolve a chave certa por tenant; recusa transferência e escola.
  v_res := public.resolve_teacher_asaas_integration('t-prof-a-test', 'payment.create');
  if v_res ->> 'apiKey' <> 'sandbox_key_prof_a_0001' then raise exception 'FALHA: chave do tenant A'; end if;
  v_res := public.resolve_teacher_asaas_integration('t-prof-b-test', 'payment.create');
  if v_res ->> 'apiKey' <> 'sandbox_key_prof_b_0002' then raise exception 'FALHA: chave do tenant B'; end if;
  begin
    perform public.resolve_teacher_asaas_integration('t-prof-a-test', 'transfer.submit');
    raise exception 'FALHA: transferência liberada';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.resolve_teacher_asaas_integration('school-wise-wolf', 'payment.create');
    raise exception 'FALHA: resolver serviu a escola';
  exception when sqlstate '42501' then null;
  end;

  -- 5) A escola continua como estava (raiz intacta).
  if (select mode from private.tenant_integration_connections
       where tenant_id = 'school-wise-wolf' and provider = 'asaas') <> 'PLATFORM_MANAGED_ROOT' then
    raise exception 'FALHA: conexão da escola mudou';
  end if;

  -- 6) Aluno de B não entra no tenant A.
  begin
    perform public.bind_teacher_asaas_customer('t-prof-a-test', v_learner_b, 'sandbox', 'cus_B1');
    raise exception 'FALHA: aluno de B vinculado em A';
  exception when sqlstate '42501' then null;
  end;
  v_cus := public.bind_teacher_asaas_customer('t-prof-a-test', v_learner_a, 'sandbox', 'cus_A1');
  if v_cus <> 'cus_A1' then raise exception 'FALHA: vínculo A'; end if;
  -- idempotente: segundo vínculo não troca o cliente
  v_cus := public.bind_teacher_asaas_customer('t-prof-a-test', v_learner_a, 'sandbox', 'cus_A2');
  if v_cus <> 'cus_A1' then raise exception 'FALHA: vínculo trocou o cliente'; end if;

  -- 7) Webhook: só o token certo acha o tenant.
  if (public.teacher_asaas_tenant_for_webhook(v_hash_a) ->> 'tenantId') <> 't-prof-a-test' then
    raise exception 'FALHA: token A';
  end if;
  if public.teacher_asaas_tenant_for_webhook(repeat('d', 64)) is not null then
    raise exception 'FALHA: token desconhecido achou tenant';
  end if;
  if public.teacher_asaas_tenant_for_webhook('nao-e-hash') is not null then
    raise exception 'FALHA: token mal formado achou tenant';
  end if;

  -- 8) Cobrança: espelha só cliente vinculado ao tenant; o de B não entra em A.
  v_charge := public.upsert_teacher_student_charge('t-prof-a-test', 'sandbox',
    '{"id":"pay_A1","customer":"cus_A1","value":150,"netValue":148.01,"dueDate":"2026-12-10","billingType":"PIX","status":"PENDING"}'::jsonb,
    'PAYMENT_CREATED');
  if v_charge is null then raise exception 'FALHA: cobrança A não espelhou'; end if;
  v_charge := public.upsert_teacher_student_charge('t-prof-a-test', 'sandbox',
    '{"id":"pay_A1","customer":"cus_A1","value":150,"dueDate":"2026-12-10","billingType":"PIX","status":"RECEIVED","paymentDate":"2026-12-09"}'::jsonb,
    'PAYMENT_RECEIVED');
  if (select status from public.teacher_student_charges where id = v_charge) <> 'RECEIVED' then
    raise exception 'FALHA: atualização da cobrança';
  end if;
  if public.upsert_teacher_student_charge('t-prof-a-test', 'sandbox',
    '{"id":"pay_X","customer":"cus_DESCONHECIDO","value":10,"dueDate":"2026-12-10","status":"PENDING"}'::jsonb,
    'PAYMENT_CREATED') is not null then
    raise exception 'FALHA: cliente de fora espelhado';
  end if;

  -- 9) Idempotência do evento.
  v_ok := public.claim_teacher_asaas_webhook_event('evt_1', 't-prof-a-test', 'PAYMENT_RECEIVED', 'pay_A1');
  if not v_ok then raise exception 'FALHA: primeiro evento'; end if;
  v_ok := public.claim_teacher_asaas_webhook_event('evt_1', 't-prof-a-test', 'PAYMENT_RECEIVED', 'pay_A1');
  if v_ok then raise exception 'FALHA: evento repetido aceito'; end if;
  -- mesmo id de evento em outro tenant é outro evento
  v_ok := public.claim_teacher_asaas_webhook_event('evt_1', 't-prof-b-test', 'PAYMENT_RECEIVED', 'pay_B1');
  if not v_ok then raise exception 'FALHA: evento de B bloqueado pelo de A'; end if;

  -- 10) Navegador não lê nada disso.
  if has_table_privilege('authenticated', 'public.teacher_student_charges', 'select') then
    raise exception 'FALHA: authenticated lê cobranças';
  end if;
  if has_function_privilege('authenticated', 'public.resolve_teacher_asaas_integration(text, text)', 'execute')
    or has_function_privilege('anon', 'public.teacher_asaas_tenant_for_webhook(text)', 'execute') then
    raise exception 'FALHA: função sensível exposta';
  end if;

  raise notice 'OK: subconta do professor — 10 grupos de checagem passaram';
end
$t$;

rollback;
