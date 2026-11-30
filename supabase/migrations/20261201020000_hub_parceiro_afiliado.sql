-- Convite de PARCEIRO e afiliado mínimo do Hub (pedido do Vinícius, 30/11).
--
-- * Convite: link /parceiro/<token>, uso único, 7 dias; o token só existe como
--   hash aqui. Aceitar marca a conta como parceira, dá o MASTER de cortesia
--   (provider internal, fora do Asaas, da receita e das métricas) e cria o
--   código de indicação.
-- * Indicação: primeiro toque gravado na conta do indicado, imutável, sem
--   autoindicação, só para conta nova (até 30 dias) e que ainda não pagou.
-- * Comissão: 30% do valor do plano SEM juros (checkout.metadata.commission_base
--   quando existir; senão checkout.amount), só nos 12 primeiros meses contados do
--   primeiro pagamento do indicado; o anual é um pagamento só, logo comissão uma
--   vez; estorno gera lançamento negativo. Fechamento e Pix: manuais pelo admin.
-- Só aditiva. Rollback no fim (comentado).

begin;

-- 1) Convites
create table if not exists private.hub_partner_invites (
  id uuid primary key default gen_random_uuid(),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  label text check (label is null or char_length(label) <= 120),
  created_by text not null default current_user,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by_account_id uuid references public.hub_accounts(id) on delete set null,
  revoked_at timestamptz
);
alter table private.hub_partner_invites enable row level security;

-- 2) Parceiros, códigos, indicações e comissões
create table if not exists public.hub_partners (
  account_id uuid primary key references public.hub_accounts(id) on delete restrict,
  invite_id uuid,
  commission_pct numeric(5, 2) not null default 30 check (commission_pct > 0 and commission_pct <= 50),
  commission_months integer not null default 12 check (commission_months between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.hub_affiliate_codes (
  code text primary key check (code ~ '^[a-z0-9]{6,20}$'),
  account_id uuid not null unique references public.hub_accounts(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.hub_referrals (
  referred_account_id uuid primary key references public.hub_accounts(id) on delete restrict,
  affiliate_account_id uuid not null references public.hub_accounts(id) on delete restrict,
  code text not null references public.hub_affiliate_codes(code) on delete restrict,
  created_at timestamptz not null default now(),
  check (referred_account_id <> affiliate_account_id)
);
create index if not exists hub_referrals_affiliate_idx on public.hub_referrals (affiliate_account_id, created_at desc);

create table if not exists public.hub_affiliate_commissions (
  id bigint generated always as identity primary key,
  affiliate_account_id uuid not null references public.hub_accounts(id) on delete restrict,
  referred_account_id uuid not null references public.hub_accounts(id) on delete restrict,
  payment_id bigint not null references public.hub_subscription_payments(id) on delete restrict,
  kind text not null check (kind in ('COMMISSION', 'REVERSAL')),
  base_amount numeric(12, 2) not null check (base_amount >= 0),
  pct numeric(5, 2) not null,
  amount numeric(12, 2) not null,
  competence date not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  settlement_ref text,
  unique (payment_id, kind),
  check ((kind = 'COMMISSION' and amount >= 0) or (kind = 'REVERSAL' and amount <= 0))
);
create index if not exists hub_affiliate_commissions_affiliate_idx
  on public.hub_affiliate_commissions (affiliate_account_id, competence);

alter table public.hub_partners enable row level security;
alter table public.hub_affiliate_codes enable row level security;
alter table public.hub_referrals enable row level security;
alter table public.hub_affiliate_commissions enable row level security;
revoke all on public.hub_partners, public.hub_affiliate_codes, public.hub_referrals,
  public.hub_affiliate_commissions from anon, authenticated;

-- Conta do Hub do usuário logado (a pessoal, de quem é dono).
create or replace function private.hub_my_owned_account()
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select a.id
    from public.hub_accounts a
   where a.owner_user_id = auth.uid()
     and a.account_type = 'PERSONAL'
     and a.status = 'ACTIVE'
   order by a.created_at, a.id
   limit 1;
$$;

create or replace function private.hub_new_affiliate_code()
returns text
language plpgsql
volatile
set search_path to ''
as $$
declare
  v text;
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  i int;
begin
  loop
    v := '';
    for i in 1..8 loop
      v := v || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.hub_affiliate_codes c where c.code = v);
  end loop;
  return v;
end;
$$;

-- 3) Criar convite (direção, por SQL ou pelo admin com service_role).
create or replace function public.hub_create_partner_invite(p_label text default null, p_days integer default 7)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if p_days is null or p_days < 1 or p_days > 30 then
    raise exception 'invalid_invite_days' using errcode = '22023';
  end if;
  insert into private.hub_partner_invites (token_sha256, label, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), left(p_label, 120), now() + make_interval(days => p_days));
  return v_token;
end;
$$;

-- 4) Prévia do convite (página pública /parceiro/<token>), sem dados pessoais.
--    Contrato do front: {ok:true, status:'VALID', label, expires_at} ou
--    {ok:false, code:'INVITE_INVALID'|'INVITE_USED'|'INVITE_EXPIRED'}.
create or replace function public.hub_partner_invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v private.hub_partner_invites%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'INVITE_INVALID');
  end if;
  select * into v from private.hub_partner_invites
   where token_sha256 = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found or v.revoked_at is not null then
    return jsonb_build_object('ok', false, 'code', 'INVITE_INVALID');
  end if;
  if v.used_at is not null then
    return jsonb_build_object('ok', false, 'code', 'INVITE_USED');
  end if;
  if v.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'INVITE_EXPIRED');
  end if;
  return jsonb_build_object('ok', true, 'status', 'VALID', 'label', v.label, 'expires_at', v.expires_at);
