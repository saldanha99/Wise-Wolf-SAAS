-- Teste do convite de parceiro e do afiliado (migration 20261201020000).
-- Roda como supabase_admin numa transação desfeita; sai com erro na 1ª falha.
\set ON_ERROR_STOP on
begin;

create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;

do $t$
declare
  ids uuid[];
  u_p uuid; u_q uuid; u_r uuid; u_s uuid;
  tok text; tok_exp text; tok_q text;
  res jsonb;
  acc_p uuid; acc_q uuid; acc_r uuid;
  code_p text; code_q text;
  plan_prof uuid;
  ck_m uuid; ck_y uuid;
  pay1 bigint; pay13 bigint; pay_y bigint;
  v numeric;
begin
  select array_agg(id) into ids from (
    select u.id from auth.users u
     where not exists (select 1 from public.hub_accounts h where h.owner_user_id = u.id)
       and exists (select 1 from public.profiles p where p.id = u.id
                    and lower(coalesce(p.lifecycle_status,'')) = 'active'
                    and coalesce(p.tenant_id, '') <> 'wolfie-direct')
     order by u.id limit 4) x;
  if coalesce(array_length(ids, 1), 0) < 4 then raise exception 'precisa de 4 usuários sem conta do Hub'; end if;
  u_p := ids[1]; u_q := ids[2]; u_r := ids[3]; u_s := ids[4];

  -- 1) Convites: inválido, válido, expirado, usado
  tok := public.hub_create_partner_invite('Teste P', 7);
  tok_q := public.hub_create_partner_invite('Teste Q', 7);
  tok_exp := public.hub_create_partner_invite('Teste expirado', 7);
  update private.hub_partner_invites set expires_at = now() - interval '1 minute'
   where token_sha256 = encode(extensions.digest(tok_exp, 'sha256'), 'hex');
  if (public.hub_partner_invite_preview('zz') ->> 'code') <> 'INVITE_INVALID' then raise exception 'FALHA: token mal formado'; end if;
  if (public.hub_partner_invite_preview(repeat('0', 64)) ->> 'code') <> 'INVITE_INVALID' then raise exception 'FALHA: token inexistente'; end if;
  if (public.hub_partner_invite_preview(tok) ->> 'status') <> 'VALID' then raise exception 'FALHA: convite válido'; end if;
  if (public.hub_partner_invite_preview(tok_exp) ->> 'code') <> 'INVITE_EXPIRED' then raise exception 'FALHA: expirado'; end if;
  if exists (select 1 from private.hub_partner_invites where token_sha256 = tok) then raise exception 'FALHA: token em texto'; end if;

  -- 2) P aceita sem ter conta: conta criada, MASTER internal, código
  perform pg_temp.as_user(u_p);
  res := public.hub_accept_partner_invite(tok_exp);
  if (res ->> 'code') <> 'INVITE_EXPIRED' then raise exception 'FALHA: aceitou expirado %', res; end if;
  res := public.hub_accept_partner_invite(tok);
  if not (res ->> 'ok')::boolean then raise exception 'FALHA: aceite P %', res; end if;
  acc_p := (res ->> 'account_id')::uuid; code_p := res ->> 'code';
  if not exists (select 1 from public.hub_subscriptions s join public.hub_plans pl on pl.id = s.plan_id
                  where s.account_id = acc_p and s.status = 'ACTIVE' and s.provider = 'internal'
                    and pl.code = 'INSTITUTIONAL' and (s.metadata ->> 'exclude_from_metrics')::boolean) then
    raise exception 'FALHA: MASTER de cortesia';
  end if;
  if exists (select 1 from public.hub_subscriptions s where s.account_id = acc_p and s.status = 'TRIALING') then
    raise exception 'FALHA: gastou o teste';
  end if;
  -- mesmo convite de novo pela mesma pessoa: idempotente; por outra: usado
  if not (public.hub_accept_partner_invite(tok) ->> 'ok')::boolean then raise exception 'FALHA: idempotência'; end if;
  perform pg_temp.as_user(u_q);
  if (public.hub_accept_partner_invite(tok) ->> 'code') <> 'INVITE_USED' then raise exception 'FALHA: convite usado aceito'; end if;
  if (public.hub_partner_invite_preview(tok) ->> 'code') <> 'INVITE_USED' then raise exception 'FALHA: prévia de usado'; end if;
  res := public.hub_accept_partner_invite(tok_q);
  acc_q := (res ->> 'account_id')::uuid; code_q := res ->> 'code';
  if acc_q is null then raise exception 'FALHA: aceite Q %', res; end if;

  -- 3) Autoindicação bloqueada
  perform pg_temp.as_user(u_p);
  if (public.hub_record_referral(code_p) ->> 'code') <> 'SELF_REFERRAL' then raise exception 'FALHA: autoindicação'; end if;

  -- 4) R se cadastra (conta nova, sem pagar) e registra P; depois Q não sobrescreve
  perform pg_temp.as_user(u_r);
  select id into plan_prof from public.hub_plans where code = 'PROFESSOR_PRO';
  insert into public.hub_accounts (account_type, audience, name, owner_user_id, status)
  values ('PERSONAL', 'EDUCATOR', 'Roberta Indicada Silva', u_r, 'ACTIVE') returning id into acc_r;
  insert into public.hub_memberships (account_id, user_id, membership_role, status) values (acc_r, u_r, 'OWNER', 'ACTIVE');
  if (public.hub_record_referral('naoexiste99') ->> 'code') <> 'CODE_INVALID' then raise exception 'FALHA: código inválido'; end if;
  if not (public.hub_record_referral(upper(code_p)) ->> 'ok')::boolean then raise exception 'FALHA: indicação de R'; end if;
  if (public.hub_record_referral(code_q) ->> 'code') <> 'ALREADY_REFERRED' then raise exception 'FALHA: ref sobrescrito'; end if;
  if (select affiliate_account_id from public.hub_referrals where referred_account_id = acc_r) <> acc_p then
    raise exception 'FALHA: primeiro toque perdido';
  end if;
  -- conta antiga (> 30 dias) não é elegível
  perform pg_temp.as_user(u_s);
  insert into public.hub_accounts (account_type, audience, name, owner_user_id, status, created_at)
  values ('PERSONAL', 'EDUCATOR', 'Conta Antiga', u_s, 'ACTIVE', now() - interval '40 days');
  if (public.hub_record_referral(code_p) ->> 'code') <> 'ACCOUNT_NOT_NEW' then raise exception 'FALHA: conta antiga'; end if;

  -- 5) Comissão: mensal 30% sem juros; para no mês 13; anual uma vez; estorno negativo
  insert into public.hub_checkout_sessions (account_id, plan_id, requested_by, billing_cycle, billing_type, amount, status, metadata)
  values (acc_r, plan_prof, u_r, 'MONTHLY', 'PIX', 79, 'PAID', '{"test_fixture": true}') returning id into ck_m;
  insert into public.hub_subscription_payments (provider, provider_payment_id, checkout_id, account_id, product_family, status, period_starts_at, period_ends_at, metadata)
  values ('ASAAS', 'pay_test_m1', ck_m, acc_r, 'HUB_CORE', 'APPLIED', '2026-12-01', '2027-01-01', '{"test_fixture": true}') returning id into pay1;
  select amount into v from public.hub_affiliate_commissions where payment_id = pay1 and kind = 'COMMISSION';
  if v is distinct from 23.70 then raise exception 'FALHA: comissão mensal % (esperado 23,70)', v; end if;
  -- mês 12 ainda conta; mês 13 não
  insert into public.hub_subscription_payments (provider, provider_payment_id, checkout_id, account_id, product_family, status, period_starts_at, metadata)
  values ('ASAAS', 'pay_test_m12', ck_m, acc_r, 'HUB_CORE', 'APPLIED', '2027-11-01', '{"renewal": true, "test_fixture": true}');
  insert into public.hub_subscription_payments (provider, provider_payment_id, checkout_id, account_id, product_family, status, period_starts_at, metadata)
  values ('ASAAS', 'pay_test_m13', ck_m, acc_r, 'HUB_CORE', 'APPLIED', '2027-12-01', '{"renewal": true, "test_fixture": true}') returning id into pay13;
  if (select count(*) from public.hub_affiliate_commissions where referred_account_id = acc_r) <> 2 then
    raise exception 'FALHA: contagem até o mês 12';
  end if;
  if exists (select 1 from public.hub_affiliate_commissions where payment_id = pay13) then
    raise exception 'FALHA: comissão no mês 13';
  end if;
  -- anual com juros no checkout: base é o valor sem juros
  insert into public.hub_checkout_sessions (account_id, plan_id, requested_by, billing_cycle, billing_type, amount, status, metadata)
  values (acc_r, plan_prof, u_r, 'YEARLY', 'CREDIT_CARD', 833.88, 'PAID', '{"commission_base": 758.40, "test_fixture": true}') returning id into ck_y;
  insert into public.hub_subscription_payments (provider, provider_payment_id, checkout_id, account_id, product_family, status, period_starts_at, metadata)
  values ('ASAAS', 'pay_test_y1', ck_y, acc_r, 'HUB_CORE', 'APPLIED', '2027-01-15', '{"test_fixture": true}') returning id into pay_y;
  select amount into v from public.hub_affiliate_commissions where payment_id = pay_y;
  if v is distinct from 227.52 then raise exception 'FALHA: anual % (esperado 227,52 = 30%% de 758,40, sem juros)', v; end if;
  -- reaplicar o mesmo pagamento não duplica; estorno gera negativo
  update public.hub_subscription_payments set status = 'APPLIED', updated_at = now() where id = pay1;
  update public.hub_subscription_payments set status = 'REVERSED', reversed_at = now() where id = pay1;
  select amount into v from public.hub_affiliate_commissions where payment_id = pay1 and kind = 'REVERSAL';
  if v is distinct from -23.70 then raise exception 'FALHA: estorno %', v; end if;
  if (select count(*) from public.hub_affiliate_commissions where payment_id = pay1) <> 2 then raise exception 'FALHA: duplicou'; end if;

  -- 5b) commission_base inválido não derruba o pagamento: usa o amount
  insert into public.hub_checkout_sessions (account_id, plan_id, requested_by, billing_cycle, billing_type, amount, status, metadata)
  values (acc_r, plan_prof, u_r, 'MONTHLY', 'PIX', 79, 'PAID', '{"commission_base": "abc", "test_fixture": true}') returning id into ck_m;
  insert into public.hub_subscription_payments (provider, provider_payment_id, checkout_id, account_id, product_family, status, period_starts_at, metadata)
  values ('ASAAS', 'pay_test_bad_base', ck_m, acc_r, 'HUB_CORE', 'APPLIED', '2027-02-01', '{"renewal": true, "test_fixture": true}') returning id into pay1;
  select amount into v from public.hub_affiliate_commissions where payment_id = pay1;
  if v is distinct from 23.70 then raise exception 'FALHA: base inválida %', v; end if;

  -- 6) Isolamento da tela Indicações
  perform pg_temp.as_user(u_p);
  res := public.hub_my_referrals();
  if not (res ->> 'is_partner')::boolean or jsonb_array_length(res -> 'referrals') <> 1 then raise exception 'FALHA: P vê %', res; end if;
  if (res -> 'referrals' -> 0 ->> 'label_masked') <> 'Roberta S.' then raise exception 'FALHA: nome não mascarado %', res -> 'referrals' -> 0; end if;
  if (res -> 'referrals' -> 0 ->> 'commission_total')::numeric <> 23.70 + 23.70 + 227.52 - 23.70 + 23.70 then
    raise exception 'FALHA: total do indicado %', res -> 'referrals' -> 0;
  end if;
  if position(code_p in res ->> 'link') = 0 then raise exception 'FALHA: link'; end if;
  if (public.hub_my_referrals('2026-99') ->> 'is_partner')::boolean is not true then raise exception 'FALHA: mês inválido'; end if;
  perform pg_temp.as_user(u_q);
  res := public.hub_my_referrals();
  if jsonb_array_length(res -> 'referrals') <> 0 or (res -> 'totals' ->> 'pending')::numeric <> 0 then
    raise exception 'FALHA: Q vê indicados de P %', res;
  end if;
  perform pg_temp.as_user(u_r);
  if (public.hub_my_referrals() ->> 'is_partner')::boolean then raise exception 'FALHA: não parceiro vê Indicações'; end if;

  -- 7) Navegador não lê as tabelas nem cria convite
  if has_table_privilege('authenticated', 'public.hub_affiliate_commissions', 'select')
     or has_table_privilege('authenticated', 'public.hub_referrals', 'select')
     or has_function_privilege('authenticated', 'public.hub_create_partner_invite(text, integer)', 'execute')
     or has_function_privilege('anon', 'public.hub_accept_partner_invite(text)', 'execute') then
    raise exception 'FALHA: permissão aberta';
  end if;
  if not has_function_privilege('anon', 'public.hub_partner_invite_preview(text)', 'execute') then
    raise exception 'FALHA: prévia precisa ser pública';
  end if;

  raise notice 'OK: parceiro e afiliado — 7 grupos de checagem passaram';
end
$t$;

rollback;
