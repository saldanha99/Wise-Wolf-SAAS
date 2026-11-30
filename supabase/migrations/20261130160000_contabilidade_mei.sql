-- Contabilidade do MEI (pedido do Vinícius, 30/11/2026). Aditivo e reexecutável.
-- DAS mês a mês (`mei_das`), DAS pago vira SAÍDA de imposto (conta 4.1.01) no caixa e no DRE,
-- e importação de extrato bancário vira custo avulso já pago (sem repetir a mesma linha).
-- Nada aqui emite ou paga DAS. Só a direção (private.finance_director_tenant).

create table if not exists public.mei_das (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  competence_month text not null check (competence_month ~ '^\d{4}-\d{2}$'),
  amount numeric(10,2) not null check (amount >= 0),
  due_date date not null,
  status text not null default 'A_VENCER' check (status in ('PAGO', 'A_VENCER', 'EM_ABERTO', 'A_CONFIRMAR')),
  paid_on date,
  paid_on_estimated boolean not null default false,
  financial_transaction_id uuid,
  source text,
  notes text,
  updated_at timestamptz not null default now(),
  unique (tenant_id, competence_month)
);
alter table public.mei_das enable row level security;
revoke all on table public.mei_das from public, anon, authenticated;

alter table public.finance_one_off_costs add column if not exists external_ref text;
create unique index if not exists finance_one_off_costs_external_ref_uidx
  on public.finance_one_off_costs (tenant_id, external_ref) where external_ref is not null;

-- Vencimento: dia 20 do mês seguinte; fim de semana vai para segunda (feriado: conferir no PGMEI).
create or replace function private.mei_das_due_date(p_competence text)
returns date language sql immutable set search_path to '' as $$
  select case extract(isodow from d) when 6 then d + 2 when 7 then d + 1 else d end
  from (select (to_date(p_competence || '-01', 'YYYY-MM-DD') + interval '1 month' + interval '19 days')::date d) x;
$$;