end;
$$;

-- 5) Aceitar o convite (usuário logado). Se ainda não há conta do Hub, cria a
--    pessoal (mesmo caminho do hub_claim_trial, SEM gastar o teste).
--    Contrato: {ok:true, account_id, code} ou {ok:false, code}.
create or replace function public.hub_accept_partner_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_user uuid := auth.uid();
  v_inv private.hub_partner_invites%rowtype;
  v_profile public.profiles%rowtype;
  v_account public.hub_accounts%rowtype;
  v_plan uuid;
  v_code text;
begin
  if v_user is null then
    return jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'INVITE_INVALID');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hub-claim-trial:' || v_user::text, 0));
  select * into v_inv from private.hub_partner_invites
   where token_sha256 = encode(extensions.digest(p_token, 'sha256'), 'hex')
   for update;
  if not found or v_inv.revoked_at is not null then
    return jsonb_build_object('ok', false, 'code', 'INVITE_INVALID');
  end if;

  select * into v_account from public.hub_accounts a
   where a.owner_user_id = v_user and a.account_type = 'PERSONAL'
   order by a.created_at, a.id limit 1 for update;

  if v_inv.used_at is not null then
    if found and v_inv.used_by_account_id = v_account.id then
      select c.code into v_code from public.hub_affiliate_codes c where c.account_id = v_account.id;
      return jsonb_build_object('ok', true, 'account_id', v_account.id, 'code', v_code, 'already', true);
    end if;
    return jsonb_build_object('ok', false, 'code', 'INVITE_USED');
  end if;
  if v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'INVITE_EXPIRED');
  end if;

  select * into v_profile from public.profiles pr where pr.id = v_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_REQUIRED');
  end if;
  if lower(btrim(coalesce(v_profile.lifecycle_status, ''))) <> 'active' then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_INACTIVE');
  end if;
  if v_profile.tenant_id = 'wolfie-direct' then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_NOT_ALLOWED');
  end if;

  if v_account.id is null then
    insert into public.hub_accounts (account_type, audience, name, owner_user_id, status)
    values ('PERSONAL', 'EDUCATOR',
            left(coalesce(nullif(btrim(v_profile.full_name), ''), split_part(coalesce(v_profile.email, 'Parceiro Wise Wolf'), '@', 1)), 160),
            v_user, 'ACTIVE')
    returning * into v_account;
    insert into public.hub_memberships (account_id, user_id, membership_role, status)
    values (v_account.id, v_user, 'OWNER', 'ACTIVE');
    perform pg_catalog.set_config('app.enrollment_claim', '1', true);
    update public.profiles pr set role = 'NON_STUDENT'
     where pr.id = v_user and pr.role = 'STUDENT' and pr.tenant_id is null;
  elsif v_account.status <> 'ACTIVE' then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_INACTIVE');
  elsif v_account.audience = 'LEARNER' then
    return jsonb_build_object('ok', false, 'code', 'EDUCATOR_ACCOUNT_REQUIRED');
  end if;

  if exists (select 1 from public.hub_partners p where p.account_id = v_account.id) then
    select c.code into v_code from public.hub_affiliate_codes c where c.account_id = v_account.id;
    return jsonb_build_object('ok', false, 'code', 'ALREADY_PARTNER', 'account_id', v_account.id, 'affiliate_code', v_code);
  end if;

  select p.id into v_plan from public.hub_plans p where p.code = 'INSTITUTIONAL' and p.is_active;
  if v_plan is null then
    return jsonb_build_object('ok', false, 'code', 'PLAN_UNAVAILABLE');
  end if;

  update private.hub_partner_invites
     set used_at = now(), used_by_account_id = v_account.id
   where id = v_inv.id;
  insert into public.hub_partners (account_id, invite_id) values (v_account.id, v_inv.id);

  update public.hub_subscriptions
     set status = 'CANCELLED', cancelled_at = now(),
         metadata = metadata || jsonb_build_object('replaced_by', 'partner_courtesy_master', 'replaced_at', now())
   where account_id = v_account.id and product_family = 'HUB_CORE'
     and status in ('TRIALING', 'INCOMPLETE', 'ACTIVE', 'PAST_DUE');
  insert into public.hub_subscriptions (
    account_id, plan_id, status, billing_cycle, current_period_starts_at, current_period_ends_at,
    provider, product_family, metadata
  ) values (
    v_account.id, v_plan, 'ACTIVE', 'MONTHLY', now(), '2099-12-31 23:59:59+00', 'internal', 'HUB_CORE',
    jsonb_build_object('courtesy', true, 'partner', true, 'source', 'partner_invite',
      'invite_id', v_inv.id, 'exclude_from_metrics', true, 'granted_at', now())
  );
  update public.hub_accounts set metadata = metadata || '{"partner": true}'::jsonb, updated_at = now()
   where id = v_account.id;

  v_code := private.hub_new_affiliate_code();
  insert into public.hub_affiliate_codes (code, account_id) values (v_code, v_account.id);
  return jsonb_build_object('ok', true, 'account_id', v_account.id, 'code', v_code);
