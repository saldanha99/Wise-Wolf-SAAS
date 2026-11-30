-- Taxa REAL do Asaas no DRE, na precificação e no caixa projetado; imposto MEI
-- com DAS fixo; tráfego pago lançável sem duplicar (30/11/2026).
--
-- * Extrato (migration 20261130210000) vira custo por mês: taxas de cobrança,
--   mensageria e antecipação. Mês sem extrato completo continua na estimativa
--   antiga (valor − líquido, ou R$ 1,99), com aviso.
-- * Estorno só deduz o que ainda está na receita: cobrança RECEIVED cujo
--   refunded_amount não cobre o estorno (estorno já refletido não conta de novo).
-- * Fatura do Cartão Asaas e conta paga pela conta Asaas: "a classificar", fora
--   do resultado até alguém dizer o que são (podem ser o próprio tráfego).
-- * Transferências, antecipações (principal), Pix devolvido e bloqueio de saldo
--   não são custo.
-- * Imposto: Wise Wolf em FIXED_MONTHLY R$ 86,05 (DAS MEI 2026). O DRE só estima
--   o DAS no mês sem DAS lançado (4.1.01); a precificação já tirava o DAS das
--   despesas do caixa. Não conta duas vezes.
-- * Tráfego pago: finance_traffic_cost_upsert (conta 6.1.04 Meta / 6.1.05
--   Google), uma linha por plataforma e mês (external_ref), corrigível.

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
    when p_type in ('BILL_PAYMENT', 'BILL_PAYMENT_CANCELLED', 'BILL_PAYMENT_REFUND')
      then 'CONTA_PAGA'
    when p_type in ('TRANSFER', 'TRANSFER_REVERSAL', 'INTERNAL_TRANSFER_CREDIT', 'INTERNAL_TRANSFER_DEBIT',
                    'PIX_TRANSACTION_DEBIT', 'PIX_TRANSACTION_CREDIT', 'PIX_TRANSACTION_DEBIT_REFUND',
                    'PIX_TRANSACTION_CREDIT_REFUND', 'MOBILE_PHONE_RECHARGE', 'MOBILE_PHONE_RECHARGE_REFUND',
                    'CUSTODY_BLOCK', 'CUSTODY_BLOCK_REVERSAL', 'PAYMENT_SPLIT_DEBIT', 'PAYMENT_SPLIT_CREDIT',
                    'RECEIVABLE_ANTICIPATION_DEBIT', 'RECEIVABLE_ANTICIPATION_GROSS_CREDIT',
                    'RECEIVABLE_ANTICIPATION_PARTIAL_SETTLEMENT', 'RECEIVABLE_ANTICIPATION_REVERSAL',
                    'BACEN_JUDICIAL_LOCK', 'BACEN_JUDICIAL_UNLOCK', 'BACEN_JUDICIAL_TRANSFER',
                    'ASAAS_MONEY_PAYMENT_ANTICIPATION_FEE_REFUND', 'DEBIT', 'DEBIT_REVERSAL')
      then 'TRANSFERENCIA'
    when p_type in ('PAYMENT_RECEIVED', 'PAYMENT_RECEIVED_IN_CASH', 'PAYMENT_DUNNING_RECEIVED',
                    'PAYMENT_DUNNING_RECEIVED_IN_CASH', 'CREDIT', 'PROMOTIONAL_CODE_CREDIT')
      then 'RECEBIMENTO'
    else 'OUTRO'
  end
$$;
alter function private.asaas_statement_bucket(text) owner to postgres;

create or replace function private.asaas_statement_account(p_bucket text)
returns text language sql immutable set search_path = '' as $$
  select case p_bucket
    when 'TAXA_COBRANCA' then '4.2.01'
    when 'TAXA_MENSAGERIA' then '4.2.02'
    when 'TAXA_ANTECIPACAO' then '4.2.03'
    when 'ESTORNO' then '4.2.04'
    when 'CARTAO_ASAAS' then '6.9.90'
    when 'CONTA_PAGA' then '6.9.90'
  end
$$;
alter function private.asaas_statement_account(text) owner to postgres;
update public.dre_accounts set label = 'Cartão e contas pagos pelo Asaas — a classificar' where code = '6.9.90';

-- Cobertura contígua desde 01/01/2026 (janelas OK, por mês).
create or replace function private.asaas_statement_covered_until(p_tenant text)
returns date language plpgsql stable security definer set search_path = '' as $$
declare v_end date := date '2025-12-31'; r record;
begin
  for r in select date_from, date_to from private.asaas_statement_syncs
            where tenant_id = p_tenant and status = 'OK' order by date_from, date_to loop
    exit when r.date_from > v_end + 1;
    v_end := greatest(v_end, r.date_to);
  end loop;
  return case when v_end >= date '2026-01-01' then v_end end;
end $$;
alter function private.asaas_statement_covered_until(text) owner to postgres;

