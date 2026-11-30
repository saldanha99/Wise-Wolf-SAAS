-- Contabilidade do MEI (migration 20261130160000). Roda com rollback.
begin;
do $t$
declare v_actor uuid := private.management_group_default_actor('school-wise-wolf'); r jsonb; n int; v_before numeric; v_after numeric;
begin
  select count(*) into n from public.mei_das where tenant_id = 'school-wise-wolf';
  if n <> 30 then raise exception 'esperava 30 competências, veio %', n; end if;
  if (select count(*) from public.mei_das where tenant_id = 'school-wise-wolf' and status = 'PAGO' and financial_transaction_id is null) > 0 then
    raise exception 'DAS pago sem lançamento no caixa'; end if;
  if (select due_date from public.mei_das where tenant_id = 'school-wise-wolf' and competence_month = '2026-11') <> '2026-12-21' then
    raise exception 'vencimento de nov/2026 deveria ser 21/12/2026'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_actor::text, true);
  set local role authenticated;

  if jsonb_array_length(public.mei_das_list()) <> 30 then raise exception 'lista da direção incompleta'; end if;
  begin perform public.mei_das_set('2025-03', 'PAGO'); raise exception 'aceitou pago sem data';
  exception when sqlstate '22023' then null; end;
  begin perform public.mei_das_set('2026-01', 'A_CONFIRMAR'); raise exception 'desfez DAS já no caixa';
  exception when sqlstate '23514' then null; end;

  select coalesce(sum(amount), 0) into v_before from public.financial_transactions where tenant_id = 'school-wise-wolf' and category = 'das_mei';
  perform public.mei_das_set('2025-03', 'PAGO', '2025-04-18');
  perform public.mei_das_set('2025-03', 'PAGO', '2025-04-18');
  select coalesce(sum(amount), 0) into v_after from public.financial_transactions where tenant_id = 'school-wise-wolf' and category = 'das_mei';
  if v_after - v_before <> 80.90 then raise exception 'marcar pago 2x deveria lançar 1x (%)', v_after - v_before; end if;

  r := public.finance_bank_import('[{"ref":"t:1","date":"2026-11-05","description":"Meta Ads","amount":10,"account_code":"6.1.03"},{"ref":"t:1","date":"2026-11-05","description":"Meta Ads","amount":10,"account_code":"6.1.03"}]'::jsonb);
  if (r->>'importados')::int <> 1 or (r->>'repetidos')::int <> 1 then raise exception 'dedupe do extrato: %', r; end if;
  r := public.finance_bank_import('[{"ref":"t:1","date":"2026-11-05","description":"Meta Ads","amount":10,"account_code":"6.1.03"}]'::jsonb);
  if (r->>'importados')::int <> 0 then raise exception 'reimportou a mesma linha'; end if;
  begin perform public.finance_bank_import('[{"ref":"t:2","date":"2026-11-05","description":"x","amount":1,"account_code":"3.1.01"}]'::jsonb); raise exception 'aceitou conta de receita';
  exception when sqlstate '22023' then null; end;
  reset role;
end
$t$;
-- quem não é da direção não lê
do $t$
declare v_teacher uuid;
begin
  select id into v_teacher from public.profiles where tenant_id = 'school-wise-wolf' and role = 'TEACHER' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_teacher::text, true);
  set local role authenticated;
  begin perform public.mei_das_list(); raise exception 'professor leu o DAS';
  exception when sqlstate '42501' then null; end;
  reset role;
end
$t$;
select 'ok contabilidade_mei' as resultado;
rollback;