end;
$$;

-- 6) Gravar a indicação (primeiro toque). Nunca troca; nunca autoindicação.
--    Contrato: {ok:true} ou {ok:false, code:'SELF_REFERRAL'|'ALREADY_REFERRED'|
--    'CODE_INVALID'|'ACCOUNT_NOT_NEW'|'NOT_ELIGIBLE'|'NO_ACCOUNT'}.
create or replace function public.hub_record_referral(p_code text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_account uuid := private.hub_my_owned_account();
  v_code public.hub_affiliate_codes%rowtype;
  v_affiliate_owner uuid;
  v_created timestamptz;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  end if;
  if v_account is null then
    return jsonb_build_object('ok', false, 'code', 'NO_ACCOUNT');
  end if;
  if exists (select 1 from public.hub_referrals r where r.referred_account_id = v_account) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REFERRED');
  end if;
  select * into v_code from public.hub_affiliate_codes c where c.code = lower(btrim(coalesce(p_code, '')));
  if not found then
    return jsonb_build_object('ok', false, 'code', 'CODE_INVALID');
  end if;
  select a.owner_user_id into v_affiliate_owner from public.hub_accounts a where a.id = v_code.account_id;
  if v_code.account_id = v_account or v_affiliate_owner = auth.uid() then
    return jsonb_build_object('ok', false, 'code', 'SELF_REFERRAL');
  end if;
  if not exists (select 1 from public.hub_partners p where p.account_id = v_code.account_id and p.active) then
    return jsonb_build_object('ok', false, 'code', 'CODE_INVALID');
  end if;
  if exists (select 1 from public.hub_partners p where p.account_id = v_account) then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE');
  end if;
  select a.created_at into v_created from public.hub_accounts a where a.id = v_account;
  if v_created < now() - interval '30 days'
     or exists (select 1 from public.hub_subscription_payments sp
                 where sp.account_id = v_account and sp.status in ('APPLIED', 'REVERSED'))
  then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_NOT_NEW');
  end if;
  insert into public.hub_referrals (referred_account_id, affiliate_account_id, code)
  values (v_account, v_code.account_id, v_code.code)
  on conflict (referred_account_id) do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REFERRED');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 7) Comissão no pagamento confirmado / estornado.
create or replace function private.hub_affiliate_commission_on_payment()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_ref public.hub_referrals%rowtype;
  v_partner public.hub_partners%rowtype;
  v_base numeric;
  v_first timestamptz;
  v_when timestamptz := coalesce(new.period_starts_at, new.created_at);
  v_orig public.hub_affiliate_commissions%rowtype;
begin
  begin -- falha na comissão nunca bloqueia o pagamento
  if new.product_family <> 'HUB_CORE' then return new; end if;
  select * into v_ref from public.hub_referrals r where r.referred_account_id = new.account_id;
  if not found then return new; end if;
  select * into v_partner from public.hub_partners p where p.account_id = v_ref.affiliate_account_id;
  if not found then return new; end if;

  if new.status = 'APPLIED' and (tg_op = 'INSERT' or old.status is distinct from 'APPLIED') then
    if not v_partner.active then return new; end if;
    select min(coalesce(sp.period_starts_at, sp.created_at)) into v_first
      from public.hub_subscription_payments sp
     where sp.account_id = new.account_id and sp.status in ('APPLIED', 'REVERSED');
    v_first := least(coalesce(v_first, v_when), v_when);
    if v_when >= v_first + make_interval(months => v_partner.commission_months) then
      return new; -- passou dos 12 primeiros meses
    end if;
    select coalesce(case when (c.metadata ->> 'commission_base') ~ '^\d+(\.\d{1,2})?$'
                          then (c.metadata ->> 'commission_base')::numeric end, c.amount)
      into v_base
      from public.hub_checkout_sessions c where c.id = new.checkout_id;
    if coalesce(v_base, 0) <= 0 then return new; end if;
    insert into public.hub_affiliate_commissions (
      affiliate_account_id, referred_account_id, payment_id, kind, base_amount, pct, amount, competence
    ) values (
      v_ref.affiliate_account_id, new.account_id, new.id, 'COMMISSION', v_base, v_partner.commission_pct,
      round(v_base * v_partner.commission_pct / 100, 2),
      date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date
    ) on conflict (payment_id, kind) do nothing;
  elsif new.status = 'REVERSED' and tg_op = 'UPDATE' and old.status = 'APPLIED' then
    select * into v_orig from public.hub_affiliate_commissions c
     where c.payment_id = new.id and c.kind = 'COMMISSION';
    if found then
      insert into public.hub_affiliate_commissions (
        affiliate_account_id, referred_account_id, payment_id, kind, base_amount, pct, amount, competence
      ) values (
        v_orig.affiliate_account_id, v_orig.referred_account_id, new.id, 'REVERSAL', v_orig.base_amount,
        v_orig.pct, -v_orig.amount,
        date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date
      ) on conflict (payment_id, kind) do nothing;
    end if;
  end if;
  exception when others then
    raise warning 'hub_affiliate_commission_failed payment=% err=%', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists hub_affiliate_commission_after_payment on public.hub_subscription_payments;
create trigger hub_affiliate_commission_after_payment
  after insert or update of status on public.hub_subscription_payments
  for each row execute function private.hub_affiliate_commission_on_payment();

-- 8) Tela "Indicações" do parceiro: só os próprios dados.
--    Contrato: {is_partner, code, link, month:{competence, amount},
--    totals:{pending, paid}, referrals:[{label_masked, signed_up_at,
--    status:'TRIAL'|'PAYING'|'CANCELLED', months_paid, commission_total}]}.
create or replace function public.hub_my_referrals(p_month text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_account uuid := private.hub_my_owned_account();
  v_code text;
  v_month date;
begin
  if auth.uid() is null or v_account is null
     or not exists (select 1 from public.hub_partners p where p.account_id = v_account and p.active) then
    return jsonb_build_object('is_partner', false);
  end if;
  v_month := case when p_month ~ '^\d{4}-(0[1-9]|1[0-2])$' then (p_month || '-01')::date
                  else date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date end;
  select c.code into v_code from public.hub_affiliate_codes c where c.account_id = v_account;

  return jsonb_build_object(
    'is_partner', true,
    'code', v_code,
    'link', 'https://hub.wisewolflanguage.com.br/?ref=' || v_code,
    'month', jsonb_build_object(
      'competence', to_char(v_month, 'YYYY-MM'),
      'amount', coalesce((select sum(c.amount) from public.hub_affiliate_commissions c
                           where c.affiliate_account_id = v_account and c.competence = v_month), 0)),
    'totals', jsonb_build_object(
      'pending', coalesce((select sum(c.amount) from public.hub_affiliate_commissions c
                            where c.affiliate_account_id = v_account and c.settled_at is null), 0),
      'paid', coalesce((select sum(c.amount) from public.hub_affiliate_commissions c
                         where c.affiliate_account_id = v_account and c.settled_at is not null), 0)),
    'referrals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label_masked', private.hub_mask_name(a.name),
        'signed_up_at', r.created_at,
        'status', case
          when exists (select 1 from public.hub_subscriptions s
                        where s.account_id = r.referred_account_id and s.product_family = 'HUB_CORE'
                          and s.status in ('ACTIVE', 'PAST_DUE')
                          and exists (select 1 from public.hub_subscription_payments sp
                                       where sp.account_id = r.referred_account_id and sp.status = 'APPLIED'))
            then 'PAYING'
          when exists (select 1 from public.hub_subscriptions s
                        where s.account_id = r.referred_account_id and s.product_family = 'HUB_CORE'
                          and s.status in ('TRIALING', 'ACTIVE', 'INCOMPLETE'))
            then 'TRIAL'
          else 'CANCELLED' end,
        'months_paid', (select count(*) from public.hub_subscription_payments sp
                         where sp.account_id = r.referred_account_id and sp.status = 'APPLIED'),
        'commission_total', coalesce((select sum(c.amount) from public.hub_affiliate_commissions c
                                       where c.affiliate_account_id = v_account
                                         and c.referred_account_id = r.referred_account_id), 0)
      ) order by r.created_at desc)
      from public.hub_referrals r join public.hub_accounts a on a.id = r.referred_account_id
      where r.affiliate_account_id = v_account
    ), '[]'::jsonb)
  );