-- Custos do Asaas de um mês, pelo extrato (data do lançamento no Asaas).
create or replace function private.asaas_month_costs(p_tenant text, p_month text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_start date := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end date := (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month')::date - 1;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cov date := private.asaas_statement_covered_until(p_tenant);
  v jsonb;
begin
  with e as (
    select x.*, private.asaas_statement_bucket(x.type) as bucket
      from private.asaas_statement_entries x
     where x.tenant_id = p_tenant and x.entry_date between v_start and v_end
  )
  select jsonb_build_object(
    'mes', p_month,
    'coberto', v_start >= date '2026-01-01' and v_cov is not null and v_cov >= least(v_end, v_today - 1),
    'taxa_cobranca',    round(-coalesce(sum(value) filter (where bucket = 'TAXA_COBRANCA'), 0), 2),
    'taxa_mensageria',  round(-coalesce(sum(value) filter (where bucket = 'TAXA_MENSAGERIA'), 0), 2),
    'taxa_antecipacao', round(-coalesce(sum(value) filter (where bucket = 'TAXA_ANTECIPACAO'), 0), 2),
    'taxas_total',      round(-coalesce(sum(value) filter (where bucket in ('TAXA_COBRANCA', 'TAXA_MENSAGERIA', 'TAXA_ANTECIPACAO')), 0), 2),
    'estornos_extrato', round(-coalesce(sum(value) filter (where bucket = 'ESTORNO'), 0), 2),
    'estornos_a_deduzir', round(coalesce((
        select sum(greatest(-e2.value - coalesce(sp.refunded_amount, 0), 0))
          from e e2
          join public.student_payments sp on sp.tenant_id = p_tenant and sp.asaas_payment_id = e2.payment_id
         where e2.bucket = 'ESTORNO' and e2.value < 0 and sp.status in ('RECEIVED', 'RECEIVED_IN_CASH')), 0), 2),
    'cartao_asaas',     round(-coalesce(sum(value) filter (where bucket = 'CARTAO_ASAAS'), 0), 2),
    'contas_pagas',     round(-coalesce(sum(value) filter (where bucket = 'CONTA_PAGA'), 0), 2),
    'outros',           round(-coalesce(sum(value) filter (where bucket = 'OUTRO'), 0), 2),
    'outros_tipos',     coalesce(to_jsonb(array_agg(distinct type) filter (where bucket = 'OUTRO')), '[]'::jsonb),
    'cobrancas_recebidas', count(*) filter (where type = 'PAYMENT_RECEIVED'))
    into v from e;
  return v;
end $$;
alter function private.asaas_month_costs(text, text) owner to postgres;

-- Taxa real média por cobrança recebida num período [de, até).
create or replace function private.asaas_real_fee_per_charge(p_tenant text, p_from date, p_to date)
returns numeric language sql stable security definer set search_path = '' as $$
  select case
    when p_from >= date '2026-01-01'
     and coalesce(private.asaas_statement_covered_until(p_tenant), date '1900-01-01') >= p_to - 1
    then (select round(-sum(value) filter (where private.asaas_statement_bucket(type) in ('TAXA_COBRANCA', 'TAXA_MENSAGERIA', 'TAXA_ANTECIPACAO'))
                       / nullif(count(*) filter (where type = 'PAYMENT_RECEIVED'), 0), 2)
            from private.asaas_statement_entries
           where tenant_id = p_tenant and entry_date >= p_from and entry_date < p_to)
  end
$$;
alter function private.asaas_real_fee_per_charge(text, date, date) owner to postgres;

-- Tráfego pago (Meta/Google): uma linha por plataforma e mês, já paga no último
-- dia do mês (entra no DRE daquele mês). Chamar de novo corrige o valor.
create or replace function public.finance_traffic_cost_upsert(
  p_platform text, p_month text, p_amount numeric, p_notes text default null, p_tenant text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant text;
  v_platform text := upper(btrim(coalesce(p_platform, '')));
  v_account text;
  v_ref text;
  v_day date;
  v_at timestamptz;
  v_row public.finance_one_off_costs%rowtype;
  v_tx uuid;
begin
  if private.asaas_statement_service_caller() then
    v_tenant := nullif(btrim(p_tenant), '');
    if v_tenant is null or not exists (select 1 from public.tenants where id = v_tenant) then
      raise exception 'Informe a escola (p_tenant)' using errcode = '22023';
    end if;
  else
    v_tenant := private.finance_director_tenant(p_tenant);
  end if;
  v_account := case v_platform when 'META' then '6.1.04' when 'GOOGLE' then '6.1.05' end;
  if v_account is null then raise exception 'Plataforma inválida (META ou GOOGLE)' using errcode = '22023'; end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido (AAAA-MM)' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000 then raise exception 'Valor inválido' using errcode = '22023'; end if;
  v_ref := 'trafego:' || lower(v_platform) || ':' || p_month;
  v_day := (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month')::date - 1;
  v_at := (v_day + time '12:00') at time zone 'America/Sao_Paulo';

  select * into v_row from public.finance_one_off_costs where tenant_id = v_tenant and external_ref = v_ref for update;
  if not found then
    insert into public.finance_one_off_costs (tenant_id, description, supplier, amount, account_code, kind,
                                              competence_month, due_date, notes, external_ref, created_by)
    values (v_tenant, 'Tráfego pago ' || initcap(lower(v_platform)) || ' ' || p_month,
            case v_platform when 'META' then 'Meta Ads' else 'Google Ads' end,
            round(p_amount, 2), v_account, 'VARIAVEL', p_month, v_day, nullif(btrim(p_notes), ''), v_ref, auth.uid())
    returning * into v_row;
  elsif v_row.status = 'CANCELADO' then
    raise exception 'Lançamento cancelado para % %; reabra pela tela', v_platform, p_month using errcode = '23514';
  else
    update public.finance_one_off_costs set amount = round(p_amount, 2), notes = coalesce(nullif(btrim(p_notes), ''), notes), updated_at = now()
     where id = v_row.id returning * into v_row;
  end if;

  if v_row.financial_transaction_id is null then
    insert into public.financial_transactions (tenant_id, type, category, amount, amount_cents, description, occurred_at, account_code)
    values (v_tenant, 'SAIDA', 'trafego_pago', v_row.amount, round(v_row.amount * 100), v_row.description, v_at, v_account)
    returning id into v_tx;
    update public.finance_one_off_costs set status = 'PAGO', paid_on = v_day, financial_transaction_id = v_tx, updated_at = now()
     where id = v_row.id;
  else
    v_tx := v_row.financial_transaction_id;
    update public.financial_transactions set amount = v_row.amount, amount_cents = round(v_row.amount * 100)
     where id = v_tx and tenant_id = v_tenant;
  end if;

  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, new_values)
  values (v_tenant, auth.uid(), coalesce(public._my_role(), 'SERVICE'), 'finance_traffic_cost_upsert', 'finance_one_off_costs', v_row.id::text,
          jsonb_build_object('platform', v_platform, 'month', p_month, 'amount', v_row.amount, 'external_ref', v_ref));
  return jsonb_build_object('ok', true, 'id', v_row.id, 'external_ref', v_ref, 'amount', v_row.amount,
                            'account_code', v_account, 'financial_transaction_id', v_tx);
end $$;
alter function public.finance_traffic_cost_upsert(text, text, numeric, text, text) owner to postgres;
revoke all on function public.finance_traffic_cost_upsert(text, text, numeric, text, text) from public, anon;
grant execute on function public.finance_traffic_cost_upsert(text, text, numeric, text, text) to authenticated, service_role;

-- Imposto da Wise Wolf: MEI com DAS fixo de 2026.
insert into public.finance_settings (tenant_id, tax_mode, tax_percent, tax_fixed_monthly, voice_brl_per_minute,
                                     asaas_fee_per_charge, usd_brl, extra_fixed_costs_monthly, updated_at)
select e.tenant, 'FIXED_MONTHLY', 0, 86.05, (e.cfg ->> 'voice_brl_per_minute')::numeric,
       (e.cfg ->> 'asaas_fee_per_charge')::numeric, (e.cfg ->> 'usd_brl')::numeric,
       (e.cfg ->> 'extra_fixed_costs_monthly')::numeric, now()
  from (select 'school-wise-wolf'::text as tenant, private.finance_settings_effective('school-wise-wolf') as cfg) e
 where exists (select 1 from public.tenants where id = 'school-wise-wolf')
on conflict (tenant_id) do update set tax_mode = 'FIXED_MONTHLY', tax_percent = 0, tax_fixed_monthly = 86.05, updated_at = now();


CREATE OR REPLACE FUNCTION public.finance_dre_completo(p_end_month text DEFAULT NULL::text, p_tenant text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant text := coalesce(nullif(btrim(p_tenant), ''), private.active_tenant_id(auth.uid()));
  v_end text;
  v_end_date date;
  v_cfg jsonb;
  v_tax_mode text;
  v_tax_pct numeric;
  v_tax_fixed numeric;
  v_rows jsonb := '[]'::jsonb;
  v_d jsonb;
  m date;
  v_mes text;
  v_asaas numeric;
  v_ia numeric;
  v_imp_lancado numeric;
  v_imp_est numeric;
  v_rec_liq numeric;
  v_lucro_bruto numeric;
  v_resultado numeric;
  v_ac jsonb;
  v_estorno numeric;
  v_fonte text;
  v_trafego numeric;
  v_a_classificar numeric := 0;
  v_sem_extrato int := 0;
  v_extra_alertas jsonb := '[]'::jsonb;
begin
  if not private.prepayment_caller_can_read(v_tenant) then
    raise exception 'Sem permissão para consultar o financeiro' using errcode = '42501';
  end if;
  v_end := coalesce(nullif(btrim(p_end_month), ''), to_char((now() at time zone 'America/Sao_Paulo')::date, 'YYYY-MM'));
  if v_end !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido (use AAAA-MM)'; end if;
  v_end_date := to_date(v_end || '-01', 'YYYY-MM-DD');

  v_cfg := private.finance_settings_effective(v_tenant);
  v_tax_mode := v_cfg ->> 'tax_mode';
  v_tax_pct := case when v_tax_mode = 'PERCENT_REVENUE' then (v_cfg ->> 'tax_percent')::numeric else 0 end;
  v_tax_fixed := case when v_tax_mode = 'FIXED_MONTHLY' then (v_cfg ->> 'tax_fixed_monthly')::numeric else 0 end;

  for i in reverse 11 .. 0 loop
    m := (v_end_date - make_interval(months => i))::date;
    v_mes := to_char(m, 'YYYY-MM');
    v_d := public.dre_gerencial(v_mes, v_tenant);

    -- Taxa REAL do extrato do Asaas quando o mês está coberto; senão, a
    -- estimativa antiga (mesmo corte de mês e status da receita do dre_gerencial).
    v_ac := private.asaas_month_costs(v_tenant, v_mes);
    if coalesce((v_ac ->> 'coberto')::boolean, false) then
      v_asaas := (v_ac ->> 'taxas_total')::numeric;
      v_estorno := (v_ac ->> 'estornos_a_deduzir')::numeric;
      v_fonte := 'extrato';
    else
      select coalesce(sum(case
               when nullif(sp.raw_payload -> 'payment' ->> 'netValue', '')::numeric < sp.value
               then sp.value - nullif(sp.raw_payload -> 'payment' ->> 'netValue', '')::numeric
               when sp.status = 'RECEIVED_IN_CASH' then 0
               else (v_cfg ->> 'asaas_fee_per_charge')::numeric
             end), 0)
        into v_asaas
        from public.student_payments sp
       where sp.tenant_id = v_tenant and sp.status in ('RECEIVED', 'RECEIVED_IN_CASH')
         and not private.is_unclassified_operator_receipt(sp.payment_type, sp.student_id, sp.raw_payload)
         and to_char(coalesce(sp.credited_at, sp.paid_at, sp.payment_date, sp.due_date), 'YYYY-MM') = v_mes;
      v_estorno := 0;
      v_fonte := 'estimativa';
      if m >= date '2026-01-01' then v_sem_extrato := v_sem_extrato + 1; end if;
    end if;
    v_a_classificar := v_a_classificar + coalesce((v_ac ->> 'cartao_asaas')::numeric, 0) + coalesce((v_ac ->> 'contas_pagas')::numeric, 0);
    v_trafego := coalesce((
      select sum((l ->> 'valor')::numeric) from jsonb_array_elements(v_d -> 'linhas') l
       where l ->> 'code' in ('6.1.04', '6.1.05')), 0);

    -- finance_student_economics projeta o mês corrente (× dias do mês ÷ dias
    -- decorridos); o DRE é realizado, então desfaz o fator.
    select coalesce(sum(e.ia), 0)
           / case when m = date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date
                  then (((m + interval '1 month')::date - m)::numeric
                        / greatest(((now() at time zone 'America/Sao_Paulo')::date - m) + 1, 1))
                  else 1 end
      into v_ia
      from private.finance_student_economics(v_tenant, v_mes) e;
    -- IA sem aluno (crons, gestão) também é custo da escola.
    select v_ia + coalesce(sum((greatest(ev.input_tokens - coalesce(ev.cached_tokens, 0), 0) * coalesce(pr.input_usd_per_1m, 0)
              + coalesce(ev.cached_tokens, 0) * coalesce(pr.cached_usd_per_1m, 0)
              + ev.output_tokens * coalesce(pr.output_usd_per_1m, 0)) / 1000000.0), 0) * (v_cfg ->> 'usd_brl')::numeric
      into v_ia
      from public.ai_usage_events ev
      left join public.ai_model_pricing pr on pr.model = ev.model
     where ev.tenant_id = v_tenant and ev.user_id is null
       and to_char(ev.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') = v_mes;

    v_imp_lancado := coalesce((
      select sum((l ->> 'valor')::numeric) from jsonb_array_elements(v_d -> 'linhas') l
       where l ->> 'code' = '4.1.01'), 0);
    v_imp_est := case when abs(v_imp_lancado) > 0 then 0
                      else round((v_d ->> 'receita_bruta')::numeric * v_tax_pct / 100.0
                                 + case when (v_d ->> 'receita_bruta')::numeric > 0 then v_tax_fixed else 0 end, 2) end;

    v_rec_liq := (v_d ->> 'receita_liquida')::numeric - v_asaas - v_imp_est - v_estorno;
    v_lucro_bruto := v_rec_liq - (v_d ->> 'custo_servicos')::numeric - v_ia;
    v_resultado := v_lucro_bruto - (v_d ->> 'despesas_operacionais')::numeric;

    v_rows := v_rows || jsonb_build_object(
      'mes', v_mes,
      'receita_bruta', (v_d ->> 'receita_bruta')::numeric,
      'deducoes_lancadas', (v_d ->> 'deducoes')::numeric,
      'taxas_asaas', round(v_asaas, 2),
      'taxas_asaas_fonte', v_fonte,
      'taxas_asaas_detalhe', case when v_fonte = 'extrato' then jsonb_build_object(
        'cobranca', (v_ac ->> 'taxa_cobranca')::numeric, 'mensageria', (v_ac ->> 'taxa_mensageria')::numeric,
        'antecipacao', (v_ac ->> 'taxa_antecipacao')::numeric) end,
      'estornos', round(v_estorno, 2),
      'estornos_no_extrato', coalesce((v_ac ->> 'estornos_extrato')::numeric, 0),
      'a_classificar_asaas', coalesce((v_ac ->> 'cartao_asaas')::numeric, 0) + coalesce((v_ac ->> 'contas_pagas')::numeric, 0),
      'trafego_pago', round(v_trafego, 2),
      'imposto_estimado', v_imp_est,
      'receita_liquida', round(v_rec_liq, 2),
      'custo_professores', (v_d ->> 'custo_servicos')::numeric,
      'custo_ia', round(v_ia, 2),
      'lucro_bruto', round(v_lucro_bruto, 2),
      'margem_bruta_pct', round(100 * v_lucro_bruto / nullif(v_rec_liq, 0), 1),
      'despesas_operacionais', (v_d ->> 'despesas_operacionais')::numeric,
      'resultado', round(v_resultado, 2),
      'margem_liquida_pct', round(100 * v_resultado / nullif(v_rec_liq, 0), 1),
      'resultado_dre_gerencial', (v_d ->> 'resultado')::numeric,
      'recebimentos_a_classificar', (v_d ->> 'recebimentos_a_classificar')::numeric,
      'aulas', (v_d -> 'indicadores' ->> 'aulas')::int,
      'alunos_atendidos', (v_d -> 'indicadores' ->> 'alunos_atendidos')::int
    );
  end loop;

  if v_a_classificar > 0 then
    v_extra_alertas := v_extra_alertas || jsonb_build_object('nivel', 'atencao',
      'texto', 'R$ ' || translate(to_char(v_a_classificar, 'FM999G990D00'), ',.', '.,') ||
        ' em faturas do Cartão Asaas e contas pagas pela conta Asaas ainda sem classificação: ficam FORA do resultado até serem classificadas (podem ser o tráfego pago já lançado).');
  end if;
  if v_sem_extrato > 0 then
    v_extra_alertas := v_extra_alertas || jsonb_build_object('nivel', 'info',
      'texto', v_sem_extrato || ' mês(es) sem extrato completo do Asaas: a taxa desses meses é estimada (valor − líquido ou R$ 1,99 por cobrança).');
  end if;

  return jsonb_build_object(
    'ate', v_end,
    'imposto_modo', v_tax_mode,
    'meses', v_rows,
    'total', (
      select jsonb_build_object(
        'receita_bruta', round(sum((r ->> 'receita_bruta')::numeric), 2),
        'taxas_asaas', round(sum((r ->> 'taxas_asaas')::numeric), 2),
        'estornos', round(sum((r ->> 'estornos')::numeric), 2),
        'a_classificar_asaas', round(sum((r ->> 'a_classificar_asaas')::numeric), 2),
        'trafego_pago', round(sum((r ->> 'trafego_pago')::numeric), 2),
        'imposto_estimado', round(sum((r ->> 'imposto_estimado')::numeric), 2),
        'custo_professores', round(sum((r ->> 'custo_professores')::numeric), 2),
        'custo_ia', round(sum((r ->> 'custo_ia')::numeric), 2),
        'despesas_operacionais', round(sum((r ->> 'despesas_operacionais')::numeric), 2),
        'resultado', round(sum((r ->> 'resultado')::numeric), 2))
      from jsonb_array_elements(v_rows) r),
    'alertas', (case when v_tax_mode = 'UNSET'
      then jsonb_build_array(jsonb_build_object('nivel', 'atencao',
        'texto', 'Imposto não configurado e não lançado: o resultado está sem imposto.'))
      else '[]'::jsonb end) || v_extra_alertas
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finance_dre_completo_meses(p_end_month text DEFAULT NULL::text, p_months integer DEFAULT 12, p_tenant text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant text := coalesce(nullif(btrim(p_tenant), ''), private.active_tenant_id(auth.uid()));
  v_end text;
  v_end_date date;
  v_cfg jsonb;
  v_tax_mode text;
  v_tax_pct numeric;
  v_tax_fixed numeric;
  v_rows jsonb := '[]'::jsonb;
  v_d jsonb;
  m date;
  v_mes text;
  v_asaas numeric;
  v_ia numeric;
  v_imp_lancado numeric;
  v_imp_est numeric;
  v_rec_liq numeric;
  v_lucro_bruto numeric;
  v_resultado numeric;
  v_ac jsonb;
  v_estorno numeric;
  v_fonte text;
  v_trafego numeric;
  v_a_classificar numeric := 0;
  v_sem_extrato int := 0;
  v_extra_alertas jsonb := '[]'::jsonb;
begin
  if not private.prepayment_caller_can_read(v_tenant) then
    raise exception 'Sem permissão para consultar o financeiro' using errcode = '42501';
  end if;
  v_end := coalesce(nullif(btrim(p_end_month), ''), to_char((now() at time zone 'America/Sao_Paulo')::date, 'YYYY-MM'));
  if v_end !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido (use AAAA-MM)'; end if;
  v_end_date := to_date(v_end || '-01', 'YYYY-MM-DD');

  v_cfg := private.finance_settings_effective(v_tenant);
  v_tax_mode := v_cfg ->> 'tax_mode';
  v_tax_pct := case when v_tax_mode = 'PERCENT_REVENUE' then (v_cfg ->> 'tax_percent')::numeric else 0 end;
  v_tax_fixed := case when v_tax_mode = 'FIXED_MONTHLY' then (v_cfg ->> 'tax_fixed_monthly')::numeric else 0 end;

  for i in reverse least(greatest(coalesce(p_months, 12), 1), 12) - 1 .. 0 loop
    m := (v_end_date - make_interval(months => i))::date;
    v_mes := to_char(m, 'YYYY-MM');
    v_d := public.dre_gerencial(v_mes, v_tenant);

    -- Taxa REAL do extrato do Asaas quando o mês está coberto; senão, a
    -- estimativa antiga (mesmo corte de mês e status da receita do dre_gerencial).
    v_ac := private.asaas_month_costs(v_tenant, v_mes);
    if coalesce((v_ac ->> 'coberto')::boolean, false) then
      v_asaas := (v_ac ->> 'taxas_total')::numeric;
      v_estorno := (v_ac ->> 'estornos_a_deduzir')::numeric;
      v_fonte := 'extrato';
    else
      select coalesce(sum(case
               when nullif(sp.raw_payload -> 'payment' ->> 'netValue', '')::numeric < sp.value
               then sp.value - nullif(sp.raw_payload -> 'payment' ->> 'netValue', '')::numeric
               when sp.status = 'RECEIVED_IN_CASH' then 0
               else (v_cfg ->> 'asaas_fee_per_charge')::numeric
             end), 0)
        into v_asaas
        from public.student_payments sp
       where sp.tenant_id = v_tenant and sp.status in ('RECEIVED', 'RECEIVED_IN_CASH')
         and not private.is_unclassified_operator_receipt(sp.payment_type, sp.student_id, sp.raw_payload)
         and to_char(coalesce(sp.credited_at, sp.paid_at, sp.payment_date, sp.due_date), 'YYYY-MM') = v_mes;
      v_estorno := 0;
      v_fonte := 'estimativa';
      if m >= date '2026-01-01' then v_sem_extrato := v_sem_extrato + 1; end if;
    end if;
    v_a_classificar := v_a_classificar + coalesce((v_ac ->> 'cartao_asaas')::numeric, 0) + coalesce((v_ac ->> 'contas_pagas')::numeric, 0);
    v_trafego := coalesce((
      select sum((l ->> 'valor')::numeric) from jsonb_array_elements(v_d -> 'linhas') l
       where l ->> 'code' in ('6.1.04', '6.1.05')), 0);

    -- finance_student_economics projeta o mês corrente (× dias do mês ÷ dias
    -- decorridos); o DRE é realizado, então desfaz o fator.
    select coalesce(sum(e.ia), 0)
           / case when m = date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date
                  then (((m + interval '1 month')::date - m)::numeric
                        / greatest(((now() at time zone 'America/Sao_Paulo')::date - m) + 1, 1))
                  else 1 end
      into v_ia
      from private.finance_student_economics(v_tenant, v_mes) e;
    -- IA sem aluno (crons, gestão) também é custo da escola.
    select v_ia + coalesce(sum((greatest(ev.input_tokens - coalesce(ev.cached_tokens, 0), 0) * coalesce(pr.input_usd_per_1m, 0)
              + coalesce(ev.cached_tokens, 0) * coalesce(pr.cached_usd_per_1m, 0)
              + ev.output_tokens * coalesce(pr.output_usd_per_1m, 0)) / 1000000.0), 0) * (v_cfg ->> 'usd_brl')::numeric
      into v_ia
      from public.ai_usage_events ev
      left join public.ai_model_pricing pr on pr.model = ev.model
     where ev.tenant_id = v_tenant and ev.user_id is null
       and to_char(ev.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') = v_mes;

    v_imp_lancado := coalesce((
      select sum((l ->> 'valor')::numeric) from jsonb_array_elements(v_d -> 'linhas') l
       where l ->> 'code' = '4.1.01'), 0);
    v_imp_est := case when abs(v_imp_lancado) > 0 then 0
                      else round((v_d ->> 'receita_bruta')::numeric * v_tax_pct / 100.0
                                 + case when (v_d ->> 'receita_bruta')::numeric > 0 then v_tax_fixed else 0 end, 2) end;

    v_rec_liq := (v_d ->> 'receita_liquida')::numeric - v_asaas - v_imp_est - v_estorno;
    v_lucro_bruto := v_rec_liq - (v_d ->> 'custo_servicos')::numeric - v_ia;
    v_resultado := v_lucro_bruto - (v_d ->> 'despesas_operacionais')::numeric;

    v_rows := v_rows || jsonb_build_object(
      'mes', v_mes,
      'receita_bruta', (v_d ->> 'receita_bruta')::numeric,
      'deducoes_lancadas', (v_d ->> 'deducoes')::numeric,
      'taxas_asaas', round(v_asaas, 2),
      'taxas_asaas_fonte', v_fonte,
      'taxas_asaas_detalhe', case when v_fonte = 'extrato' then jsonb_build_object(
        'cobranca', (v_ac ->> 'taxa_cobranca')::numeric, 'mensageria', (v_ac ->> 'taxa_mensageria')::numeric,
        'antecipacao', (v_ac ->> 'taxa_antecipacao')::numeric) end,
      'estornos', round(v_estorno, 2),
      'estornos_no_extrato', coalesce((v_ac ->> 'estornos_extrato')::numeric, 0),
      'a_classificar_asaas', coalesce((v_ac ->> 'cartao_asaas')::numeric, 0) + coalesce((v_ac ->> 'contas_pagas')::numeric, 0),
      'trafego_pago', round(v_trafego, 2),
      'imposto_estimado', v_imp_est,
      'receita_liquida', round(v_rec_liq, 2),
      'custo_professores', (v_d ->> 'custo_servicos')::numeric,
      'custo_ia', round(v_ia, 2),
      'lucro_bruto', round(v_lucro_bruto, 2),
      'margem_bruta_pct', round(100 * v_lucro_bruto / nullif(v_rec_liq, 0), 1),
      'despesas_operacionais', (v_d ->> 'despesas_operacionais')::numeric,
      'resultado', round(v_resultado, 2),
      'margem_liquida_pct', round(100 * v_resultado / nullif(v_rec_liq, 0), 1),
      'resultado_dre_gerencial', (v_d ->> 'resultado')::numeric,
      'recebimentos_a_classificar', (v_d ->> 'recebimentos_a_classificar')::numeric,
      'aulas', (v_d -> 'indicadores' ->> 'aulas')::int,
      'alunos_atendidos', (v_d -> 'indicadores' ->> 'alunos_atendidos')::int
    );
  end loop;

  if v_a_classificar > 0 then
    v_extra_alertas := v_extra_alertas || jsonb_build_object('nivel', 'atencao',
      'texto', 'R$ ' || translate(to_char(v_a_classificar, 'FM999G990D00'), ',.', '.,') ||
        ' em faturas do Cartão Asaas e contas pagas pela conta Asaas ainda sem classificação: ficam FORA do resultado até serem classificadas (podem ser o tráfego pago já lançado).');
  end if;
  if v_sem_extrato > 0 then
    v_extra_alertas := v_extra_alertas || jsonb_build_object('nivel', 'info',
      'texto', v_sem_extrato || ' mês(es) sem extrato completo do Asaas: a taxa desses meses é estimada (valor − líquido ou R$ 1,99 por cobrança).');
  end if;

  return jsonb_build_object(
    'ate', v_end,
    'imposto_modo', v_tax_mode,
    'meses', v_rows,
    'total', (
      select jsonb_build_object(
        'receita_bruta', round(sum((r ->> 'receita_bruta')::numeric), 2),
        'taxas_asaas', round(sum((r ->> 'taxas_asaas')::numeric), 2),
        'estornos', round(sum((r ->> 'estornos')::numeric), 2),
        'a_classificar_asaas', round(sum((r ->> 'a_classificar_asaas')::numeric), 2),
        'trafego_pago', round(sum((r ->> 'trafego_pago')::numeric), 2),
        'imposto_estimado', round(sum((r ->> 'imposto_estimado')::numeric), 2),
        'custo_professores', round(sum((r ->> 'custo_professores')::numeric), 2),
        'custo_ia', round(sum((r ->> 'custo_ia')::numeric), 2),
        'despesas_operacionais', round(sum((r ->> 'despesas_operacionais')::numeric), 2),
        'resultado', round(sum((r ->> 'resultado')::numeric), 2))
      from jsonb_array_elements(v_rows) r),
    'alertas', (case when v_tax_mode = 'UNSET'
      then jsonb_build_array(jsonb_build_object('nivel', 'atencao',
        'texto', 'Imposto não configurado e não lançado: o resultado está sem imposto.'))
      else '[]'::jsonb end) || v_extra_alertas
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finance_pricing_overview(p_tenant text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant text := coalesce(nullif(btrim(p_tenant), ''), private.active_tenant_id(auth.uid()));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_end date;
  v_start date;
  v_cfg jsonb;
  v_fee numeric;
  v_fee_real numeric;
  v_tax_mode text;
  v_tax_pct numeric;
  v_tax_fixed numeric;
  v_extra numeric;
  v_aulas numeric;
  v_custo numeric;
  v_custo_aula numeric;
  v_ia_aluno numeric;
  v_aluno_meses numeric;
  v_aproveitamento numeric;
  v_despesas_mes numeric;
  v_fixos numeric;
  v_ativos int;
  v_receita_media numeric;
  v_contrib_media numeric;
  v_das_rateado numeric;
  v_last_month text;
  v_meses jsonb;
  v_planos jsonb;
  v_alertas jsonb := '[]'::jsonb;
begin
  if not private.prepayment_caller_can_read(v_tenant) then
    raise exception 'Sem permissão para consultar o financeiro' using errcode = '42501';
  end if;

  v_end := date_trunc('month', v_today)::date;          -- 1º dia do mês corrente
  v_start := (v_end - interval '3 months')::date;
  v_last_month := to_char(v_end - 1, 'YYYY-MM');
  v_cfg := private.finance_settings_effective(v_tenant);
  v_fee := (v_cfg ->> 'asaas_fee_per_charge')::numeric;
  -- Taxa REAL média por cobrança (extrato do Asaas, 3 meses fechados), com
  -- mensageria e antecipação; sem extrato, a configuração.
  v_fee_real := private.asaas_real_fee_per_charge(v_tenant, (date_trunc('month', v_today) - interval '3 months')::date, date_trunc('month', v_today)::date);
  v_fee := coalesce(v_fee_real, v_fee);
  v_tax_mode := v_cfg ->> 'tax_mode';
  v_tax_pct := case when v_tax_mode = 'PERCENT_REVENUE' then (v_cfg ->> 'tax_percent')::numeric else 0 end;
  v_tax_fixed := case when v_tax_mode = 'FIXED_MONTHLY' then (v_cfg ->> 'tax_fixed_monthly')::numeric else 0 end;
  v_extra := (v_cfg ->> 'extra_fixed_costs_monthly')::numeric;

  -- Custo médio por aula (3 meses fechados), mesma view que paga o professor.
  select count(*), coalesce(sum(coalesce(v.rate_efetivo, 0)), 0)
    into v_aulas, v_custo
    from public.v_payable_class_logs v
    join public.profiles t on t.id = v.teacher_id
   where t.tenant_id = v_tenant
     and v.class_date >= v_start and v.class_date < v_end;
  v_custo_aula := round(v_custo / nullif(v_aulas, 0), 2);

  -- Por aluno-mês nos 3 meses: IA média e aproveitamento (aulas dadas ÷ previstas).
  with m as (
    select to_char(d, 'YYYY-MM') as mes
      from generate_series(v_start, v_end - 1, interval '1 month') d
  ), e as (
    select m.mes, x.*
      from m cross join lateral private.finance_student_economics(v_tenant, m.mes) x
  ), mes as (
    select e.mes,
           count(*) filter (where e.mensalidade > 0) as pagantes,
           sum(e.mensalidade) as mensalidades,
           sum(e.mensalidade - e.repasse - e.ia - v_fee
               - case when v_tax_mode = 'PERCENT_REVENUE' then e.imposto else 0 end)
             filter (where e.mensalidade > 0) as contrib
      from e group by e.mes
  )
  select
    (select round(sum(e.ia) / nullif(count(*) filter (where e.mensalidade > 0), 0), 2) from e),
    (select count(*) filter (where e.mensalidade > 0) from e),
    (select round(sum(e.aulas)::numeric
              / nullif(sum(e.classes_per_week * 52.0 / 12) filter (where e.classes_per_week > 0 and e.aulas > 0), 0), 3)
       from e where e.classes_per_week > 0 and e.aulas > 0),
    (select coalesce(jsonb_agg(jsonb_build_object(
        'mes', mes.mes, 'alunos_pagantes', mes.pagantes,
        'mensalidades', round(mes.mensalidades, 2),
        'margem_contribuicao', round(mes.contrib, 2)) order by mes.mes), '[]'::jsonb) from mes)
    into v_ia_aluno, v_aluno_meses, v_aproveitamento, v_meses;

  -- Despesas fixas lançadas no caixa (média mensal dos 3 meses fechados).
  select coalesce(sum(ft.amount), 0) / 3.0
    into v_despesas_mes
    from public.financial_transactions ft
    left join public.dre_category_map cm on cm.tenant_id = ft.tenant_id and cm.category = ft.category
    left join public.dre_accounts a on a.code = coalesce(ft.account_code, cm.account_code)
   where ft.tenant_id = v_tenant and ft.type = 'SAIDA'
     and ft.category is distinct from 'teacher_payout'
     and ft.refund_student_payment_id is null
     and coalesce(a.ledger_allowed, true)
     and coalesce(a.kind, 'DESPESA') = 'DESPESA'
     and coalesce(a.code, '6.9.99') not in ('6.1.01', '6.1.02', '6.3.02')
     -- DAS/imposto lançado no caixa não entra aqui: o imposto já vem de
     -- finance_settings (tax_fixed_monthly) e contaria duas vezes.
     and coalesce(a.code, '') <> '4.1.01'
     and lower(coalesce(ft.category, '')) !~ '(^|[^a-z])(das|simples|imposto|impostos)([^a-z]|$)'
     and lower(coalesce(ft.description, '')) !~ '(^|[^a-z])(guia (do )?das|das[ /-]?(mei|mensal|simples|[0-9])|simples nacional|imposto)([^a-z]|$)'
     and (coalesce(ft.occurred_at, ft.created_at) at time zone 'America/Sao_Paulo')::date >= v_start
     and (coalesce(ft.occurred_at, ft.created_at) at time zone 'America/Sao_Paulo')::date < v_end;

  v_fixos := round(v_despesas_mes + v_extra + v_tax_fixed, 2);

  -- Alunos pagantes e margem de contribuição do último mês fechado.
  select count(*) filter (where e.mensalidade > 0),
         round(avg(e.mensalidade) filter (where e.mensalidade > 0), 2),
         round(avg(e.mensalidade - e.repasse - e.ia - v_fee
                   - case when v_tax_mode = 'PERCENT_REVENUE' then e.imposto else 0 end)
               filter (where e.mensalidade > 0), 2)
    into v_ativos, v_receita_media, v_contrib_media
    from private.finance_student_economics(v_tenant, v_last_month) e;

  v_das_rateado := case when v_tax_fixed > 0 and coalesce(v_ativos, 0) > 0
                        then round(v_tax_fixed / v_ativos, 2) else 0 end;

  -- Planos do catálogo com custo previsto e preço mínimo.
  with cur as (
    select e.classes_per_week, e.fidelity_months, count(*) as n
      from private.finance_student_economics(v_tenant, v_last_month) e
     where e.mensalidade > 0
     group by 1, 2
  ), p as (
    select sp.id, sp.name, sp.classes_per_week, sp.fidelity_months, sp.monthly_price,
           round(sp.classes_per_week * 52.0 / 12 * coalesce(v_aproveitamento, 1), 1) as aulas_mes,
           round(sp.classes_per_week * 52.0 / 12 * coalesce(v_aproveitamento, 1) * coalesce(v_custo_aula, 0), 2) as repasse
      from public.student_pricing_plans sp
     where sp.tenant_id = v_tenant and sp.active
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'plan_id', p.id, 'plano', p.name,
      'aulas_semana', p.classes_per_week, 'fidelidade_meses', p.fidelity_months,
      'preco', p.monthly_price,
      'aulas_mes', p.aulas_mes,
      'repasse', p.repasse,
      'ia', coalesce(v_ia_aluno, 0),
      'asaas', v_fee,
      'imposto', round(p.monthly_price * v_tax_pct / 100.0 + v_das_rateado, 2),
      'margem', round(p.monthly_price - p.repasse - coalesce(v_ia_aluno, 0) - v_fee
                      - p.monthly_price * v_tax_pct / 100.0 - v_das_rateado, 2),
      'margem_pct', round(100 * (p.monthly_price - p.repasse - coalesce(v_ia_aluno, 0) - v_fee
                      - p.monthly_price * v_tax_pct / 100.0 - v_das_rateado) / nullif(p.monthly_price, 0), 1),
      'preco_minimo', round((p.repasse + coalesce(v_ia_aluno, 0) + v_fee + v_das_rateado)
                      / (1 - v_tax_pct / 100.0), 2),
      'alunos_no_plano', coalesce(c.n, 0)
    ) order by p.classes_per_week, p.fidelity_months desc), '[]'::jsonb)
    into v_planos
    from p
    left join cur c on c.classes_per_week = p.classes_per_week and c.fidelity_months = p.fidelity_months;

  if v_tax_mode = 'UNSET' then
    v_alertas := v_alertas || jsonb_build_object('nivel', 'atencao',
      'texto', 'Imposto ainda não configurado: preços mínimos e ponto de equilíbrio estão SEM imposto.');
  end if;
  if v_despesas_mes < 500 and v_extra = 0 then
    v_alertas := v_alertas || jsonb_build_object('nivel', 'critico',
      'texto', 'Poucas despesas fixas lançadas no caixa (média de R$ ' ||
        translate(to_char(v_despesas_mes, 'FM999G990D00'), ',.', '.,') ||
        '/mês). Sem aluguel, pró-labore, ferramentas e marketing, o ponto de equilíbrio fica baixo demais. Lance as despesas ou informe os custos fixos extras em Configurar.');
  end if;

  return jsonb_build_object(
    'base', jsonb_build_object('de', to_char(v_start, 'YYYY-MM'), 'ate', v_last_month),
    'config', v_cfg,
    'custo_por_aula', v_custo_aula,
    'aulas_base', v_aulas,
    'aproveitamento', v_aproveitamento,
    'ia_por_aluno', coalesce(v_ia_aluno, 0),
    'asaas_por_cobranca', v_fee,
    'asaas_por_cobranca_fonte', case when v_fee_real is null then 'configuracao' else 'extrato' end,
    'imposto_pct', v_tax_pct,
    'das_rateado', v_das_rateado,
    'meses', v_meses,
    'planos', v_planos,
    'equilibrio', jsonb_build_object(
      'despesas_lancadas_mes', round(v_despesas_mes, 2),
      'custos_fixos_extras', v_extra,
      'das_fixo', v_tax_fixed,
      'custos_fixos_mes', v_fixos,
      'alunos_pagantes', coalesce(v_ativos, 0),
      'mensalidade_media', v_receita_media,
      'margem_contribuicao_media', v_contrib_media,
      'alunos_para_empatar', case when coalesce(v_contrib_media, 0) > 0
                                  then ceil(v_fixos / v_contrib_media)::int end,
      'receita_para_empatar', case when coalesce(v_contrib_media, 0) > 0
                                   then round(ceil(v_fixos / v_contrib_media) * v_receita_media, 2) end,
      'folga_alunos', case when coalesce(v_contrib_media, 0) > 0
                           then coalesce(v_ativos, 0) - ceil(v_fixos / v_contrib_media)::int end,
      'resultado_estimado', round(coalesce(v_ativos, 0) * coalesce(v_contrib_media, 0) - v_fixos, 2)
    ),
    'alertas', v_alertas
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.finance_cashflow_projection(p_months integer DEFAULT 6, p_tenant text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tenant text := coalesce(nullif(btrim(p_tenant), ''), private.active_tenant_id(auth.uid()));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cur date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_base_start date;
  v_cfg jsonb;
  v_fee numeric;
  v_tax_mode text;
  v_tax_pct numeric;
  v_tax_fixed numeric;
  v_extra numeric;
  v_repasse_mes numeric;
  v_despesas_mes numeric;
  v_ia_mes numeric;
  v_fech_pendente numeric;
  v_fech_antigo numeric;
  v_n int := least(greatest(coalesce(p_months, 6), 1), 12);
  v_rows jsonb := '[]'::jsonb;
  v_acum numeric := 0;
  m date;
  v_recebido numeric;
  v_geradas numeric;
  v_n_geradas int;
  v_assinaturas numeric;
  v_n_assin int;
  v_entradas numeric;
  v_imposto numeric;
  v_asaas numeric;
  v_saidas numeric;
  v_saidas_feitas numeric;
  v_cash jsonb;
  v_outras_feitas numeric;
  v_repasse_feito numeric;
  v_desp_falta numeric;
begin
  if not private.prepayment_caller_can_read(v_tenant) then
    raise exception 'Sem permissão para consultar o financeiro' using errcode = '42501';
  end if;

  v_base_start := (v_cur - interval '3 months')::date;
  v_cfg := private.finance_settings_effective(v_tenant);
  v_fee := coalesce(private.asaas_real_fee_per_charge(v_tenant, (v_cur - interval '3 months')::date, v_cur),
                    (v_cfg ->> 'asaas_fee_per_charge')::numeric);
  v_tax_mode := v_cfg ->> 'tax_mode';
  v_tax_pct := case when v_tax_mode = 'PERCENT_REVENUE' then (v_cfg ->> 'tax_percent')::numeric else 0 end;
  v_tax_fixed := case when v_tax_mode = 'FIXED_MONTHLY' then (v_cfg ->> 'tax_fixed_monthly')::numeric else 0 end;
  v_extra := (v_cfg ->> 'extra_fixed_costs_monthly')::numeric;

  select coalesce(sum(coalesce(v.rate_efetivo, 0)), 0) / 3.0
    into v_repasse_mes
    from public.v_payable_class_logs v
    join public.profiles t on t.id = v.teacher_id
   where t.tenant_id = v_tenant and v.class_date >= v_base_start and v.class_date < v_cur;

  select coalesce(sum(ft.amount), 0) / 3.0
    into v_despesas_mes
    from public.financial_transactions ft
    left join public.dre_category_map cm on cm.tenant_id = ft.tenant_id and cm.category = ft.category
    left join public.dre_accounts a on a.code = coalesce(ft.account_code, cm.account_code)
   where ft.tenant_id = v_tenant and ft.type = 'SAIDA'
     and ft.category is distinct from 'teacher_payout'
     and ft.category is distinct from 'estorno_aporte_ou_movimentacao'
     and ft.refund_student_payment_id is null
     and coalesce(a.code, '6.9.99') <> '5.1.01'
     and (coalesce(ft.occurred_at, ft.created_at) at time zone 'America/Sao_Paulo')::date >= v_base_start
     and (coalesce(ft.occurred_at, ft.created_at) at time zone 'America/Sao_Paulo')::date < v_cur;

  select coalesce(sum(e.ia), 0) / 3.0
    into v_ia_mes
    from generate_series(v_base_start, v_cur - 1, interval '1 month') d
    cross join lateral private.finance_student_economics(v_tenant, to_char(d, 'YYYY-MM')) e;

  -- Folha dos 2 meses anteriores ainda sem pagamento: sai no mês corrente.
  -- Fechamento mais antigo em aberto é pendência de cadastro (pago por fora),
  -- não dinheiro a sair: vai para o alerta, não para a projeção.
  select coalesce(sum(tc.total_amount) filter (
           where tc.month_year >= to_char(v_cur - interval '2 months', 'YYYY-MM')), 0),
         coalesce(sum(tc.total_amount) filter (
           where tc.month_year < to_char(v_cur - interval '2 months', 'YYYY-MM')), 0)
    into v_fech_pendente, v_fech_antigo
    from public.teacher_closings tc
   where tc.tenant_id = v_tenant
     and tc.status not in ('PAGO', 'PAID', 'PAID_WAITING_NF', 'COMPLETED', 'REJECTED')
     and tc.paid_at is null
     and tc.month_year < to_char(v_cur, 'YYYY-MM');

  -- get_cashflow_unchecked deriva a escola do auth.uid(): só serve quando a
  -- escola pedida é a de quem consulta (super admin olhando outra escola não
  -- pode receber o caixa da própria).
  if v_tenant is distinct from (select p.tenant_id from public.profiles p where p.id = auth.uid()) then
    raise exception 'Caixa projetado só está disponível para a escola de quem consulta' using errcode = '42501';
  end if;
  v_cash := public.get_cashflow_unchecked(to_char(v_cur, 'YYYY-MM'));

  for i in 0 .. v_n - 1 loop
    m := (v_cur + make_interval(months => i))::date;

    select coalesce(sum(sp.value), 0), count(*)
      into v_geradas, v_n_geradas
      from public.student_payments sp
     where sp.tenant_id = v_tenant
       and sp.status in ('PENDING', 'OVERDUE', 'CONFIRMED')
       and sp.due_date >= m and sp.due_date < (m + interval '1 month')::date
       and not private.student_payment_is_covered(sp.id);

    -- Meses seguintes: aluno ativo pagante sem cobrança com vencimento no mês
    -- (a assinatura vai gerar). Não entra no mês corrente (a cobrança do mês já
    -- existiria) nem quem pagou o plano adiantado (recebimento ≥ 3 mensalidades
    -- nos últimos 12 meses).
    select coalesce(sum(p.monthly_fee), 0), count(*)
      into v_assinaturas, v_n_assin
      from public.profiles p
     where i > 0
       and p.tenant_id = v_tenant and p.role = 'STUDENT'
       and not coalesce(p.is_test_account, false)
       and p.status = 'Ativo' and lower(coalesce(p.lifecycle_status, '')) = 'active'
       and coalesce(p.monthly_fee, 0) > 0
       and not exists (
         select 1 from public.student_payments sp
          where sp.student_id = p.id and sp.tenant_id = v_tenant
            and sp.due_date >= m and sp.due_date < (m + interval '1 month')::date
            and sp.status not in ('DELETED', 'CANCELLED', 'REFUNDED'))
       -- Plano adiantado: a competência coberta vem de student_payment_allocations
       -- (exato para 3, 6 e 12 meses). Sem alocação (legado), cai na heurística
       -- de recebimento ≥ 3 mensalidades nos últimos 12 meses.
       and not exists (
         select 1 from public.student_payment_allocations al
          where al.student_id = p.id and al.tenant_id = v_tenant
            and al.status = 'ACTIVE' and al.competencia = m)
       and (exists (
              select 1 from public.student_payment_allocations al
               where al.student_id = p.id and al.tenant_id = v_tenant and al.status = 'ACTIVE')
            or not exists (
              select 1 from public.student_payments sp
               where sp.student_id = p.id and sp.tenant_id = v_tenant
                 and sp.status in ('RECEIVED', 'RECEIVED_IN_CASH', 'CONFIRMED')
                 and sp.value >= 3 * p.monthly_fee
                 and coalesce((sp.paid_at at time zone 'America/Sao_Paulo')::date, sp.payment_date, sp.due_date)
                     > (m - interval '12 months')::date));

    if i = 0 then
      v_recebido := coalesce((v_cash ->> 'entradas')::numeric, 0);
      v_outras_feitas := coalesce((v_cash -> 'saidas' ->> 'total')::numeric, 0)
        - coalesce((v_cash -> 'saidas' ->> 'professores')::numeric, 0);
      -- get_cashflow só conta repasse com status PAGO; fechamento com paid_at em
      -- PAID_WAITING_NF/UNDER_REVIEW/COMPLETED também já saiu do caixa.
      v_repasse_feito := coalesce((select sum(tc.total_amount)
                      from public.teacher_closings tc
                     where tc.tenant_id = v_tenant
                       and tc.status <> 'REJECTED'
                       and tc.paid_at is not null
                       and (tc.paid_at at time zone 'America/Sao_Paulo')::date >= v_cur
                       and (tc.paid_at at time zone 'America/Sao_Paulo')::date < (v_cur + interval '1 month')::date), 0);
      v_saidas_feitas := v_outras_feitas + v_repasse_feito;
    else
      v_recebido := 0;
      v_outras_feitas := 0;
      v_repasse_feito := 0;
      v_saidas_feitas := 0;
    end if;

    v_entradas := round(v_recebido + v_geradas + v_assinaturas, 2);
    v_imposto := round((v_geradas + v_assinaturas) * v_tax_pct / 100.0 + v_tax_fixed, 2);
    v_asaas := round((v_n_geradas + v_n_assin) * v_fee, 2);
    -- No mês corrente, o que já saiu (get_cashflow) entra como realizado e o
    -- previsto do mês só completa o que falta (nunca negativo).
    v_desp_falta := case when i = 0
      then greatest(v_despesas_mes + v_extra - coalesce((v_cash -> 'saidas' ->> 'despesas')::numeric, 0), 0)
      else 0 end;
    v_saidas := round(
      case when i = 0
        then v_saidas_feitas + v_fech_pendente + v_desp_falta
        else v_repasse_mes + v_despesas_mes + v_extra
      end + v_imposto + v_asaas + v_ia_mes, 2);
    v_acum := v_acum + v_entradas - v_saidas;

    v_rows := v_rows || jsonb_build_object(
      'mes', to_char(m, 'YYYY-MM'),
      'corrente', i = 0,
      'entradas', v_entradas,
      'entradas_recebidas', round(v_recebido, 2),
      'cobrancas_geradas', round(v_geradas, 2),
      'cobrancas_geradas_qtd', v_n_geradas,
      'assinaturas_previstas', round(v_assinaturas, 2),
      'assinaturas_previstas_qtd', v_n_assin,
      'saidas', v_saidas,
      'saidas_realizadas', round(v_saidas_feitas, 2),
      'repasse_realizado', round(v_repasse_feito, 2),
      -- Colunas somam "saidas": professores + despesas + imposto + asaas + ia.
      'repasse', round(case when i = 0 then v_repasse_feito + v_fech_pendente else v_repasse_mes end, 2),
      'despesas_fixas', round(case when i = 0 then v_outras_feitas + v_desp_falta else v_despesas_mes + v_extra end, 2),
      'imposto', v_imposto,
      'asaas', v_asaas,
      'ia', round(v_ia_mes, 2),
      'saldo_mes', round(v_entradas - v_saidas, 2),
      'saldo_acumulado', round(v_acum, 2)
    );
  end loop;

  return jsonb_build_object(
    'gerado_em', v_today,
    'base', jsonb_build_object('de', to_char(v_base_start, 'YYYY-MM'), 'ate', to_char(v_cur - 1, 'YYYY-MM')),
    'premissas', jsonb_build_object(
      'repasse_medio_mes', round(v_repasse_mes, 2),
      'despesas_fixas_media_mes', round(v_despesas_mes, 2),
      'custos_fixos_extras', v_extra,
      'ia_media_mes', round(v_ia_mes, 2),
      'fechamentos_pendentes', round(v_fech_pendente, 2),
      'fechamentos_antigos_em_aberto', round(v_fech_antigo, 2),
      'imposto_modo', v_tax_mode
    ),
    'inadimplencia', v_cash -> 'inadimplencia',
    'meses', v_rows,
    'alertas', case when v_tax_mode = 'UNSET'
      then jsonb_build_array(jsonb_build_object('nivel', 'atencao',
        'texto', 'Imposto não configurado: a projeção não reserva dinheiro para imposto.'))
      else '[]'::jsonb end
      || case when v_fech_antigo > 0
      then jsonb_build_array(jsonb_build_object('nivel', 'atencao',
        'texto', 'Há R$ ' || translate(to_char(v_fech_antigo, 'FM999G990D00'), ',.', '.,') ||
          ' em fechamentos de professor de mais de 2 meses ainda sem pagamento registrado. Ficaram fora da projeção: confira se já foram pagos e registre.'))
      else '[]'::jsonb end
      || jsonb_build_array(jsonb_build_object('nivel', 'info',
        'texto', 'Inadimplência vencida (' || coalesce(v_cash -> 'inadimplencia' ->> 'count', '0') ||
          ' cobranças) não entra como entrada prevista. O saldo acumulado parte de zero: o sistema não conhece o saldo do banco.'))
  );
end;
$function$;
