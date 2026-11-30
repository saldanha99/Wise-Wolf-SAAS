-- Fase 6 do plano-professor-completo: cobrança do professor na SUBCONTA Asaas dele.
--
-- Caminho NOVO e separado. A cobrança da escola (PLATFORM_MANAGED_ROOT do
-- school-wise-wolf, resolve_tenant_integration_for_service, asaas-webhook) não
-- muda em nada. Aqui:
--   * a conexão Asaas do tenant `teacher` pode ser PLATFORM_MANAGED_SUBACCOUNT;
--   * a chave da subconta fica no Vault (mesmo registro tenant_secret_registry);
--   * o cliente Asaas do aluno é por (tenant, aluno do Hub), nunca o id global do
--     perfil (o motivo do cadeado no broker);
--   * o webhook de cada subconta autentica por um token próprio, guardado só como
--     hash, e cai numa tabela de cobranças do professor;
--   * nenhuma finalidade de transferência: o dinheiro do professor não é movido
--     por nós.
-- Só aditiva. Rollback no fim do arquivo (comentado).

begin;

-- 1) Vínculo da conta do Hub com o tenant operacional (agenda, cobrança,
--    WhatsApp). A Fase 1 do Hub usa a mesma coluna; `if not exists` evita colisão.
alter table public.hub_accounts
  add column if not exists linked_tenant_id text
    references public.tenants(id) on delete restrict;
create unique index if not exists hub_accounts_linked_tenant_id_key
  on public.hub_accounts (linked_tenant_id)
  where linked_tenant_id is not null;

-- 2) A conexão Asaas passa a aceitar a subconta, só fora da escola raiz.
alter table private.tenant_integration_connections
  drop constraint tenant_integration_connections_mode_check;
alter table private.tenant_integration_connections
  add constraint tenant_integration_connections_mode_check check (
    provider = 'evolution'
      and mode = any (array['PLATFORM_MANAGED', 'TENANT_BYOK', 'DISABLED'])
    or provider = 'asaas' and (
      mode = 'DISABLED'
      or mode = 'PLATFORM_MANAGED_ROOT' and tenant_id = 'school-wise-wolf'
      or mode = 'PLATFORM_MANAGED_SUBACCOUNT' and tenant_id <> 'school-wise-wolf'
    )
    or provider = any (array['openai', 'openrouter'])
      and mode = any (array['PLATFORM_MANAGED', 'TENANT_BYOK', 'DISABLED'])
  );

-- Subconta só em tenant do tipo professor (CHECK não pode olhar outra tabela).
create or replace function private.asaas_subaccount_requires_teacher_tenant()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.provider = 'asaas'
    and new.mode = 'PLATFORM_MANAGED_SUBACCOUNT'
    and not exists (
      select 1 from public.tenants t
       where t.id = new.tenant_id and t.tenant_type = 'teacher'
    )
  then
    raise exception 'asaas_subaccount_requires_teacher_tenant'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_asaas_subaccount_requires_teacher_tenant
  on private.tenant_integration_connections;
create trigger trg_asaas_subaccount_requires_teacher_tenant
  before insert or update of mode, tenant_id
  on private.tenant_integration_connections
  for each row execute function private.asaas_subaccount_requires_teacher_tenant();

-- 3) A subconta do professor (sem segredo aqui: a chave está no Vault).
create table if not exists private.teacher_asaas_accounts (
  tenant_id text primary key references public.tenants(id) on delete restrict,
  environment text not null check (environment in ('sandbox', 'production')),
  asaas_account_id text not null,
  wallet_id text not null,
  webhook_token_sha256 text not null check (webhook_token_sha256 ~ '^[0-9a-f]{64}$'),
  onboarding_status text not null default 'PENDING'
    check (onboarding_status in ('PENDING', 'AWAITING_DOCUMENTS', 'APPROVED', 'REJECTED', 'DISABLED')),
  onboarding_checked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (environment, asaas_account_id),
  unique (webhook_token_sha256)
);
alter table private.teacher_asaas_accounts enable row level security;

