-- Hub: preços novos (Professor R$ 79, Escola R$ 249, Master R$ 597) e anual = 12x o mensal com desconto
-- configurável num lugar só: hub_settings('default').metadata.annual_discount_pct.
-- O price_yearly dos planos marcados com metadata.yearly_from_discount = true é
-- derivado por gatilho (mudou o mensal ou o desconto, o anual acompanha).
-- Assinaturas existentes não mudam: o valor delas vive no Asaas.
-- Parcelamento do anual no cartão: hub_settings.metadata.card_installments
-- ({enabled, max, monthly_rate_pct}); nasce DESLIGADO até o backend do 12x e a taxa.
-- Re-executável: os preços só mudam se ainda estiverem nos valores antigos.

create or replace function private.hub_annual_price(p_monthly numeric, p_discount_pct numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_monthly is null or p_monthly <= 0 then null
    else pg_catalog.round(
      p_monthly * 12 * (1 - least(greatest(coalesce(p_discount_pct, 0), 0), 50) / 100.0),
      2
    )
  end;
$$;

create or replace function private.hub_annual_discount_pct()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when pg_catalog.jsonb_typeof(settings.metadata -> 'annual_discount_pct') = 'number'
        then (settings.metadata ->> 'annual_discount_pct')::numeric
    end
    from public.hub_settings as settings
    where settings.settings_key = 'default'
  ), 0);
$$;

create or replace function private.hub_plans_derive_yearly()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(pg_catalog.jsonb_typeof(new.metadata -> 'yearly_from_discount') = 'boolean' and (new.metadata ->> 'yearly_from_discount')::boolean, false) then
    new.price_yearly := private.hub_annual_price(new.price_monthly, private.hub_annual_discount_pct());
  end if;
  return new;
end;
$$;

drop trigger if exists hub_plans_derive_yearly on public.hub_plans;
create trigger hub_plans_derive_yearly
  before insert or update of price_monthly, price_yearly, metadata on public.hub_plans
  for each row execute function private.hub_plans_derive_yearly();

create or replace function private.hub_settings_rederive_yearly()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.hub_plans as plan
  set price_yearly = plan.price_yearly,
      updated_at = pg_catalog.now()
  where coalesce(pg_catalog.jsonb_typeof(plan.metadata -> 'yearly_from_discount') = 'boolean' and (plan.metadata ->> 'yearly_from_discount')::boolean, false);
  return null;
end;
$$;

drop trigger if exists hub_settings_rederive_yearly on public.hub_settings;
create trigger hub_settings_rederive_yearly
  after update of metadata on public.hub_settings
  for each row
  when (old.metadata -> 'annual_discount_pct' is distinct from new.metadata -> 'annual_discount_pct')
  execute function private.hub_settings_rederive_yearly();

revoke all on function private.hub_annual_price(numeric, numeric) from public;
revoke all on function private.hub_annual_discount_pct() from public;
revoke all on function private.hub_plans_derive_yearly() from public;
revoke all on function private.hub_settings_rederive_yearly() from public;

-- Configuração (só preenche o que falta; quem mudar depois não é sobrescrito).
-- Desconto anual aprovado pelo Vinícius em 30/11/2026: 20%.
update public.hub_settings
set metadata = metadata
  || case when metadata ? 'annual_discount_pct' then '{}'::jsonb
     else '{"annual_discount_pct": 20}'::jsonb end
  || case when metadata ? 'card_installments' then '{}'::jsonb
     else '{"card_installments": {"enabled": false, "max": 12, "monthly_rate_pct": null}}'::jsonb end,
    updated_at = pg_catalog.now()
where settings_key = 'default';

-- ⚠️ As migrations 20260725220714 (Institucional) e 20261122220000 (Pro/Escola) regravam nome, preço,
-- recursos e metadata a cada release; esta roda DEPOIS delas e reaplica tudo (só troca os valores antigos).

-- Preços novos (decisão do Vinícius, 30/11/2026).
update public.hub_plans set price_monthly = 79, updated_at = pg_catalog.now()
where code = 'PROFESSOR_PRO' and product_family = 'HUB_CORE' and price_monthly = 59;
update public.hub_plans set price_monthly = 249, updated_at = pg_catalog.now()
where code = 'PROFESSOR_ESCOLA' and product_family = 'HUB_CORE' and price_monthly = 199;
update public.hub_plans set price_monthly = 597, updated_at = pg_catalog.now()
where code = 'INSTITUTIONAL' and product_family = 'HUB_CORE' and price_monthly = 397;

-- Nomes de vitrine (os codes não mudam: checkout, cotas e assinaturas seguem pelo code).
update public.hub_plans set name = 'Professor', updated_at = pg_catalog.now()
where code = 'PROFESSOR_PRO' and product_family = 'HUB_CORE' and name = 'Pro';
update public.hub_plans set name = 'Master', updated_at = pg_catalog.now()
where code = 'INSTITUTIONAL' and product_family = 'HUB_CORE' and name = 'Institucional';

-- Recursos: sai "Anual: 2 meses grátis" (o desconto agora é configurável) e o Escola cita o plano Professor.
update public.hub_plans
set features = features - 'Anual: 2 meses grátis', updated_at = pg_catalog.now()
where code in ('PROFESSOR_PRO', 'PROFESSOR_ESCOLA') and product_family = 'HUB_CORE'
  and features ? 'Anual: 2 meses grátis';
update public.hub_plans
set features = (
      select pg_catalog.jsonb_agg(case when item = '"Tudo do Pro para 3 professores"'::jsonb
                                       then '"Tudo do Professor para 3 professores"'::jsonb else item end
                                  order by ord)
      from pg_catalog.jsonb_array_elements(features) with ordinality as e(item, ord)
    ),
    updated_at = pg_catalog.now()
where code = 'PROFESSOR_ESCOLA' and product_family = 'HUB_CORE'
  and features ? 'Tudo do Pro para 3 professores';

-- Liga a derivação do anual nos 3 planos pagos (dispara o gatilho e recalcula).
update public.hub_plans
set metadata = metadata || '{"yearly_from_discount": true}'::jsonb,
    updated_at = pg_catalog.now()
where code in ('PROFESSOR_PRO', 'PROFESSOR_ESCOLA', 'INSTITUTIONAL')
  and product_family = 'HUB_CORE'
  and not coalesce(pg_catalog.jsonb_typeof(metadata -> 'yearly_from_discount') = 'boolean' and (metadata ->> 'yearly_from_discount')::boolean, false);