create or replace function private.mei_das_post_payment(p_id uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
declare r public.mei_das%rowtype; v_tx uuid;
begin
  select * into r from public.mei_das where id = p_id for update;
  if r.financial_transaction_id is not null or r.paid_on is null or r.amount <= 0 then return r.financial_transaction_id; end if;
  -- O caixa do sistema começa em 2026: DAS de 2024–2025 ficam registrados como pagos, sem lançamento no DRE.
  if r.competence_month < '2026-01' then return null; end if;
  insert into public.financial_transactions (tenant_id, type, category, amount, amount_cents, description, occurred_at, account_code)
  values (r.tenant_id, 'SAIDA', 'das_mei', r.amount, round(r.amount * 100), 'DAS MEI competência ' || r.competence_month, r.paid_on::timestamptz, '4.1.01')
  returning id into v_tx;
  update public.mei_das set financial_transaction_id = v_tx, updated_at = now() where id = r.id;
  return v_tx;
end $$;
revoke all on function private.mei_das_post_payment(uuid) from public, anon, authenticated;

-- Carga inicial da Wise Wolf, conferida no e-CAC da titular em 30/11/2026 pelo Chefe de Gabinete (só leitura):
-- jul–dez/2024 pagos (R$ 75,60; ago/2024 R$ 5,00, só ISS, com benefício do INSS), 2025 inteiro pago (R$ 80,90),
-- jan–out/2026 pagos (R$ 86,05), nov/2026 vence 21/12/2026 e dez/2026 vence 20/01/2027. PGMEI sem pendência.
-- Data do pagamento = vencimento (estimada; o e-CAC conferido não trouxe a data). Só 2026 entra no caixa/DRE.
do $seed$
declare m text; y int; v numeric; st text; r record;
begin
  if not exists (select 1 from public.tenants where id = 'school-wise-wolf') then return; end if;
  for m in select to_char(d, 'YYYY-MM') from generate_series('2024-07-01'::date, '2026-12-01'::date, interval '1 month') d loop
    y := split_part(m, '-', 1)::int;
    v := case when m = '2024-08' then 5.00 when y = 2024 then 75.60 when y = 2025 then 80.90 else 86.05 end;
    st := case when m <= '2026-10' then 'PAGO' else 'A_VENCER' end;
    insert into public.mei_das (tenant_id, competence_month, amount, due_date, status, paid_on, paid_on_estimated, source, notes)
    values ('school-wise-wolf', m, v, private.mei_das_due_date(m), st,
            case when st = 'PAGO' then private.mei_das_due_date(m) end, st = 'PAGO',
            'e-CAC conferido em 30/11/2026',
            case when m = '2024-08' then 'Só ISS (benefício do INSS no mês)' end)
    on conflict (tenant_id, competence_month) do nothing;
  end loop;
  for r in select id from public.mei_das where tenant_id = 'school-wise-wolf' and status = 'PAGO' and financial_transaction_id is null
            and competence_month >= '2026-01' loop
    perform private.mei_das_post_payment(r.id);
  end loop;
end
$seed$;

-- Declarações anuais (DASN-SIMEI).
create table if not exists public.mei_dasn (
  tenant_id text not null references public.tenants(id) on delete cascade,
  ano integer not null check (ano between 2000 and 2100),
  prazo date not null,
  entregue_em date,
  excesso_receita boolean,
  notes text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, ano)
);
alter table public.mei_dasn enable row level security;
revoke all on table public.mei_dasn from public, anon, authenticated;
insert into public.mei_dasn (tenant_id, ano, prazo, entregue_em, excesso_receita, notes)
select 'school-wise-wolf', a.ano, a.prazo, a.entregue, a.excesso, 'e-CAC conferido em 30/11/2026'
  from (values (2024, date '2025-05-31', date '2025-06-03', false),
               (2025, date '2026-05-31', date '2026-05-22', false),
               (2026, date '2027-05-31', null::date, null::boolean)) a(ano, prazo, entregue, excesso)
 where exists (select 1 from public.tenants where id = 'school-wise-wolf')
on conflict (tenant_id, ano) do nothing;

create or replace function public.mei_dasn_list(p_tenant text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('ano', d.ano, 'prazo', d.prazo, 'entregue_em', d.entregue_em,
           'excesso_receita', d.excesso_receita, 'notes', d.notes) order by d.ano)
    from public.mei_dasn d where d.tenant_id = v_tenant), '[]'::jsonb);
end $$;
revoke all on function public.mei_dasn_list(text) from public, anon;
grant execute on function public.mei_dasn_list(text) to authenticated, service_role;

create or replace function public.mei_das_list(p_tenant text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'competence_month', d.competence_month, 'amount', d.amount, 'due_date', d.due_date, 'status', d.status,
      'paid_on', d.paid_on, 'paid_on_estimated', d.paid_on_estimated, 'no_dre', d.financial_transaction_id is not null,
      'source', d.source, 'notes', d.notes) order by d.competence_month)
    from public.mei_das d where d.tenant_id = v_tenant), '[]'::jsonb);
end $$;

-- Registrar a situação de uma competência (ex.: confirmar 2024–2025 pelo extrato do gov.br).
-- Pago com data entra no DRE como imposto (4.1.01). Não emite nem paga DAS.
create or replace function public.mei_das_set(p_competence text, p_status text, p_paid_on date default null,
                                              p_amount numeric default null, p_notes text default null, p_tenant text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant); r public.mei_das%rowtype;