-- 4) Cliente Asaas do aluno, por tenant e por aluno do Hub.
create table if not exists private.teacher_asaas_customers (
  tenant_id text not null references public.tenants(id) on delete restrict,
  learner_id uuid not null references public.hub_educator_learners(id) on delete restrict,
  environment text not null check (environment in ('sandbox', 'production')),
  asaas_customer_id text not null check (asaas_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now(),
  primary key (tenant_id, learner_id, environment),
  unique (tenant_id, environment, asaas_customer_id)
);
alter table private.teacher_asaas_customers enable row level security;

-- 5) Cobranças dos alunos do professor (espelho do Asaas, atualizado pelo webhook).
create table if not exists public.teacher_student_charges (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete restrict,
  learner_id uuid not null references public.hub_educator_learners(id) on delete restrict,
  environment text not null check (environment in ('sandbox', 'production')),
  asaas_payment_id text not null check (asaas_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  asaas_subscription_id text check (asaas_subscription_id is null or asaas_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  value numeric(12, 2) not null check (value > 0),
  net_value numeric(12, 2),
  due_date date not null,
  billing_type text,
  status text not null,
  invoice_url text,
  paid_at timestamptz,
  description text,
  last_event text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, environment, asaas_payment_id)
);
create index if not exists teacher_student_charges_tenant_due_idx
  on public.teacher_student_charges (tenant_id, due_date);
alter table public.teacher_student_charges enable row level security;
-- Sem policy para o navegador: a leitura sai por edge function/RPC que confere
-- o dono do tenant. A Fase 1 do Hub pode trocar por policy com o helper dela.
revoke all on public.teacher_student_charges from anon, authenticated;

-- 6) Webhook: idempotência por evento.
create table if not exists private.teacher_asaas_webhook_events (
  event_id text primary key,
  tenant_id text not null references public.tenants(id) on delete restrict,
  event_type text not null,
  asaas_payment_id text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_code text
);
alter table private.teacher_asaas_webhook_events enable row level security;

-- 7) Gravar a subconta: Vault + registro + conexão + linha da conta, numa
--    transação. Só service_role (a edge function confere o dono antes).
create or replace function public.store_teacher_asaas_subaccount(
  p_tenant_id text,
  p_environment text,
  p_api_key text,
  p_asaas_account_id text,
  p_wallet_id text,
  p_webhook_token_sha256 text,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_secret_id uuid;
  v_existing uuid;
  v_name text := 'tenant-integration:' || p_tenant_id || ':asaas';
begin
  if p_environment not in ('sandbox', 'production')
    or p_api_key is null or length(p_api_key) not between 16 and 4096
    or nullif(btrim(coalesce(p_asaas_account_id, '')), '') is null
    or nullif(btrim(coalesce(p_wallet_id, '')), '') is null
    or coalesce(p_webhook_token_sha256, '') !~ '^[0-9a-f]{64}$'
  then
    raise exception 'invalid_teacher_subaccount' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.tenants t
     where t.id = p_tenant_id and t.tenant_type = 'teacher'
  ) then
    raise exception 'asaas_subaccount_requires_teacher_tenant' using errcode = '23514';
  end if;
  if exists (select 1 from private.teacher_asaas_accounts a where a.tenant_id = p_tenant_id) then
    raise exception 'teacher_subaccount_already_exists' using errcode = '23505';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_tenant_id || ':asaas', 0)
  );

  select r.vault_secret_id into v_existing
    from private.tenant_secret_registry r
   where r.tenant_id = p_tenant_id and r.provider = 'asaas'
   for update;
  if v_existing is null then
    select vault.create_secret(p_api_key, v_name, 'Teacher Asaas subaccount key', null)
      into v_secret_id;
  else
    perform vault.update_secret(v_existing, p_api_key, v_name, 'Teacher Asaas subaccount key', null);
    v_secret_id := v_existing;
  end if;

  insert into private.tenant_secret_registry (
    tenant_id, provider, vault_secret_id, environment, status,
    secret_last_four, account_label, last_validated_at, created_by, updated_by, updated_at
  ) values (
    p_tenant_id, 'asaas', v_secret_id, p_environment, 'healthy',
    right(p_api_key, 4), 'Subconta do professor', now(), p_actor_id, p_actor_id, now()
  )
  on conflict (tenant_id, provider) do update
    set vault_secret_id = excluded.vault_secret_id,
        environment = excluded.environment,
        status = 'healthy',
        secret_last_four = excluded.secret_last_four,
        account_label = excluded.account_label,
        last_validated_at = now(),
        updated_by = excluded.updated_by,
        updated_at = now();

  insert into private.tenant_integration_connections (tenant_id, provider, mode, status, connection_config)
  values (p_tenant_id, 'asaas', 'PLATFORM_MANAGED_SUBACCOUNT', 'configured', '{}'::jsonb)
  on conflict (tenant_id, provider) do update
    set mode = 'PLATFORM_MANAGED_SUBACCOUNT',
        status = 'configured',
        connection_config = '{}'::jsonb,
        version = private.tenant_integration_connections.version + 1,
        last_error_code = null,
        updated_at = now();

  insert into private.teacher_asaas_accounts (
    tenant_id, environment, asaas_account_id, wallet_id, webhook_token_sha256,
    onboarding_status, created_by
  ) values (
    p_tenant_id, p_environment, p_asaas_account_id, p_wallet_id, p_webhook_token_sha256,
    'AWAITING_DOCUMENTS', p_actor_id
  );

  insert into public.tenant_configuration_audit (tenant_id, actor_id, actor_role, action, section, changes)
  values (
    p_tenant_id, p_actor_id, 'SCHOOL_ADMIN', 'credential_configured', 'integrations',
    jsonb_build_object('provider', 'asaas', 'mode', 'PLATFORM_MANAGED_SUBACCOUNT', 'environment', p_environment)
  );

  return jsonb_build_object(
    'tenantId', p_tenant_id,
    'environment', p_environment,
    'walletId', p_wallet_id,
    'onboardingStatus', 'AWAITING_DOCUMENTS'
  );
