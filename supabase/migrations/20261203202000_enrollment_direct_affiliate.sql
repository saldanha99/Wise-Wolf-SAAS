begin;

-- Direct attribution shares offer eligibility and commission lifecycle with coupons.
-- It freezes the referral rate without changing any enrollment pricing.

create or replace function private.direct_enrollment_affiliate_commission_cents(
  p_tenant_id text,
  p_affiliate_id uuid
)
returns integer
language sql
immutable
set search_path = ''
as $function$
  -- The exception belongs to the verified Wise Wolf salesperson profile.
  select case
    when p_tenant_id = 'school-wise-wolf'
     and p_affiliate_id = '146bb14c-fe88-4011-9a20-79791874bfe3'::uuid then 10900
    else 4990
  end;
$function$;

alter function private.direct_enrollment_affiliate_commission_cents(text,uuid) owner to postgres;
revoke all on function private.direct_enrollment_affiliate_commission_cents(text,uuid)
  from public, anon, authenticated, service_role;

create or replace function private.grant_affiliate_benefit(
  p_offer_id uuid,
  p_vendor_id uuid,
  p_attribution text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_offer public.offers%rowtype;
  v_vendor public.profiles%rowtype;
  v_commission integer;
  v_direct boolean := p_attribution is not distinct from 'DIRECT_STAFF';
begin
  select offer.* into v_offer
    from public.offers as offer
   where offer.id = p_offer_id
     and offer.kind = 'ENROLLMENT'
   for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'OFFER_NOT_ELIGIBLE');
  end if;

  select profile.* into v_vendor
    from public.profiles as profile
   where profile.id = p_vendor_id
     and profile.tenant_id = v_offer.tenant_id
     and profile.role = 'SALESPERSON';
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'INVALID_COUPON');
  end if;

  if v_offer.metadata ->> 'affiliate_attribution' = 'DIRECT_STAFF' then
    if v_direct and v_offer.vendor_id = v_vendor.id then
      return pg_catalog.jsonb_build_object('ok', true, 'already_applied', true);
    end if;
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'AFFILIATE_ALREADY_ATTRIBUTED');
  end if;

  if v_direct and v_offer.metadata ? 'affiliate_coupon_code' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'AFFILIATE_ALREADY_ATTRIBUTED');
  end if;

  -- Reaplicar o mesmo afiliado é no-op (retentativa, ou o aluno digitando o
  -- cupom que a escola já pôs no link): a comissão congelada não muda.
  if not v_direct
     and v_offer.vendor_id = v_vendor.id
     and v_offer.metadata ? 'affiliate_commission_cents'
     and coalesce(v_offer.enrollment_fee, 0) = 0
  then
    return pg_catalog.jsonb_build_object(
      'ok', true,
      'already_applied', true,
      'coupon_code', coalesce(
        v_offer.metadata ->> 'affiliate_coupon_code',
        v_vendor.affiliate_code
      ),
      'enrollment_fee', 0,
      'commission_cents', (v_offer.metadata ->> 'affiliate_commission_cents')::integer
    );
  end if;

  if v_offer.vendor_id is not null and v_offer.vendor_id <> v_vendor.id then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'error', 'AFFILIATE_ALREADY_ATTRIBUTED'
    );
  end if;

  if v_offer.revoked_at is not null
     or v_offer.expires_at is null
     or v_offer.expires_at <= pg_catalog.now()
     or v_offer.consumed_at is not null
     or v_offer.processing_by is not null
     or coalesce(v_offer.processing_state, 'NOT_STARTED') <> 'NOT_STARTED'
     or coalesce(v_offer.requires_enrollment, false) is false
     or not private.tenant_is_operational(v_offer.tenant_id)
  then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'OFFER_NOT_ELIGIBLE');
  end if;

  if v_direct then
    v_commission := private.direct_enrollment_affiliate_commission_cents(v_offer.tenant_id, v_vendor.id);

    update public.offers as offer
       set vendor_id = v_vendor.id,
           payload = coalesce(offer.payload, '{}'::jsonb)
             || pg_catalog.jsonb_build_object('vendorId', v_vendor.id),
           metadata = coalesce(offer.metadata, '{}'::jsonb)
             || pg_catalog.jsonb_build_object(
                  'affiliate_attribution', p_attribution,
                  'affiliate_commission_cents', v_commission,
                  'affiliate_applied_at', pg_catalog.now()
                )
     where offer.id = p_offer_id;

    update public.enrollment_links as link
       set created_by_vendor_id = v_vendor.id
     where link.offer_id = p_offer_id;

    return pg_catalog.jsonb_build_object('ok', true, 'commission_cents', v_commission);
  end if;

  v_commission := greatest(coalesce(v_vendor.commission_rate, 4900), 1);
  update public.offers as offer
     set vendor_id = v_vendor.id,
         enrollment_fee = 0,
         payload = coalesce(offer.payload, '{}'::jsonb)
           || pg_catalog.jsonb_build_object(
                'enrollmentFee', 0,
                'affiliateCouponApplied', true,
                'affiliateCouponCode', v_vendor.affiliate_code,
                'vendorId', v_vendor.id
              ),
         metadata = coalesce(offer.metadata, '{}'::jsonb)
           || pg_catalog.jsonb_build_object(
                'affiliate_attribution', p_attribution,
                'affiliate_coupon_code', v_vendor.affiliate_code,
                'affiliate_commission_cents', v_commission,
                'affiliate_applied_at', pg_catalog.now()
              )
   where offer.id = p_offer_id;

  update public.enrollment_links as link
     set created_by_vendor_id = v_vendor.id,
         enrollment_fee = 0
   where link.offer_id = p_offer_id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'coupon_code', v_vendor.affiliate_code,
    'enrollment_fee', 0,
    'commission_cents', v_commission
  );