end;
$$;

-- "Maria Souza Lima" -> "Maria S."
create or replace function private.hub_mask_name(p_name text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when coalesce(btrim(p_name), '') = '' then 'Indicado'
    when position(' ' in btrim(p_name)) = 0 then btrim(p_name)
    else split_part(btrim(p_name), ' ', 1) || ' ' ||
         upper(left(split_part(btrim(p_name), ' ', array_length(regexp_split_to_array(btrim(p_name), '\s+'), 1)), 1)) || '.'
  end;
$$;

-- 9) Parceiros feitos à mão antes desta migration (o professor da reunião de
--    30/11, primeiro afiliado): hub_accounts.metadata.partner = true vira
--    parceiro com código de indicação.
insert into public.hub_partners (account_id)
select a.id from public.hub_accounts a
 where coalesce(a.metadata ->> 'partner', 'false') = 'true'
   and a.status = 'ACTIVE'
on conflict (account_id) do nothing;

insert into public.hub_affiliate_codes (code, account_id)
select private.hub_new_affiliate_code(), p.account_id
  from public.hub_partners p
 where not exists (select 1 from public.hub_affiliate_codes c where c.account_id = p.account_id);

-- Permissões
revoke all on function public.hub_create_partner_invite(text, integer) from public, anon, authenticated;
grant execute on function public.hub_create_partner_invite(text, integer) to service_role;
revoke all on function public.hub_partner_invite_preview(text) from public;
grant execute on function public.hub_partner_invite_preview(text) to anon, authenticated, service_role;
revoke all on function public.hub_accept_partner_invite(text) from public, anon;
grant execute on function public.hub_accept_partner_invite(text) to authenticated;
revoke all on function public.hub_record_referral(text) from public, anon;
grant execute on function public.hub_record_referral(text) to authenticated;
revoke all on function public.hub_my_referrals(text) from public, anon;
grant execute on function public.hub_my_referrals(text) to authenticated;
revoke all on function private.hub_my_owned_account() from public, anon, authenticated;
revoke all on function private.hub_new_affiliate_code() from public, anon, authenticated;
revoke all on function private.hub_mask_name(text) from public, anon, authenticated;

commit;

-- Rollback (manual):
-- begin;
-- drop trigger if exists hub_affiliate_commission_after_payment on public.hub_subscription_payments;
-- drop function if exists private.hub_affiliate_commission_on_payment(), public.hub_my_referrals(text),
--   public.hub_record_referral(text), public.hub_accept_partner_invite(text), public.hub_partner_invite_preview(text),
--   public.hub_create_partner_invite(text, integer), private.hub_new_affiliate_code(), private.hub_my_owned_account(),
--   private.hub_mask_name(text);
-- (as contas que viraram parceiras: voltar o plano à mão antes de apagar as tabelas)
-- drop table if exists public.hub_affiliate_commissions, public.hub_referrals, public.hub_affiliate_codes,
--   public.hub_partners, private.hub_partner_invites;
-- commit;