end;
$$;

-- 8) Resolver da subconta: devolve a chave só para finalidades de cobrança de
--    aluno. Sem transferência, sem tenant da escola, sem tenant suspenso.
create or replace function public.resolve_teacher_asaas_integration(
  p_tenant_id text,
  p_purpose text
) returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_conn private.tenant_integration_connections%rowtype;
  v_reg private.tenant_secret_registry%rowtype;
  v_key text;
begin
  if p_purpose is null or p_purpose not in (
    'customer.create', 'customer.read', 'customer.update',
    'payment.create', 'payment.read', 'payment.update', 'payment.delete',
    'subscription.create', 'subscription.read', 'subscription.update', 'subscription.delete',
    'account.read', 'payment.event'
  ) then
    raise exception 'integration_request_not_allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.tenants t where t.id = p_tenant_id and t.tenant_type = 'teacher'
  ) then
    raise exception 'integration_capability_unavailable' using errcode = '42501';
  end if;
  -- Ler o estado de um pagamento que chegou pelo webhook continua permitido com
  -- o tenant suspenso (o dinheiro é do professor); criar cobrança não.
  if p_purpose not in ('payment.event', 'payment.read', 'account.read')
    and not private.tenant_is_operational(p_tenant_id)
  then
    raise exception 'integration_capability_unavailable' using errcode = '42501';
  end if;

  select c.* into v_conn
    from private.tenant_integration_connections c
   where c.tenant_id = p_tenant_id and c.provider = 'asaas';
  if not found or v_conn.mode <> 'PLATFORM_MANAGED_SUBACCOUNT' or v_conn.status = 'disabled' then
    raise exception 'integration_connection_unavailable' using errcode = '55000';
  end if;

  select r.* into v_reg
    from private.tenant_secret_registry r
   where r.tenant_id = p_tenant_id and r.provider = 'asaas';
  if not found or v_reg.status <> 'healthy' then
    raise exception 'integration_connection_unavailable' using errcode = '55000';
  end if;

  select s.decrypted_secret into v_key
    from vault.decrypted_secrets s
   where s.id = v_reg.vault_secret_id;
  if v_key is null then
    raise exception 'integration_connection_unavailable' using errcode = '55000';
  end if;

  return jsonb_build_object(
    'integrationId', v_conn.id,
    'tenantId', p_tenant_id,
    'provider', 'asaas',
    'mode', 'PLATFORM_MANAGED_SUBACCOUNT',
    'version', v_conn.version,
    'environment', v_reg.environment,
    'apiKey', v_key
  );
end;
$$;

