-- Financeiro completo (pedido do Vinícius, 30/11/2026): custos avulsos/variáveis com
-- contas a pagar e premissas do valuation salvas no banco.
--
-- Aditivo e reexecutável. Custo avulso nasce PENDENTE (aparece em "Contas a pagar");
-- ao pagar vira uma SAÍDA em financial_transactions com a conta do DRE — o mesmo
-- caminho dos custos fixos (`run_recurring_expenses`), então entra no DRE e no caixa
-- sem mexer em dre_gerencial. Só a direção (SCHOOL_ADMIN/SUPER_ADMIN) da própria escola.

create table if not exists public.finance_one_off_costs (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  description text not null check (length(btrim(description)) between 2 and 200),
  supplier text check (supplier is null or length(supplier) <= 120),
  amount numeric(12,2) not null check (amount > 0 and amount < 10000000),
  account_code text not null,
  kind text not null default 'VARIAVEL' check (kind in ('FIXO', 'VARIAVEL')),
  competence_month text not null check (competence_month ~ '^\d{4}-\d{2}$'),
  due_date date not null,
  status text not null default 'PENDENTE' check (status in ('PENDENTE', 'PAGO', 'CANCELADO')),
  paid_on date,
  financial_transaction_id uuid,
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists finance_one_off_costs_tenant_status_idx on public.finance_one_off_costs (tenant_id, status, due_date);
alter table public.finance_one_off_costs enable row level security;
revoke all on table public.finance_one_off_costs from public, anon, authenticated;

alter table public.finance_settings add column if not exists valuation_assumptions jsonb not null default '{}'::jsonb;

create or replace function private.finance_director_tenant(p_tenant text)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v_tenant text := coalesce(nullif(btrim(p_tenant), ''), private.active_tenant_id(auth.uid()));
begin
  if not private.can_execute_legacy_role_rpc(array['SCHOOL_ADMIN', 'SUPER_ADMIN']::text[])
     or v_tenant is null
     or (v_tenant <> private.active_tenant_id(auth.uid()) and not public.is_super_admin()) then
    raise exception 'Só a direção da escola mexe no financeiro' using errcode = '42501';
  end if;
  return v_tenant;
end $$;
revoke all on function private.finance_director_tenant(text) from public, anon, authenticated;

create or replace function public.finance_one_off_costs_list(p_tenant text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' - 'created_by' order by c.due_date, c.created_at)
                         from public.finance_one_off_costs c
                        where c.tenant_id = v_tenant and (c.status = 'PENDENTE' or c.due_date >= current_date - 120)), '[]'::jsonb),
    'contas', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'label', a.label, 'kind', a.kind) order by a.sort_order)
                          from public.dre_accounts a where a.is_active and a.ledger_allowed and a.kind in ('DEDUCAO', 'CUSTO', 'DESPESA')), '[]'::jsonb));
end $$;

create or replace function public.finance_one_off_cost_save(p_cost jsonb, p_tenant text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_tenant text := private.finance_director_tenant(p_tenant);
  v_id uuid := nullif(p_cost->>'id', '')::uuid;
  v_account text := p_cost->>'account_code';
  v_due date := (p_cost->>'due_date')::date;
  v_row public.finance_one_off_costs%rowtype;
begin
  if not exists (select 1 from public.dre_accounts a where a.code = v_account and a.is_active and a.ledger_allowed and a.kind in ('DEDUCAO', 'CUSTO', 'DESPESA')) then
    raise exception 'Conta do DRE inválida' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.finance_one_off_costs (tenant_id, description, supplier, amount, account_code, kind, competence_month, due_date, notes, created_by)
    values (v_tenant, btrim(p_cost->>'description'), nullif(btrim(p_cost->>'supplier'), ''), (p_cost->>'amount')::numeric, v_account,
            coalesce(nullif(p_cost->>'kind', ''), 'VARIAVEL'), coalesce(nullif(p_cost->>'competence_month', ''), to_char(v_due, 'YYYY-MM')),
            v_due, nullif(btrim(p_cost->>'notes'), ''), auth.uid())
    returning * into v_row;
  else
    update public.finance_one_off_costs c
       set description = btrim(p_cost->>'description'), supplier = nullif(btrim(p_cost->>'supplier'), ''),
           amount = (p_cost->>'amount')::numeric, account_code = v_account,
           kind = coalesce(nullif(p_cost->>'kind', ''), c.kind),
           competence_month = coalesce(nullif(p_cost->>'competence_month', ''), to_char(v_due, 'YYYY-MM')),
           due_date = v_due, notes = nullif(btrim(p_cost->>'notes'), ''), updated_at = now()
     where c.id = v_id and c.tenant_id = v_tenant and c.status = 'PENDENTE'
    returning * into v_row;
    if not found then raise exception 'Custo não encontrado ou já pago/cancelado' using errcode = 'P0002'; end if;
  end if;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'finance_one_off_cost_saved', 'finance_one_off_costs', v_row.id::text, to_jsonb(v_row) - 'tenant_id');
  return jsonb_build_object('ok', true, 'id', v_row.id);
end $$;