end;
$function$;

alter function private.grant_affiliate_benefit(uuid,uuid,text) owner to postgres;
revoke all on function private.grant_affiliate_benefit(uuid,uuid,text)
  from public, anon, authenticated, service_role;

-- Direct referrals use the same active school as enrollment creation.
create or replace function public.find_enrollment_direct_affiliates(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_tenant_id text := private.active_tenant_id(v_actor_id);
  v_role text := private.active_tenant_role(v_actor_id);
  v_query text := pg_catalog.btrim(coalesce(p_query, ''));
  v_pattern text;
begin
  if v_actor_id is null or v_tenant_id is null
     or coalesce(v_role, '') not in ('SCHOOL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR')
     or pg_catalog.length(v_query) < 2 then
    return '[]'::jsonb;
  end if;

  v_pattern := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
    public.fold_accents(v_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'vendor_id', candidate.id,
      'full_name', candidate.full_name,
      'affiliate_code', candidate.affiliate_code,
      'commission_cents', private.direct_enrollment_affiliate_commission_cents(v_tenant_id, candidate.id),
      'match', 'NAME'
    ) order by candidate.full_name, candidate.id)
    from (
      select profile.id, profile.full_name, profile.affiliate_code
      from public.profiles as profile
      where profile.tenant_id = v_tenant_id
        and public.fold_accents(profile.full_name) like v_pattern
        and private.active_affiliate_by_code(v_tenant_id, profile.affiliate_code) = profile.id
        and exists (
          select 1 from public.tenant_memberships as membership
          where membership.user_id = profile.id
            and membership.tenant_id = profile.tenant_id
            and membership.role = 'SALESPERSON'
            and membership.status = 'ACTIVE'
        )
      order by profile.full_name, profile.id
      limit 10
    ) as candidate
  ), '[]'::jsonb);
end;
$function$;

alter function public.find_enrollment_direct_affiliates(text) owner to postgres;
revoke all on function public.find_enrollment_direct_affiliates(text)
  from public, anon, authenticated, service_role;
grant execute on function public.find_enrollment_direct_affiliates(text) to authenticated;

create or replace function public.create_enrollment_offer_with_direct_affiliate(
  p_payload jsonb,
  p_affiliate_id uuid,
  p_hold_amount numeric default null,
  p_student_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_tenant_id text := private.active_tenant_id(v_actor_id);
  v_role text := private.active_tenant_role(v_actor_id);
  v_vendor_code text;
  v_offer_id uuid;
  v_result jsonb;
  v_hold jsonb;
begin
  if v_actor_id is null or v_tenant_id is null
     or coalesce(v_role, '') not in ('SCHOOL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR') then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select profile.affiliate_code into v_vendor_code
    from public.profiles as profile
    join public.tenant_memberships as membership
      on membership.user_id = profile.id
     and membership.tenant_id = profile.tenant_id
     and membership.role = 'SALESPERSON'
     and membership.status = 'ACTIVE'
   where profile.id = p_affiliate_id
     and profile.tenant_id = v_tenant_id
   for share of profile, membership;
  if v_vendor_code is null
     or private.active_affiliate_by_code(v_tenant_id, v_vendor_code) is distinct from p_affiliate_id then
    raise exception 'enrollment_affiliate_not_eligible' using errcode = '22023';
  end if;

  -- Bind the selected ID to the standard create command's retry fingerprint.
  v_offer_id := public.create_enrollment_offer(
    p_payload || pg_catalog.jsonb_build_object('directAffiliateId', p_affiliate_id)
  );
  if not exists (
    select 1 from public.offers as offer
     where offer.id = v_offer_id and offer.tenant_id = v_tenant_id
  ) then
    raise exception 'enrollment_affiliate_not_eligible' using errcode = '22023';
  end if;

  v_result := private.grant_affiliate_benefit(v_offer_id, p_affiliate_id, 'DIRECT_STAFF');
  if coalesce((v_result ->> 'ok')::boolean, false) is false then
    raise exception 'enrollment_affiliate_not_eligible: %', v_result ->> 'error'
      using errcode = '22023';
  end if;

  if p_hold_amount is not null then
    v_hold := private.hold_offer_slots_until_start_core(
      v_offer_id, p_hold_amount, p_student_label, null
    );
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'offer_id', v_offer_id, 'hold', v_hold);
end;
$function$;

alter function public.create_enrollment_offer_with_direct_affiliate(jsonb,uuid,numeric,text)
  owner to postgres;
revoke all on function public.create_enrollment_offer_with_direct_affiliate(jsonb,uuid,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_enrollment_offer_with_direct_affiliate(jsonb,uuid,numeric,text)
  to authenticated;

commit;