-- 9) Webhook: token (hash) -> tenant. Sem o token certo, nada.
create or replace function public.teacher_asaas_tenant_for_webhook(p_token_sha256 text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object('tenantId', a.tenant_id, 'environment', a.environment)
    from private.teacher_asaas_accounts a
   where p_token_sha256 ~ '^[0-9a-f]{64}$'
     and a.webhook_token_sha256 = p_token_sha256
     and a.onboarding_status <> 'DISABLED';
$$;

-- 10) Estado da subconta (sem segredo) e atualização do cadastro no Asaas.
create or replace function public.teacher_asaas_account_status(p_tenant_id text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'tenantId', a.tenant_id,
    'environment', a.environment,
    'walletId', a.wallet_id,
    'onboardingStatus', a.onboarding_status,
    'onboardingCheckedAt', a.onboarding_checked_at,
    'createdAt', a.created_at
  )
    from private.teacher_asaas_accounts a
   where a.tenant_id = p_tenant_id;
$$;

create or replace function public.set_teacher_asaas_onboarding_status(
  p_tenant_id text,
  p_status text
) returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if p_status not in ('PENDING', 'AWAITING_DOCUMENTS', 'APPROVED', 'REJECTED') then
    raise exception 'invalid_onboarding_status' using errcode = '22023';
  end if;
  update private.teacher_asaas_accounts
     set onboarding_status = p_status,
         onboarding_checked_at = now(),
         updated_at = now()
   where tenant_id = p_tenant_id
     and onboarding_status <> 'DISABLED';
  update private.tenant_integration_connections
     set status = case when p_status = 'APPROVED' then 'healthy' else 'configured' end,
         updated_at = now()
   where tenant_id = p_tenant_id
     and provider = 'asaas'
     and mode = 'PLATFORM_MANAGED_SUBACCOUNT';
end;
$$;

-- 11) Aluno do Hub pertence ao tenant? (conta do Hub vinculada ao tenant)
create or replace function private.hub_learner_in_tenant(p_learner_id uuid, p_tenant_id text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.hub_educator_learners l
      join public.hub_accounts a on a.id = l.account_id
     where l.id = p_learner_id
       and a.linked_tenant_id = p_tenant_id
  );
$$;

create or replace function public.teacher_asaas_customer_for_learner(
  p_tenant_id text,
  p_learner_id uuid,
  p_environment text
) returns text
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v text;
begin
  if not private.hub_learner_in_tenant(p_learner_id, p_tenant_id) then
    raise exception 'learner_not_in_tenant' using errcode = '42501';
  end if;
  select c.asaas_customer_id into v
    from private.teacher_asaas_customers c
   where c.tenant_id = p_tenant_id
     and c.learner_id = p_learner_id
     and c.environment = p_environment;
  return v;
end;
$$;

create or replace function public.bind_teacher_asaas_customer(
  p_tenant_id text,
  p_learner_id uuid,
  p_environment text,
  p_asaas_customer_id text
) returns text
language plpgsql
security definer
set search_path to ''
as $$
declare v text;
begin
  if not private.hub_learner_in_tenant(p_learner_id, p_tenant_id) then
    raise exception 'learner_not_in_tenant' using errcode = '42501';
  end if;
  insert into private.teacher_asaas_customers (tenant_id, learner_id, environment, asaas_customer_id)
  values (p_tenant_id, p_learner_id, p_environment, p_asaas_customer_id)
  on conflict (tenant_id, learner_id, environment) do nothing;
  select c.asaas_customer_id into v
    from private.teacher_asaas_customers c
   where c.tenant_id = p_tenant_id and c.learner_id = p_learner_id and c.environment = p_environment;
  return v;
end;
$$;

-- 12) Espelho de uma cobrança (vem do Asaas, relida com a chave da subconta).
create or replace function public.upsert_teacher_student_charge(
  p_tenant_id text,
  p_environment text,
  p_payment jsonb,
  p_event text
) returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_customer text := p_payment ->> 'customer';
  v_learner uuid;
  v_id uuid;