create or replace function public.finance_one_off_cost_pay(p_id uuid, p_paid_on date default null, p_tenant text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_tenant text := private.finance_director_tenant(p_tenant);
  v_row public.finance_one_off_costs%rowtype;
  v_on date := coalesce(p_paid_on, (now() at time zone 'America/Sao_Paulo')::date);
  v_tx uuid;
begin
  select * into v_row from public.finance_one_off_costs where id = p_id and tenant_id = v_tenant for update;
  if not found then raise exception 'Custo não encontrado' using errcode = 'P0002'; end if;
  if v_row.status = 'PAGO' then return jsonb_build_object('ok', true, 'id', v_row.id, 'idempotent', true); end if;
  if v_row.status <> 'PENDENTE' then raise exception 'Custo cancelado não pode ser pago' using errcode = '23514'; end if;
  insert into public.financial_transactions (tenant_id, type, category, amount, amount_cents, description, occurred_at, account_code)
  values (v_tenant, 'SAIDA', 'custo_avulso', v_row.amount, round(v_row.amount * 100), v_row.description || coalesce(' — ' || v_row.supplier, ''),
          v_on::timestamptz, v_row.account_code)
  returning id into v_tx;
  update public.finance_one_off_costs set status = 'PAGO', paid_on = v_on, financial_transaction_id = v_tx, updated_at = now() where id = v_row.id;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'finance_one_off_cost_paid', 'finance_one_off_costs', v_row.id::text,
          jsonb_build_object('paid_on', v_on, 'amount', v_row.amount, 'financial_transaction_id', v_tx));
  return jsonb_build_object('ok', true, 'id', v_row.id, 'financial_transaction_id', v_tx);
end $$;

create or replace function public.finance_one_off_cost_cancel(p_id uuid, p_tenant text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  update public.finance_one_off_costs set status = 'CANCELADO', updated_at = now()
   where id = p_id and tenant_id = v_tenant and status = 'PENDENTE';
  if not found then raise exception 'Só custo em aberto pode ser cancelado' using errcode = '23514'; end if;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'finance_one_off_cost_cancelled', 'finance_one_off_costs', p_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.finance_valuation_assumptions_get(p_tenant text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return coalesce((select s.valuation_assumptions from public.finance_settings s where s.tenant_id = v_tenant), '{}'::jsonb);
end $$;

create or replace function public.finance_valuation_assumptions_save(p_assumptions jsonb, p_tenant text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  if p_assumptions is null or jsonb_typeof(p_assumptions) <> 'object' or length(p_assumptions::text) > 20000 then
    raise exception 'Premissas inválidas' using errcode = '22023';
  end if;
  insert into public.finance_settings (tenant_id, valuation_assumptions) values (v_tenant, p_assumptions)
  on conflict (tenant_id) do update set valuation_assumptions = excluded.valuation_assumptions;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'finance_valuation_assumptions_saved', 'finance_settings', v_tenant, p_assumptions);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.finance_one_off_costs_list(text) from public, anon;
revoke all on function public.finance_one_off_cost_save(jsonb, text) from public, anon;
revoke all on function public.finance_one_off_cost_pay(uuid, date, text) from public, anon;
revoke all on function public.finance_one_off_cost_cancel(uuid, text) from public, anon;
revoke all on function public.finance_valuation_assumptions_get(text) from public, anon;
revoke all on function public.finance_valuation_assumptions_save(jsonb, text) from public, anon;
grant execute on function public.finance_one_off_costs_list(text) to authenticated, service_role;
grant execute on function public.finance_one_off_cost_save(jsonb, text) to authenticated, service_role;
grant execute on function public.finance_one_off_cost_pay(uuid, date, text) to authenticated, service_role;
grant execute on function public.finance_one_off_cost_cancel(uuid, text) to authenticated, service_role;
grant execute on function public.finance_valuation_assumptions_get(text) to authenticated, service_role;
grant execute on function public.finance_valuation_assumptions_save(jsonb, text) to authenticated, service_role;

-- DRE por pedaços: `finance_dre_completo` calcula 12 meses numa chamada e leva ~15 s
-- (medido em 30/11/2026), acima do statement_timeout de 8 s do papel authenticated —
-- a tela "DRE 12 meses" falhava sempre. `finance_dre_completo_meses` é a MESMA regra
-- (cópia da definição viva) com o número de meses como parâmetro: a tela pede 6
-- pedaços de 2 meses em paralelo (~4 s cada). A função antiga fica como está.
do $mig$
declare
  d text := pg_get_functiondef('public.finance_dre_completo'::regproc);
  h_old constant text := 'FUNCTION public.finance_dre_completo(p_end_month text DEFAULT NULL::text, p_tenant text DEFAULT NULL::text)';
  h_new constant text := 'FUNCTION public.finance_dre_completo_meses(p_end_month text DEFAULT NULL::text, p_months integer DEFAULT 12, p_tenant text DEFAULT NULL::text)';
  l_old constant text := 'for i in reverse 11 .. 0 loop';
  l_new constant text := 'for i in reverse least(greatest(coalesce(p_months, 12), 1), 12) - 1 .. 0 loop';
begin
  if position(h_old in d) = 0 or position(l_old in d) = 0 then
    raise exception 'finance_dre_completo mudou: âncoras do cabeçalho/laço não encontradas';
  end if;
  execute replace(replace(d, h_old, h_new), l_old, l_new);
end
$mig$;
revoke all on function public.finance_dre_completo_meses(text, integer, text) from public, anon;
grant execute on function public.finance_dre_completo_meses(text, integer, text) to authenticated, service_role;