begin
  if p_status not in ('PAGO', 'A_VENCER', 'EM_ABERTO', 'A_CONFIRMAR') then raise exception 'Situação inválida' using errcode = '22023'; end if;
  if p_status = 'PAGO' and p_paid_on is null then raise exception 'Informe a data do pagamento' using errcode = '22023'; end if;
  select * into r from public.mei_das where tenant_id = v_tenant and competence_month = p_competence for update;
  if not found then raise exception 'Competência não encontrada' using errcode = 'P0002'; end if;
  if r.financial_transaction_id is not null and p_status <> 'PAGO' then
    raise exception 'Este DAS já está no caixa como pago; corrija pelo caixa antes' using errcode = '23514';
  end if;
  update public.mei_das set status = p_status,
         paid_on = case when p_status = 'PAGO' then p_paid_on else null end,
         paid_on_estimated = false,
         amount = coalesce(p_amount, amount), notes = coalesce(nullif(btrim(p_notes), ''), notes), updated_at = now()
   where id = r.id;
  if p_status = 'PAGO' then perform private.mei_das_post_payment(r.id); end if;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'mei_das_set', 'mei_das', r.id::text,
          jsonb_build_object('competence', p_competence, 'status', p_status, 'paid_on', p_paid_on, 'amount', p_amount));
  return jsonb_build_object('ok', true);
end $$;

-- Importação de extrato: cada linha confirmada pela direção vira custo avulso já pago.
-- external_ref (FITID/identificador do banco) evita importar a mesma linha duas vezes.
create or replace function public.finance_bank_import(p_lines jsonb, p_tenant text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_tenant text := private.finance_director_tenant(p_tenant);
  l jsonb; v_id uuid; v_new int := 0; v_dup int := 0; v_tx uuid;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then raise exception 'Lista inválida' using errcode = '22023'; end if;
  for l in select value from jsonb_array_elements(p_lines) loop
    if not exists (select 1 from public.dre_accounts a where a.code = l->>'account_code' and a.is_active and a.ledger_allowed and a.kind in ('DEDUCAO', 'CUSTO', 'DESPESA')) then
      raise exception 'Conta do DRE inválida: %', l->>'account_code' using errcode = '22023';
    end if;
    insert into public.finance_one_off_costs (tenant_id, description, supplier, amount, account_code, kind, competence_month, due_date,
                                              status, notes, created_by, external_ref)
    values (v_tenant, left(btrim(l->>'description'), 200), 'Extrato bancário', (l->>'amount')::numeric, l->>'account_code', 'VARIAVEL',
            to_char((l->>'date')::date, 'YYYY-MM'), (l->>'date')::date, 'PENDENTE', 'Importado do extrato', auth.uid(), left(l->>'ref', 200))
    on conflict (tenant_id, external_ref) where external_ref is not null do nothing
    returning id into v_id;
    if v_id is null then v_dup := v_dup + 1; continue; end if;
    insert into public.financial_transactions (tenant_id, type, category, amount, amount_cents, description, occurred_at, account_code)
    values (v_tenant, 'SAIDA', 'custo_avulso', (l->>'amount')::numeric, round((l->>'amount')::numeric * 100), left(btrim(l->>'description'), 200),
            (l->>'date')::date::timestamptz, l->>'account_code')
    returning id into v_tx;
    update public.finance_one_off_costs set status = 'PAGO', paid_on = (l->>'date')::date, financial_transaction_id = v_tx, updated_at = now() where id = v_id;
    v_new := v_new + 1; v_id := null;
  end loop;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'finance_bank_import', 'finance_one_off_costs', v_tenant,
          jsonb_build_object('importados', v_new, 'repetidos', v_dup));
  return jsonb_build_object('ok', true, 'importados', v_new, 'repetidos', v_dup);
end $$;

revoke all on function public.mei_das_list(text) from public, anon;
revoke all on function public.mei_das_set(text, text, date, numeric, text, text) from public, anon;
revoke all on function public.finance_bank_import(jsonb, text) from public, anon;
grant execute on function public.mei_das_list(text) to authenticated, service_role;
grant execute on function public.mei_das_set(text, text, date, numeric, text, text) to authenticated, service_role;
grant execute on function public.finance_bank_import(jsonb, text) to authenticated, service_role;