begin
  select c.learner_id into v_learner
    from private.teacher_asaas_customers c
   where c.tenant_id = p_tenant_id
     and c.environment = p_environment
     and c.asaas_customer_id = v_customer;
  if v_learner is null then
    -- Cobrança criada fora do Hub (direto no app do Asaas): não espelha.
    return null;
  end if;

  insert into public.teacher_student_charges as t (
    tenant_id, learner_id, environment, asaas_payment_id, asaas_subscription_id,
    value, net_value, due_date, billing_type, status, invoice_url, paid_at,
    description, last_event, updated_at
  ) values (
    p_tenant_id, v_learner, p_environment, p_payment ->> 'id',
    nullif(p_payment ->> 'subscription', ''),
    (p_payment ->> 'value')::numeric, nullif(p_payment ->> 'netValue', '')::numeric,
    (p_payment ->> 'dueDate')::date, p_payment ->> 'billingType', p_payment ->> 'status',
    p_payment ->> 'invoiceUrl',
    case when nullif(p_payment ->> 'clientPaymentDate', '') is not null
         then (p_payment ->> 'clientPaymentDate')::date::timestamptz
         when nullif(p_payment ->> 'paymentDate', '') is not null
         then (p_payment ->> 'paymentDate')::date::timestamptz end,
    left(p_payment ->> 'description', 500), p_event, now()
  )
  on conflict (tenant_id, environment, asaas_payment_id) do update
    set value = excluded.value,
        net_value = excluded.net_value,
        due_date = excluded.due_date,
        billing_type = excluded.billing_type,
        status = excluded.status,
        invoice_url = excluded.invoice_url,
        paid_at = excluded.paid_at,
        description = excluded.description,
        last_event = excluded.last_event,
        updated_at = now()
  returning t.id into v_id;
  return v_id;
end;
$$;

-- 13) Evento do webhook: devolve false se já foi visto (idempotência).
create or replace function public.claim_teacher_asaas_webhook_event(
  p_event_id text,
  p_tenant_id text,
  p_event_type text,
  p_payment_id text
) returns boolean
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into private.teacher_asaas_webhook_events (event_id, tenant_id, event_type, asaas_payment_id)
  values (p_tenant_id || ':' || p_event_id, p_tenant_id, p_event_type, p_payment_id)
  on conflict (event_id) do nothing;
  return found;
end;
$$;

create or replace function public.finish_teacher_asaas_webhook_event(
  p_event_id text,
  p_tenant_id text,
  p_error_code text
) returns void
language sql
security definer
set search_path to ''
as $$
  update private.teacher_asaas_webhook_events
     set processed_at = case when p_error_code is null then now() end,
         error_code = p_error_code
   where event_id = p_tenant_id || ':' || p_event_id;
$$;

-- Quem falhou pode ser reprocessado: o Asaas reenvia e o evento é liberado.
create or replace function public.release_teacher_asaas_webhook_event(
  p_event_id text,
  p_tenant_id text
) returns void
language sql
security definer
set search_path to ''
as $$
  delete from private.teacher_asaas_webhook_events
   where event_id = p_tenant_id || ':' || p_event_id
     and processed_at is null;
$$;

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.teacher_asaas_account_status(text)',
    'public.set_teacher_asaas_onboarding_status(text, text)',
    'public.teacher_asaas_customer_for_learner(text, uuid, text)',
    'public.bind_teacher_asaas_customer(text, uuid, text, text)',
    'public.upsert_teacher_student_charge(text, text, jsonb, text)',
    'public.claim_teacher_asaas_webhook_event(text, text, text, text)',
    'public.finish_teacher_asaas_webhook_event(text, text, text)',
    'public.release_teacher_asaas_webhook_event(text, text)',
    'private.hub_learner_in_tenant(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;

revoke all on function public.store_teacher_asaas_subaccount(text, text, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.resolve_teacher_asaas_integration(text, text) from public, anon, authenticated;
revoke all on function public.teacher_asaas_tenant_for_webhook(text) from public, anon, authenticated;
grant execute on function public.store_teacher_asaas_subaccount(text, text, text, text, text, text, uuid) to service_role;
grant execute on function public.resolve_teacher_asaas_integration(text, text) to service_role;
grant execute on function public.teacher_asaas_tenant_for_webhook(text) to service_role;
grant select, insert, update on public.teacher_student_charges to service_role;

commit;

-- Rollback (manual, só se nada foi criado em produção):
-- begin;
-- drop function if exists public.teacher_asaas_tenant_for_webhook(text);
-- drop function if exists public.resolve_teacher_asaas_integration(text, text);
-- drop function if exists public.store_teacher_asaas_subaccount(text, text, text, text, text, text, uuid);
-- drop table if exists private.teacher_asaas_webhook_events, public.teacher_student_charges,
--   private.teacher_asaas_customers, private.teacher_asaas_accounts;
-- drop trigger if exists trg_asaas_subaccount_requires_teacher_tenant on private.tenant_integration_connections;
-- drop function if exists private.asaas_subaccount_requires_teacher_tenant();
-- (a constraint antiga: ver 20260830020000_compose_tenant_integration_broker_capabilities.sql)
-- commit;
