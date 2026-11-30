\set ON_ERROR_STOP on
-- Extrato do Asaas no DRE (30/11/2026): taxa real por mês coberto, estorno só
-- quando ainda está na receita, cartão/conta "a classificar" fora do resultado,
-- tráfego por external_ref sem duplicar. Roda em transação e desfaz.
begin;
create or replace function pg_temp.fa(v boolean, m text) returns void language plpgsql as $$begin if not coalesce(v, false) then raise exception 'taxa real asaas: %', m; end if; end$$;
do $test$
declare t text := 'fin-asaas-' || gen_random_uuid(); c jsonb; r jsonb;
begin
  insert into public.tenants(id, name, slug, saas_status) values (t, 'Fin Asaas', t, 'active');
  insert into private.asaas_statement_syncs(tenant_id, date_from, date_to, entries, status)
  values (t, '2026-01-01', '2026-01-31', 0, 'OK'), (t, '2026-02-01', '2026-02-28', 0, 'OK');
  insert into private.asaas_statement_entries(asaas_id, tenant_id, entry_date, type, value, raw) values
    ('t1-' || t, t, '2026-02-03', 'PAYMENT_RECEIVED', 100, '{}'),
    ('t2-' || t, t, '2026-02-03', 'PAYMENT_FEE', -1.99, '{}'),
    ('t3-' || t, t, '2026-02-04', 'INSTANT_TEXT_MESSAGE_FEE', -0.55, '{}'),
    ('t4-' || t, t, '2026-02-05', 'RECEIVABLE_ANTICIPATION_FEE', -2.00, '{}'),
    ('t5-' || t, t, '2026-02-06', 'ASAAS_CARD_BILL_PAYMENT', -50, '{}'),
    ('t6-' || t, t, '2026-02-07', 'TRANSFER', -90, '{}'),
    ('t7-' || t, t, '2026-02-08', 'DEBIT', -10, '{}'),
    ('t8-' || t, t, '2026-02-08', 'DEBIT_REVERSAL', 10, '{}');

  c := private.asaas_month_costs(t, '2026-02');
  perform pg_temp.fa((c ->> 'coberto')::boolean, 'fevereiro coberto');
  perform pg_temp.fa((c ->> 'taxas_total')::numeric = 4.54, 'taxas = cobrança + mensageria + antecipação: ' || c::text);
  perform pg_temp.fa((c ->> 'cartao_asaas')::numeric = 50, 'cartão a classificar');
  perform pg_temp.fa((c ->> 'outros')::numeric = 0, 'transferência e bloqueio não são custo');
  perform pg_temp.fa(not (private.asaas_month_costs(t, '2026-03') ->> 'coberto')::boolean, 'março sem extrato não é coberto');
  perform pg_temp.fa(private.asaas_real_fee_per_charge(t, '2026-02-01', '2026-03-01') = 4.54, 'taxa média por cobrança');
  perform pg_temp.fa(private.asaas_real_fee_per_charge(t, '2026-02-01', '2026-04-01') is null, 'sem cobertura não há taxa real');

  -- Lacuna na cobertura corta a contagem.
  insert into private.asaas_statement_syncs(tenant_id, date_from, date_to, entries, status) values (t, '2026-04-01', '2026-04-30', 0, 'OK');
  perform pg_temp.fa(private.asaas_statement_covered_until(t) = '2026-02-28', 'cobertura contígua');

  -- Tráfego: serviço exige escola; mesma plataforma e mês = uma linha.
  r := public.finance_traffic_cost_upsert('meta', '2026-02', 10, null, t);
  r := public.finance_traffic_cost_upsert('META', '2026-02', 12.5, null, t);
  perform pg_temp.fa((select count(*) from public.finance_one_off_costs where tenant_id = t and external_ref = 'trafego:meta:2026-02') = 1, 'uma linha por mês');
  perform pg_temp.fa((select amount from public.financial_transactions where tenant_id = t and category = 'trafego_pago') = 12.5, 'correção no caixa');
  perform pg_temp.fa((select to_char(occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') from public.financial_transactions where tenant_id = t and category = 'trafego_pago') = '2026-02-28', 'último dia do mês');
  begin
    perform public.finance_traffic_cost_upsert('tiktok', '2026-02', 1, null, t);
    raise exception 'plataforma inválida aceita';
  exception when sqlstate '22023' then null;
  end;
  perform pg_temp.fa(not has_function_privilege('anon', 'public.finance_traffic_cost_upsert(text,text,numeric,text,text)', 'EXECUTE'), 'anon executa tráfego');
  perform pg_temp.fa(not has_function_privilege('authenticated', 'public.asaas_statement_ingest(text,date,date,jsonb,text)', 'EXECUTE'), 'app grava extrato');
  raise notice 'ok financeiro_taxa_real_asaas';
end $test$;
rollback;
