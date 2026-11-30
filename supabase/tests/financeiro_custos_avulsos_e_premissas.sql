-- Custos avulsos (contas a pagar) e premissas do valuation. Roda com ROLLBACK.
begin;
do $$
declare
  v_actor uuid := private.management_group_default_actor('school-wise-wolf');
  v_id uuid; v_tx uuid; r jsonb; v_teacher uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_actor::text, true);
  execute 'set local role authenticated';

  r := public.finance_one_off_cost_save('{"description":"Tráfego Meta (teste)","supplier":"Meta","amount":300,"account_code":"6.1.03","due_date":"2026-12-05"}'::jsonb);
  v_id := (r->>'id')::uuid;
  if jsonb_array_length(public.finance_one_off_costs_list()->'items') < 1 then raise exception 'custo não listado'; end if;
  r := public.finance_one_off_cost_pay(v_id, '2026-12-05');
  v_tx := (r->>'financial_transaction_id')::uuid;
  if v_tx is null then raise exception 'pagar não lançou no caixa'; end if;
  if (public.finance_one_off_cost_pay(v_id, '2026-12-05')->>'idempotent') is distinct from 'true' then raise exception 'pagar duas vezes duplicou'; end if;
  begin
    perform public.finance_one_off_cost_save('{"description":"x","amount":10,"account_code":"9.9.99","due_date":"2026-12-05"}'::jsonb);
    raise exception 'conta inválida aceita';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.finance_one_off_cost_cancel(v_id);
    raise exception 'cancelou custo pago';
  exception when sqlstate '23514' then null; end;
  if jsonb_array_length(public.finance_dre_completo_meses(to_char(current_date, 'YYYY-MM'), 2)->'meses') <> 2 then raise exception 'DRE em pedaços não devolveu 2 meses'; end if;
  perform public.finance_valuation_assumptions_save('{"custosForaDoSistemaMensal":500}'::jsonb);
  if (public.finance_valuation_assumptions_get()->>'custosForaDoSistemaMensal') is distinct from '500' then raise exception 'premissas não salvas'; end if;

  -- Professor não mexe no financeiro.
  select id into v_teacher from public.profiles where tenant_id = 'school-wise-wolf' and role = 'TEACHER' and lifecycle_status = 'active' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_teacher::text, true);
  begin
    perform public.finance_one_off_costs_list();
    raise exception 'professor leu custos';
  exception when sqlstate '42501' then null; end;
  execute 'reset role';
  if not exists (select 1 from public.financial_transactions where id = v_tx and type = 'SAIDA' and account_code = '6.1.03' and amount = 300) then
    raise exception 'saída no caixa errada';
  end if;
  raise notice 'financeiro_custos_avulsos_e_premissas: ok';
end $$;
rollback;
