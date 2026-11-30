-- Preços novos do Hub e anual derivado do desconto configurável.
-- Rode DEPOIS da migration 20261130150000 (o release aplica antes dos testes).
-- Tudo desfeito no rollback.

\set ON_ERROR_STOP on

begin;

create or replace function pg_temp.assert_true(value boolean, message text)
returns void language plpgsql as $$
begin
  if not coalesce(value, false) then raise exception 'assertion failed: %', message; end if;
end;
$$;
grant execute on function pg_temp.assert_true(boolean, text) to public;

-- 1) A conta do anual.
select pg_temp.assert_true(private.hub_annual_price(79, 2) = 929.04, 'Pro anual com 2% = 929,04');
select pg_temp.assert_true(private.hub_annual_price(79, 20) = 758.40, 'Professor anual com 20% = 758,40');
select pg_temp.assert_true(private.hub_annual_price(249, 20) = 2390.40, 'Escola anual com 20% = 2.390,40');
select pg_temp.assert_true(private.hub_annual_price(597, 20) = 5731.20, 'Master anual com 20% = 5.731,20');
select pg_temp.assert_true(private.hub_annual_price(249, 2) = 2928.24, 'Escola anual com 2% = 2.928,24');
select pg_temp.assert_true(private.hub_annual_price(79, 0) = 948.00, 'sem desconto = 12x');
select pg_temp.assert_true(private.hub_annual_price(79, 90) = 474.00, 'desconto limitado a 50%');
select pg_temp.assert_true(private.hub_annual_price(0, 2) is null, 'mensal zero não tem anual');

-- 2) Configuração presente.
select pg_temp.assert_true(
  (select jsonb_typeof(metadata -> 'annual_discount_pct') = 'number'
     and (metadata -> 'card_installments' ->> 'max')::int = 12
   from public.hub_settings where settings_key = 'default'),
  'hub_settings tem annual_discount_pct e card_installments'
);

-- 3) Os planos seguem o desconto configurado, seja ele qual for.
select pg_temp.assert_true(
  (select price_yearly = private.hub_annual_price(price_monthly, private.hub_annual_discount_pct())
   from public.hub_plans where code = 'PROFESSOR_PRO'),
  'Pro anual derivado do mensal e do desconto'
);
select pg_temp.assert_true(
  (select price_yearly = private.hub_annual_price(price_monthly, private.hub_annual_discount_pct())
   from public.hub_plans where code = 'PROFESSOR_ESCOLA'),
  'Escola anual derivado do mensal e do desconto'
);
select pg_temp.assert_true(
  not exists (select 1 from public.hub_plans where code in ('PROFESSOR_PRO', 'PROFESSOR_ESCOLA')
              and features ? 'Anual: 2 meses grátis'),
  'texto de 2 meses grátis saiu'
);
select pg_temp.assert_true(
  (select price_yearly = private.hub_annual_price(price_monthly, private.hub_annual_discount_pct())
   from public.hub_plans where code = 'INSTITUTIONAL'),
  'Master anual derivado do mensal e do desconto'
);
select pg_temp.assert_true(
  (select name from public.hub_plans where code = 'PROFESSOR_PRO') = 'Professor'
  and (select name from public.hub_plans where code = 'INSTITUTIONAL') = 'Master',
  'nomes Professor e Master'
);
select pg_temp.assert_true(
  (select features ? 'Tudo do Professor para 3 professores' and not features ? 'Tudo do Pro para 3 professores' from public.hub_plans where code = 'PROFESSOR_ESCOLA'),
  'Escola cita o plano Professor'
);

-- 4) Mudar o desconto num lugar só recalcula os anuais.
update public.hub_settings
set metadata = metadata || '{"annual_discount_pct": 10}'::jsonb
where settings_key = 'default';
select pg_temp.assert_true(
  (select price_yearly = private.hub_annual_price(price_monthly, 10) from public.hub_plans where code = 'PROFESSOR_PRO'),
  'desconto 10% recalculou o Pro'
);

-- 5) Mudar o mensal recalcula o anual; preço anual "na mão" não fura a regra.
update public.hub_plans set price_monthly = 100 where code = 'PROFESSOR_PRO';
select pg_temp.assert_true(
  (select price_yearly = 1080.00 from public.hub_plans where code = 'PROFESSOR_PRO'),
  'mensal 100 com 10% = 1.080'
);
update public.hub_plans set price_yearly = 1 where code = 'PROFESSOR_PRO';
select pg_temp.assert_true(
  (select price_yearly = 1080.00 from public.hub_plans where code = 'PROFESSOR_PRO'),
  'anual manual é recalculado'
);

-- 6) Plano sem a marca não é tocado.
select pg_temp.assert_true(
  (select not coalesce((metadata ->> 'yearly_from_discount')::boolean, false) from public.hub_plans where code = 'DISCOVERY'),
  'DISCOVERY fora da derivação'
);

rollback;
