-- Protocolo interno da Wise Wolf. Cada versão começa em rascunho.
-- A criação, aprovação e atribuição são atos distintos da gestão.
create table if not exists private.teacher_onboarding_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) check (tenant_id = 'school-wise-wolf'),
  version integer not null check (version > 0),
  eligible_since timestamptz not null,
  created_by uuid not null references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  unique (tenant_id, version),
  unique (tenant_id, id),
  check ((approved_at is null) = (approved_by is null))
);

create table if not exists private.teacher_onboarding_assignments (
  tenant_id text not null,
  teacher_id uuid not null references public.profiles(id),
  version_id uuid not null,
  assigned_by uuid not null references public.profiles(id),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (tenant_id, teacher_id, version_id),
  foreign key (tenant_id, version_id) references private.teacher_onboarding_versions(tenant_id, id)
);

revoke all on private.teacher_onboarding_versions, private.teacher_onboarding_assignments
  from public, anon, authenticated;

insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('teacher-onboarding-private', 'teacher-onboarding-private', false, array['application/pdf'], 10485760)
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'teacher-onboarding-private' and public is false
      and allowed_mime_types = array['application/pdf'] and file_size_limit = 10485760
  ) then
    raise exception 'O bucket do protocolo deve ser privado e aceitar somente PDF de até 10 MiB.';
  end if;
end;
$$;

create or replace function private.teacher_onboarding_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tenant_memberships m
    join public.profiles p on p.id = m.user_id
    where m.tenant_id = 'school-wise-wolf' and m.user_id = (select auth.uid())
      and m.status = 'ACTIVE' and m.role in ('SCHOOL_ADMIN', 'COORDINATOR')
      and lower(coalesce(p.lifecycle_status, 'active')) = 'active'
  );
$$;

create or replace function private.teacher_onboarding_active_teacher(p_teacher uuid, p_since timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join public.tenant_memberships m on m.user_id = p.id and m.tenant_id = p.tenant_id
    where p.id = p_teacher and p.tenant_id = 'school-wise-wolf'
      and p.role = 'TEACHER' and lower(coalesce(p.lifecycle_status, 'active')) = 'active'
      and m.role = 'TEACHER' and m.status = 'ACTIVE'
      and m.created_at >= p_since
  );
$$;

create or replace function public.create_teacher_onboarding_version(p_version integer, p_eligible_since timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  version_row private.teacher_onboarding_versions%rowtype;
begin
  if not private.teacher_onboarding_manager() then
    raise exception using errcode = '42501', message = 'Acesso restrito à gestão da escola.';
  end if;

  insert into private.teacher_onboarding_versions (tenant_id, version, eligible_since, created_by)
  values ('school-wise-wolf', p_version, p_eligible_since, auth.uid())
  on conflict (tenant_id, version) do nothing;

  select * into strict version_row from private.teacher_onboarding_versions v
  where v.tenant_id = 'school-wise-wolf' and v.version = p_version;
  if version_row.eligible_since is distinct from p_eligible_since then
    raise exception using errcode = '22023', message = 'Esta versão já tem outra data de início.';
  end if;

  return version_row.id;
end;
$$;

-- Somente a gestão pode carregar o PDF do rascunho. Não há política de substituição.
create or replace function public.can_upload_teacher_onboarding_media(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.teacher_onboarding_manager()
    and exists (
      select 1 from private.teacher_onboarding_versions v
      where v.tenant_id = 'school-wise-wolf' and v.approved_at is null
        and p_path = v.id::text || '/guia.pdf'
    );
$$;

create or replace function public.can_read_teacher_onboarding_media(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.teacher_onboarding_versions v
    where v.tenant_id = 'school-wise-wolf'
      and p_path = v.id::text || '/guia.pdf'
      and (
        private.teacher_onboarding_manager()
        or (
          v.approved_at is not null
          and private.teacher_onboarding_active_teacher(auth.uid(), v.eligible_since)
          and exists (
            select 1 from private.teacher_onboarding_assignments a
            where a.tenant_id = v.tenant_id and a.version_id = v.id
              and a.teacher_id = auth.uid()
          )
        )
      )
  );
$$;

drop policy if exists teacher_onboarding_media_read on storage.objects;
create policy teacher_onboarding_media_read on storage.objects for select to authenticated
using (bucket_id = 'teacher-onboarding-private' and public.can_read_teacher_onboarding_media(name));

drop policy if exists teacher_onboarding_media_insert on storage.objects;
create policy teacher_onboarding_media_insert on storage.objects for insert to authenticated
with check (bucket_id = 'teacher-onboarding-private' and public.can_upload_teacher_onboarding_media(name));

-- Políticas restritivas impedem que permissões antigas e mais amplas de Storage
-- abram este bucket. Os demais buckets continuam usando suas políticas próprias.
drop policy if exists teacher_onboarding_media_read_guard on storage.objects;
create policy teacher_onboarding_media_read_guard on storage.objects as restrictive for select to anon, authenticated
using (bucket_id <> 'teacher-onboarding-private' or (
  (select auth.uid()) is not null and public.can_read_teacher_onboarding_media(name)
));

drop policy if exists teacher_onboarding_media_insert_guard on storage.objects;
create policy teacher_onboarding_media_insert_guard on storage.objects as restrictive for insert to anon, authenticated
with check (bucket_id <> 'teacher-onboarding-private' or (
  (select auth.uid()) is not null and public.can_upload_teacher_onboarding_media(name)
));

drop policy if exists teacher_onboarding_media_update_guard on storage.objects;
create policy teacher_onboarding_media_update_guard on storage.objects as restrictive for update to anon, authenticated
using (bucket_id <> 'teacher-onboarding-private')
with check (bucket_id <> 'teacher-onboarding-private');

drop policy if exists teacher_onboarding_media_delete_guard on storage.objects;
create policy teacher_onboarding_media_delete_guard on storage.objects as restrictive for delete to anon, authenticated
using (bucket_id <> 'teacher-onboarding-private');

create or replace function public.approve_teacher_onboarding_version(p_version_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.teacher_onboarding_manager() then
    raise exception using errcode = '42501', message = 'Acesso restrito à gestão da escola.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'teacher-onboarding-private' and o.name = p_version_id::text || '/guia.pdf'
  ) then
    raise exception using errcode = '22023', message = 'Envie o PDF privado antes de aprovar a versão.';
  end if;

  update private.teacher_onboarding_versions v
  set approved_by = auth.uid(), approved_at = now()
  where v.tenant_id = 'school-wise-wolf' and v.id = p_version_id and v.approved_at is null;

  if not exists (
    select 1 from private.teacher_onboarding_versions v
    where v.tenant_id = 'school-wise-wolf' and v.id = p_version_id and v.approved_at is not null
  ) then
    raise exception using errcode = '22023', message = 'Versão do protocolo inválida.';
  end if;
end;
$$;

create or replace function public.assign_teacher_onboarding(p_version_id uuid, p_teacher_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.teacher_onboarding_manager() then
    raise exception using errcode = '42501', message = 'Acesso restrito à gestão da escola.';
  end if;

  insert into private.teacher_onboarding_assignments (tenant_id, teacher_id, version_id, assigned_by)
  select v.tenant_id, p_teacher_id, v.id, auth.uid()
  from private.teacher_onboarding_versions v
  where v.id = p_version_id and v.tenant_id = 'school-wise-wolf' and v.approved_at is not null
    and private.teacher_onboarding_active_teacher(p_teacher_id, v.eligible_since)
  on conflict (tenant_id, teacher_id, version_id) do nothing;
  return found;
end;
$$;

create or replace function public.teacher_onboarding_admin_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.teacher_onboarding_manager() then
    raise exception using errcode = '42501', message = 'Acesso restrito à gestão da escola.';
  end if;
  return jsonb_build_object(
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'version', v.version, 'eligible_since', v.eligible_since,
        'approved', v.approved_at is not null,
        'has_media', exists (select 1 from storage.objects o
          where o.bucket_id = 'teacher-onboarding-private' and o.name = v.id::text || '/guia.pdf')
      ) order by v.version desc)
      from private.teacher_onboarding_versions v where v.tenant_id = 'school-wise-wolf'
    ), '[]'::jsonb),
    'teachers', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'joined_at', m.created_at)
        order by p.full_name, p.id)
      from public.profiles p
      join public.tenant_memberships m on m.tenant_id = p.tenant_id and m.user_id = p.id
      where p.tenant_id = 'school-wise-wolf'
        and private.teacher_onboarding_active_teacher(p.id, '-infinity'::timestamptz)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.my_teacher_onboarding()
