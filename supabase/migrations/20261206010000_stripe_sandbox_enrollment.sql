-- Sandbox projection. The existing Asaas enrollment and finance writers are untouched.
create table if not exists private.stripe_sandbox_enrollment (
  subscription_id text primary key check (subscription_id ~ '^sub_[A-Za-z0-9_]+$'),
  offer_id uuid not null unique references public.offers(id),
  market text not null check (market in ('PT', 'US')),
  currency text not null check (currency in ('eur', 'usd')),
  amount_minor integer not null check (amount_minor > 0),
  first_invoice_id text unique,
  state text not null default 'awaiting_payment'
    check (state in ('awaiting_payment', 'booked', 'schedule_review', 'payment_review')),
  purchase_event_id text unique
);

create table if not exists private.stripe_sandbox_invoice (
  invoice_id text primary key,
  subscription_id text not null references private.stripe_sandbox_enrollment(subscription_id),
  state text not null check (state in ('paid', 'payment_failed')),
  amount_minor integer not null,
  currency text not null
);

create table if not exists private.stripe_sandbox_event (
  event_id text primary key,
  received_at timestamptz not null default now()
);

alter table private.stripe_sandbox_enrollment enable row level security;
alter table private.stripe_sandbox_invoice enable row level security;
alter table private.stripe_sandbox_event enable row level security;
revoke all on private.stripe_sandbox_enrollment, private.stripe_sandbox_invoice, private.stripe_sandbox_event
  from public, anon, authenticated;

