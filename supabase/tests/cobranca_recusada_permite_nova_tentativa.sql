-- Cobrança recusada pelo Asaas (HTTP 4xx, nada criado) libera nova tentativa;
-- resultado incerto, criado ou em andamento continua travado.
begin;

do $$
declare
  v_tenant text := 'school-wise-wolf';
  v_key text := 'subscription:teste-recusa-' || gen_random_uuid()::text;
  v_ref text := 'tenant:school-wise-wolf:teste-recusa:' || gen_random_uuid()::text;
  v_fp text := repeat('b', 64);
  v_token uuid := gen_random_uuid();
  v_claim jsonb;
  v_result jsonb;
  v_attempt uuid;
begin
  -- 1. Tentativa recusada (cartão recusado): vira FAILED com HTTP 400.
  v_claim := public.claim_asaas_provider_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key, v_ref, v_fp, v_token, 300);
  v_attempt := (v_claim ->> 'attempt_id')::uuid;
  perform public.mark_asaas_provider_creation_submitting(v_attempt, v_token);
  perform public.record_asaas_provider_creation_state(v_attempt, v_token, 'FAILED', null, null, 400,
    'provider_subscription_creation_rejected | invalid_creditCard: Transação não autorizada', null);

  -- Sem a reabertura, a mesma chave pede revisão para sempre.
  v_claim := public.claim_asaas_provider_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key, v_ref, v_fp, gen_random_uuid(), 300);
  if v_claim ->> 'action' <> 'REVIEW_REQUIRED' then
    raise exception 'esperava REVIEW_REQUIRED antes de reabrir, veio %', v_claim;
  end if;

  v_result := public.reopen_rejected_asaas_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key);
  if coalesce((v_result ->> 'reopened')::boolean, false) is not true then
    raise exception 'recusa definitiva deveria reabrir: %', v_result;
  end if;
  if not exists (select 1 from private.asaas_rejected_creation_archive where logical_key = v_key) then
    raise exception 'a tentativa recusada deveria ficar arquivada';
  end if;

  -- Nova tentativa liberada, com outro pacote (outro cartão).
  v_claim := public.claim_asaas_provider_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key, v_ref, repeat('c', 64), gen_random_uuid(), 300);
  if v_claim ->> 'action' <> 'SUBMIT_ONCE' then
    raise exception 'depois de reabrir esperava SUBMIT_ONCE, veio %', v_claim;
  end if;

  -- 2. Resultado incerto (409) não reabre.
  v_key := 'subscription:teste-incerto-' || gen_random_uuid()::text;
  v_token := gen_random_uuid();
  v_claim := public.claim_asaas_provider_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key, v_ref || ':2', v_fp, v_token, 300);
  perform public.mark_asaas_provider_creation_submitting((v_claim ->> 'attempt_id')::uuid, v_token);
  perform public.record_asaas_provider_creation_state((v_claim ->> 'attempt_id')::uuid, v_token, 'FAILED', null, null, 409, 'conflito', null);
  v_result := public.reopen_rejected_asaas_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key);
  if coalesce((v_result ->> 'reopened')::boolean, false) then
    raise exception '409 não é recusa definitiva e não pode reabrir: %', v_result;
  end if;

  -- 3. Criado no Asaas não reabre.
  v_key := 'subscription:teste-criado-' || gen_random_uuid()::text;
  v_token := gen_random_uuid();
  v_claim := public.claim_asaas_provider_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key, v_ref || ':3', v_fp, v_token, 300);
  perform public.mark_asaas_provider_creation_submitting((v_claim ->> 'attempt_id')::uuid, v_token);
  perform public.record_asaas_provider_creation_state((v_claim ->> 'attempt_id')::uuid, v_token, 'SUCCEEDED', 'sub_teste', null, 200, null, null);
  v_result := public.reopen_rejected_asaas_creation(v_tenant, 'SUBSCRIPTION_CREATE', v_key);
  if coalesce((v_result ->> 'reopened')::boolean, false) then
    raise exception 'cobrança criada não pode reabrir: %', v_result;
  end if;

  -- 4. Sem tentativa: nada a fazer.
  v_result := public.reopen_rejected_asaas_creation(v_tenant, 'SUBSCRIPTION_CREATE', 'subscription:nao-existe');
  if v_result ->> 'reason' <> 'sem_tentativa' then
    raise exception 'esperava sem_tentativa, veio %', v_result;
  end if;
end $$;

-- Só a chave de serviço chama.
do $$
begin
  if has_function_privilege('authenticated', 'public.reopen_rejected_asaas_creation(text, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.reopen_rejected_asaas_creation(text, text, text)', 'EXECUTE') then
    raise exception 'reopen_rejected_asaas_creation não pode ser chamada por usuário logado ou anônimo';
  end if;
end $$;

rollback;
