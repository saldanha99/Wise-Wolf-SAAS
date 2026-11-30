-- Extrato do Asaas no financeiro (30/11/2026).
--
-- O DRE usava uma estimativa (valor − líquido da cobrança, ou R$ 1,99) e
-- ignorava as outras taxas reais do Asaas (mensageria, antecipação, cobrança
-- extrajudicial), os estornos e as faturas do Cartão Asaas. Aqui entra:
--   * private.asaas_statement_entries: cópia do GET /financialTransactions,
--     linha nunca apagada, chave = id do Asaas (reimportar não duplica);
--   * private.asaas_statement_bucket(type): cada tipo numa conta do DRE;
--   * public.asaas_statement_ingest / asaas_statement_cursor: só service_role
--     (a Edge Function asaas-statement-sync grava; ninguém do app escreve);
--   * cron diário 10:47 UTC (antes do relatório do DRE das 11:20).
-- Aditiva: nada existente muda aqui. O uso no DRE vem na migration seguinte.

create table if not exists private.asaas_statement_entries (
  asaas_id     text primary key,
  tenant_id    text not null references public.tenants(id) on delete cascade,
  entry_date   date not null,
  type         text not null,
  value        numeric(14,2) not null,
  balance      numeric(14,2),
  description  text,
  payment_id   text,
  raw          jsonb not null,
  first_seen_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists asaas_statement_entries_tenant_date_idx
  on private.asaas_statement_entries (tenant_id, entry_date);
create index if not exists asaas_statement_entries_payment_idx
  on private.asaas_statement_entries (payment_id) where payment_id is not null;

create table if not exists private.asaas_statement_syncs (
  id          bigserial primary key,
  tenant_id   text not null,
  date_from   date not null,
  date_to     date not null,
  entries     integer not null default 0,
  inserted    integer not null default 0,
  status      text not null check (status in ('OK', 'FAILED')),
  error       text,
  created_at  timestamptz not null default now()
);
create index if not exists asaas_statement_syncs_tenant_idx on private.asaas_statement_syncs (tenant_id, created_at desc);
-- As funções SECURITY DEFINER rodam como postgres: as tabelas são dele (padrão do esquema).
alter table private.asaas_statement_entries owner to postgres;
alter table private.asaas_statement_syncs owner to postgres;
alter sequence private.asaas_statement_syncs_id_seq owner to postgres;

-- Grupo do lançamento. Tipo novo/desconhecido cai em OUTRO (aparece em alerta,
-- fora do resultado) até ser classificado aqui.
create or replace function private.asaas_statement_bucket(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_type in ('PAYMENT_FEE', 'PAYMENT_DUNNING_REQUEST_FEE', 'PAYMENT_DUNNING_RECEIVED_FEE',
                    'PAYMENT_DUNNING_CANCELLATION_FEE', 'PIX_TRANSACTION_FEE', 'BILL_PAYMENT_FEE',
                    'CREDIT_CARD_FEE', 'DEBIT_CARD_FEE', 'PAYMENT_CUSTODY_FEE', 'PAYMENT_FEE_REVERSAL',
                    'PAYMENT_INSTALLMENT_FEE', 'CHARGEBACK_FEE', 'TRANSFER_FEE', 'PIX_TRANSFER_FEE',
                    'ASAAS_ACCOUNT_FEE', 'MONTHLY_FEE', 'PAYMENT_SPLIT_FEE')
      then 'TAXA_COBRANCA'
    when p_type in ('INSTANT_TEXT_MESSAGE_FEE', 'PAYMENT_MESSAGING_NOTIFICATION_FEE',
                    'PHONE_CALL_NOTIFICATION_FEE', 'POSTAL_SERVICE_FEE', 'WHATSAPP_NOTIFICATION_FEE',
                    'SMS_NOTIFICATION_FEE', 'NOTIFICATION_FEE', 'PAYMENT_SMS_NOTIFICATION_FEE',
                    'PAYMENT_WHATSAPP_NOTIFICATION_FEE', 'INSTANT_TEXT_MESSAGE_FEE_REVERSAL')
      then 'TAXA_MENSAGERIA'
    when p_type in ('RECEIVABLE_ANTICIPATION_FEE', 'RECEIVABLE_ANTICIPATION_FEE_REVERSAL',
                    'ANTICIPATION_FEE', 'CREDIT_CARD_ANTICIPATION_FEE')
      then 'TAXA_ANTECIPACAO'
    when p_type in ('PAYMENT_REVERSAL', 'PAYMENT_REFUND', 'REFUND', 'CHARGEBACK', 'CHARGEBACK_REVERSAL',
                    'PAYMENT_CHARGEBACK', 'PAYMENT_CHARGEBACK_REVERSAL', 'PAYMENT_REFUND_CANCELLED',
                    'PAYMENT_REVERSAL_CANCELLED', 'PAYMENT_DUNNING_RECEIVED_IN_CASH_REVERSAL')
      then 'ESTORNO'
    when p_type like 'ASAAS_CARD%' or p_type like 'DEBIT_CARD_PURCHASE%'
      then 'CARTAO_ASAAS'
    when p_type in ('TRANSFER', 'TRANSFER_REVERSAL', 'INTERNAL_TRANSFER_CREDIT', 'INTERNAL_TRANSFER_DEBIT',
                    'PIX_TRANSACTION_DEBIT', 'PIX_TRANSACTION_CREDIT', 'PIX_TRANSACTION_DEBIT_REFUND',
                    'PIX_TRANSACTION_CREDIT_REFUND', 'BILL_PAYMENT', 'BILL_PAYMENT_CANCELLED',
                    'BILL_PAYMENT_REFUND', 'MOBILE_PHONE_RECHARGE', 'MOBILE_PHONE_RECHARGE_REFUND',
                    'CUSTODY_BLOCK', 'CUSTODY_BLOCK_REVERSAL', 'PAYMENT_SPLIT_DEBIT', 'PAYMENT_SPLIT_CREDIT',
                    'RECEIVABLE_ANTICIPATION_DEBIT', 'RECEIVABLE_ANTICIPATION_GROSS_CREDIT',
                    'RECEIVABLE_ANTICIPATION_PARTIAL_SETTLEMENT', 'RECEIVABLE_ANTICIPATION_REVERSAL',
                    'BACEN_JUDICIAL_LOCK', 'BACEN_JUDICIAL_UNLOCK', 'BACEN_JUDICIAL_TRANSFER',
                    'ASAAS_MONEY_PAYMENT_ANTICIPATION_FEE_REFUND')
      then 'TRANSFERENCIA'
    when p_type in ('PAYMENT_RECEIVED', 'PAYMENT_RECEIVED_IN_CASH', 'PAYMENT_DUNNING_RECEIVED',
                    'PAYMENT_DUNNING_RECEIVED_IN_CASH', 'CREDIT', 'PROMOTIONAL_CODE_CREDIT', 'CREDIT_BUREAU_REPORT')
      then 'RECEBIMENTO'
    else 'OUTRO'
  end
$$;
alter function private.asaas_statement_bucket(text) owner to postgres;

-- Contas do DRE só de leitura (ledger_allowed = false): vêm do extrato, não do
-- caixa manual, então um lançamento manual nelas seria barrado (não conta dobrado).
insert into public.dre_accounts (code, label, kind, sort_order, is_active, ledger_allowed) values
  ('4.2.01', 'Taxas Asaas — cobrança',            'DEDUCAO', 220, true, false),
  ('4.2.02', 'Taxas Asaas — mensageria',          'DEDUCAO', 222, true, false),
  ('4.2.03', 'Taxas Asaas — antecipação',         'DEDUCAO', 224, true, false),
  ('4.2.04', 'Estornos e chargebacks (Asaas)',    'DEDUCAO', 226, true, false),
  ('6.9.90', 'Cartão Asaas — fatura a classificar','DESPESA', 980, true, false),
  ('6.1.04', 'Tráfego pago — Meta',               'DESPESA', 432, true, true),
  ('6.1.05', 'Tráfego pago — Google',             'DESPESA', 434, true, true)
on conflict (code) do nothing;

create or replace function private.asaas_statement_account(p_bucket text)
returns text language sql immutable set search_path = '' as $$
  select case p_bucket
    when 'TAXA_COBRANCA' then '4.2.01'
    when 'TAXA_MENSAGERIA' then '4.2.02'
    when 'TAXA_ANTECIPACAO' then '4.2.03'
    when 'ESTORNO' then '4.2.04'
    when 'CARTAO_ASAAS' then '6.9.90'
  end
$$;
alter function private.asaas_statement_account(text) owner to postgres;

create or replace function private.asaas_statement_service_caller()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (auth.uid() is null and session_user in ('postgres', 'supabase_admin'))
$$;
alter function private.asaas_statement_service_caller() owner to postgres;

-- Onde a sincronização recomeça: 7 dias antes do último lançamento visto
-- (o Asaas às vezes publica com atraso), ou 01/01/2026 na primeira vez.
create or replace function public.asaas_statement_cursor(p_tenant text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_last date;
begin
  if not private.asaas_statement_service_caller() then
    raise exception 'asaas_statement_service_only' using errcode = '42501';
  end if;
  select max(entry_date) into v_last from private.asaas_statement_entries where tenant_id = p_tenant;
  return jsonb_build_object('start_date', coalesce(v_last - 7, date '2026-01-01'), 'last_entry', v_last);
end $$;
alter function public.asaas_statement_cursor(text) owner to postgres;
revoke all on function public.asaas_statement_cursor(text) from public, anon, authenticated;
grant execute on function public.asaas_statement_cursor(text) to service_role;

create or replace function public.asaas_statement_ingest(p_tenant text, p_from date, p_to date, p_entries jsonb, p_error text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_n int := 0; v_new int := 0;
begin
  if not private.asaas_statement_service_caller() then
    raise exception 'asaas_statement_service_only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant) then
    raise exception 'tenant inválido' using errcode = '22023';
  end if;
  if p_error is not null then
    insert into private.asaas_statement_syncs (tenant_id, date_from, date_to, status, error)
    values (p_tenant, p_from, p_to, 'FAILED', left(p_error, 500));
    return jsonb_build_object('ok', false);
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'entries inválido' using errcode = '22023';
  end if;

  with src as (
    select e ->> 'id' as asaas_id,
           (e ->> 'date')::date as entry_date,
           coalesce(nullif(e ->> 'type', ''), 'DESCONHECIDO') as type,
           round((e ->> 'value')::numeric, 2) as value,
           round(nullif(e ->> 'balance', '')::numeric, 2) as balance,
           nullif(left(e ->> 'description', 500), '') as description,
           nullif(e ->> 'paymentId', '') as payment_id,
           e as raw
      from jsonb_array_elements(p_entries) e
     where nullif(e ->> 'id', '') is not null and nullif(e ->> 'date', '') is not null
  ), up as (
    insert into private.asaas_statement_entries as t (asaas_id, tenant_id, entry_date, type, value, balance, description, payment_id, raw)
    select asaas_id, p_tenant, entry_date, type, value, balance, description, payment_id, raw from src
    on conflict (asaas_id) do update set
      entry_date = excluded.entry_date, type = excluded.type, value = excluded.value, balance = excluded.balance,
      description = excluded.description, payment_id = excluded.payment_id, raw = excluded.raw, updated_at = now()
    where t.tenant_id = excluded.tenant_id
      and (t.raw is distinct from excluded.raw)
    returning (xmax = 0) as inserted
  )
  select (select count(*) from src), count(*) filter (where inserted) into v_n, v_new from up;

  insert into private.asaas_statement_syncs (tenant_id, date_from, date_to, entries, inserted, status)
  values (p_tenant, p_from, p_to, v_n, v_new, 'OK');
  return jsonb_build_object('ok', true, 'entries', v_n, 'inserted', v_new);
end $$;
alter function public.asaas_statement_ingest(text, date, date, jsonb, text) owner to postgres;
revoke all on function public.asaas_statement_ingest(text, date, date, jsonb, text) from public, anon, authenticated;
grant execute on function public.asaas_statement_ingest(text, date, date, jsonb, text) to service_role;

-- Cobertura: o extrato vale para um mês quando houve sincronização OK contínua
-- de 01/01/2026 até o fim do mês (ou até ontem, no mês corrente).
create or replace function private.asaas_statement_covered_until(p_tenant text)
returns date language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from private.asaas_statement_syncs s
                            where s.tenant_id = p_tenant and s.status = 'OK' and s.date_from <= date '2026-01-01')
              then (select max(s.date_to) from private.asaas_statement_syncs s
                     where s.tenant_id = p_tenant and s.status = 'OK') end
$$;
alter function private.asaas_statement_covered_until(text) owner to postgres;

create or replace function private.trigger_asaas_statement_sync()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_service_key text;
begin
  select secret.decrypted_secret into v_service_key
    from vault.decrypted_secrets as secret
   where secret.name = 'wisewolf_service_role_key'
   limit 1;
  if nullif(pg_catalog.btrim(v_service_key), '') is null then
    raise exception 'wisewolf_service_role_key_is_not_configured';
  end if;
  perform net.http_post(
    url := 'http://kong:8000/functions/v1/asaas-statement-sync',
    headers := pg_catalog.jsonb_build_object(
      'Authorization', 'Bearer ' || v_service_key,
      'apikey', v_service_key,
      'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
alter function private.trigger_asaas_statement_sync() owner to postgres;
revoke all on function private.trigger_asaas_statement_sync() from public;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'wisewolf-asaas-statement-sync';
    perform cron.schedule('wisewolf-asaas-statement-sync', '47 10 * * *', 'select private.trigger_asaas_statement_sync();');
  end if;
end $$;
