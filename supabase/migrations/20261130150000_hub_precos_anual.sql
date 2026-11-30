-- Hub: preços novos (Pro R$ 79, Escola R$ 249) e anual = 12x o mensal com desconto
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
update public.hub_settings
set metadata = metadata
  || case when metadata ? 'annual_discount_pct' then '{}'::jsonb
     else '{"annual_discount_pct": 2}'::jsonb end
  || case when metadata ? 'card_installments' then '{}'::jsonb
     else '{"card_installments": {"enabled": false, "max": 12, "monthly_rate_pct": null}}'::jsonb end,
    updated_at = pg_catalog.now()
where settings_key = 'default';

-- Preços novos (decisão do Vinícius, 30/11/2026). Só troca o valor antigo.
update public.hub_plans
set price_monthly = 79, updated_at = pg_catalog.now()
where code = 'PROFESSOR_PRO' and product_family = 'HUB_CORE' and price_monthly = 59;

update public.hub_plans
set price_monthly = 249, updated_at = pg_catalog.now()
where code = 'PROFESSOR_ESCOLA' and product_family = 'HUB_CORE' and price_monthly = 199;

-- Liga a derivação do anual nos 2 planos pagos (dispara o gatilho e recalcula).
update public.hub_plans
set metadata = metadata || '{"yearly_from_discount": true}'::jsonb,
    updated_at = pg_catalog.now()
where code in ('PROFESSOR_PRO', 'PROFESSOR_ESCOLA')
  and product_family = 'HUB_CORE'
  and not coalesce(pg_catalog.jsonb_typeof(metadata -> 'yearly_from_discount') = 'boolean' and (metadata ->> 'yearly_from_discount')::boolean, false);

-- "Anual: 2 meses grátis" deixou de ser verdade (o desconto agora é configurável).
update public.hub_plans
set features = features - 'Anual: 2 meses grátis',
    updated_at = pg_catalog.now()
where code in ('PROFESSOR_PRO', 'PROFESSOR_ESCOLA')
  and product_family = 'HUB_CORE'
  and features ? 'Anual: 2 meses grátis';