returns table (version_id uuid, version integer, media_path text, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select v.id, v.version, v.id::text || '/guia.pdf', a.completed_at
  from private.teacher_onboarding_assignments a
  join private.teacher_onboarding_versions v on v.tenant_id = a.tenant_id and v.id = a.version_id
  where a.teacher_id = auth.uid() and v.approved_at is not null
    and private.teacher_onboarding_active_teacher(auth.uid(), v.eligible_since)
  order by v.version desc;
$$;

create or replace function public.complete_teacher_onboarding(p_version_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  completion timestamptz;
begin
  update private.teacher_onboarding_assignments a
  set completed_at = coalesce(a.completed_at, now())
  from private.teacher_onboarding_versions v
  where a.teacher_id = auth.uid() and a.version_id = p_version_id
    and v.tenant_id = a.tenant_id and v.id = a.version_id and v.approved_at is not null
    and private.teacher_onboarding_active_teacher(auth.uid(), v.eligible_since)
  returning a.completed_at into completion;

  if completion is null then
    raise exception using errcode = '42501', message = 'Protocolo indisponível.';
  end if;
  return completion;
end;
$$;

revoke all on function private.teacher_onboarding_manager(), private.teacher_onboarding_active_teacher(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function public.create_teacher_onboarding_version(integer, timestamptz),
  public.approve_teacher_onboarding_version(uuid), public.assign_teacher_onboarding(uuid, uuid),
  public.teacher_onboarding_admin_data(), public.my_teacher_onboarding(), public.complete_teacher_onboarding(uuid)
  from public, anon, authenticated;
revoke all on function public.can_read_teacher_onboarding_media(text),
  public.can_upload_teacher_onboarding_media(text) from public, anon, authenticated;

grant execute on function public.create_teacher_onboarding_version(integer, timestamptz),
  public.approve_teacher_onboarding_version(uuid), public.assign_teacher_onboarding(uuid, uuid),
  public.teacher_onboarding_admin_data(), public.my_teacher_onboarding(), public.complete_teacher_onboarding(uuid) to authenticated;
-- A política restritiva também é avaliada para anon. Sem auth.uid(), ambas retornam false.
grant execute on function public.can_read_teacher_onboarding_media(text),
  public.can_upload_teacher_onboarding_media(text) to anon, authenticated;