create or replace function public.apply_stripe_sandbox_invoice(
  p_event_id text, p_invoice_id text, p_subscription_id text,
  p_state text, p_amount_minor integer, p_currency text,
  p_initial_invoice boolean
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_binding private.stripe_sandbox_enrollment%rowtype;
  v_offer_owner uuid;
  v_schedule jsonb;
  v_outcome text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise insufficient_privilege;
  end if;

  -- Calls for the same subscription serialize through this row, including
  -- different event IDs for the same invoice.
  select * into v_binding from private.stripe_sandbox_enrollment
    where subscription_id = p_subscription_id for update;
  if not found then
    raise exception 'stripe_sandbox_subscription_not_bound' using errcode = 'P0002';
  end if;

  select o.processing_by into v_offer_owner
  from public.offers o
  join public.opportunities op on op.id = o.opportunity_id and op.tenant_id = o.tenant_id
  join public.profiles p on p.id = o.processing_by and p.tenant_id = o.tenant_id
  where o.id = v_binding.offer_id and o.kind = 'ENROLLMENT'
    and op.is_test_fixture is true and p.is_test_account is true
  for update of o;
  if not found then
    raise exception 'stripe_sandbox_fixture_required' using errcode = '42501';
  end if;

  insert into private.stripe_sandbox_event(event_id) values (p_event_id)
    on conflict do nothing;
  if not found then return 'duplicate'; end if;

  insert into private.stripe_sandbox_invoice(invoice_id, subscription_id, state, amount_minor, currency)
    values (p_invoice_id, p_subscription_id, p_state, p_amount_minor, p_currency)
    on conflict (invoice_id) do update set
      state = excluded.state, amount_minor = excluded.amount_minor, currency = excluded.currency
    where stripe_sandbox_invoice.subscription_id = excluded.subscription_id
      and stripe_sandbox_invoice.state <> 'paid';

  if not found then return 'duplicate_invoice'; end if;
  if p_state <> 'paid' or p_initial_invoice is not true then return p_state; end if;
  if v_binding.first_invoice_id is not null then return 'already_processed'; end if;

  if v_binding.state = 'payment_review' or p_currency is distinct from v_binding.currency
    or p_amount_minor is distinct from v_binding.amount_minor then
    v_outcome := 'payment_review';
  else
    begin
      v_schedule := public.materialize_enrollment_offer_schedule(v_binding.offer_id, v_offer_owner);
      if v_schedule -> 'success' is distinct from 'true'::jsonb then
        -- Undo any partial booking changes while retaining the paid invoice.
        raise exception 'stripe_sandbox_schedule_review' using errcode = 'WW001';
      end if;
      v_outcome := 'booked';
    exception when sqlstate 'WW001' then
      v_outcome := 'schedule_review';
    end;
  end if;

  update private.stripe_sandbox_enrollment
    set first_invoice_id = p_invoice_id, state = v_outcome,
      purchase_event_id = case when v_outcome = 'booked' then 'stripe_sandbox:' || v_binding.offer_id end
    where subscription_id = p_subscription_id;
  return v_outcome;
end;
$$;

revoke all on function public.apply_stripe_sandbox_invoice(text,text,text,text,integer,text,boolean)
  from public, anon, authenticated;
grant execute on function public.apply_stripe_sandbox_invoice(text,text,text,text,integer,text,boolean)
  to service_role;

create table if not exists private.stripe_sandbox_lead_market (
  lead_id uuid primary key references public.crm_leads(id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'),
  confirmed_at timestamptz not null default now()
);
alter table private.stripe_sandbox_lead_market enable row level security;
revoke all on private.stripe_sandbox_lead_market from public, anon, authenticated;

create or replace function public.stripe_sandbox_desk_market(
  p_actor_id uuid, p_tenant_id text, p_conversation_id uuid, p_declared_country text default null
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead_id uuid;
  v_country text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role'
    or public.desk_actor_can_work(p_actor_id, p_tenant_id, p_conversation_id) is not true then
    raise insufficient_privilege;
  end if;

  select lead.id into v_lead_id
  from public.whatsapp_conversations c
  cross join lateral private.desk_lead_for_phone(c.tenant_id, c.phone) lead
  where c.id = p_conversation_id and c.tenant_id = p_tenant_id;

  if v_lead_id is null then
    if p_declared_country is not null then raise no_data_found; end if;
    return null;
  end if;

  if p_declared_country is not null then
    insert into private.stripe_sandbox_lead_market (lead_id, country)
    values (v_lead_id, p_declared_country)
    on conflict (lead_id) do update set country = excluded.country, confirmed_at = now();
    return p_declared_country;
  end if;

  select market.country into v_country from private.stripe_sandbox_lead_market market
  where market.lead_id = v_lead_id;
  return v_country;
end;
$$;
revoke all on function public.stripe_sandbox_desk_market(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function public.stripe_sandbox_desk_market(uuid,text,uuid,text) to service_role;

create table if not exists private.stripe_sandbox_checkout (
  session_id text primary key check (session_id ~ '^cs_test_[A-Za-z0-9_]+$'),
  offer_id uuid not null unique references public.offers(id),
  market text not null check (market in ('PT','US')),
  currency text not null check (currency in ('eur','usd')),
  amount_minor integer not null check (amount_minor > 0)
);
alter table private.stripe_sandbox_checkout enable row level security;
revoke all on private.stripe_sandbox_checkout from public, anon, authenticated;

create or replace function public.prepare_stripe_sandbox_checkout(
  p_offer_id uuid, p_user_id uuid, p_market text, p_currency text, p_amount_minor integer,
  p_session_id text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' or not exists (
    select 1 from public.offers o
    join public.opportunities op on op.id = o.opportunity_id and op.tenant_id = o.tenant_id
    join public.profiles p on p.id = o.processing_by and p.tenant_id = o.tenant_id
    where o.id = p_offer_id and o.processing_by = p_user_id and o.kind = 'ENROLLMENT'
      and op.is_test_fixture and p.is_test_account
      and o.revoked_at is null and o.consumed_at is null and o.expires_at > now()
      and (o.payload ->> 'classesPerWeek') = '2'
  ) then raise insufficient_privilege; end if;

  if 2 <> (select count(*) from private.enrollment_offer_schedule_slots s
      where s.offer_id = p_offer_id and s.reserved_by = p_user_id
        and s.status = 'RESERVED' and s.reservation_expires_at > now())
  then raise exception 'stripe_sandbox_reservation_required' using errcode = '23P01'; end if;

  if p_session_id is not null then
    insert into private.stripe_sandbox_checkout(session_id,offer_id,market,currency,amount_minor)
    values (p_session_id,p_offer_id,p_market,p_currency,p_amount_minor)
    on conflict (session_id) do nothing;
    if not exists (
      select 1 from private.stripe_sandbox_checkout c
      where c.session_id = p_session_id and c.offer_id = p_offer_id and c.market = p_market
        and c.currency = p_currency and c.amount_minor = p_amount_minor
    ) then raise insufficient_privilege; end if;
  end if;
end;
$$;

create or replace function public.bind_stripe_sandbox_checkout(
  p_session_id text, p_subscription_id text, p_country text, p_currency text, p_amount_minor integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_checkout private.stripe_sandbox_checkout%rowtype;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise insufficient_privilege; end if;
  select * into v_checkout from private.stripe_sandbox_checkout where session_id = p_session_id for update;
  -- Ignore other applications' Checkout Sessions delivered by the same Stripe sandbox.
  if not found then return; end if;
  insert into private.stripe_sandbox_enrollment(subscription_id,offer_id,market,currency,amount_minor,state)
  values (p_subscription_id,v_checkout.offer_id,v_checkout.market,v_checkout.currency,v_checkout.amount_minor,
    case when p_country is distinct from v_checkout.market
        or p_currency is distinct from v_checkout.currency
        or p_amount_minor is distinct from v_checkout.amount_minor
      then 'payment_review' else 'awaiting_payment' end)
  on conflict (subscription_id) do nothing;
  if not exists (
    select 1 from private.stripe_sandbox_enrollment e
    where e.subscription_id = p_subscription_id and e.offer_id = v_checkout.offer_id
  ) then raise insufficient_privilege; end if;
end;
$$;

revoke all on function public.prepare_stripe_sandbox_checkout(uuid,uuid,text,text,integer,text),
  public.bind_stripe_sandbox_checkout(text,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.prepare_stripe_sandbox_checkout(uuid,uuid,text,text,integer,text),
  public.bind_stripe_sandbox_checkout(text,text,text,text,integer) to service_role;
