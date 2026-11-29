-- Forgotten Realms — multiplayer (salas privadas). O servidor de jogo da VPS
-- confere o link pessoal do aluno por aqui (só service_role) e grava denúncias.
-- Nada disso fica exposto à API pública.

-- Quem é o jogador do link: id interno, escola e o que aparece para o colega
-- (apelido de aventura, aparência e Wispling). Nunca nome completo.
create or replace function public.realm_mp_identity(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s record; sv jsonb;
begin
  select * into s from private.realm_link_student(p_token);
  if s.student_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select data into sv from private.realm_saves where student_id = s.student_id;
  if sv is null then return jsonb_build_object('ok', false, 'reason', 'no_character'); end if;
  return jsonb_build_object('ok', true,
    'player', s.student_id,
    'tenant', s.tenant_id,
    'nickname', left(coalesce(nullif(btrim(sv->>'nickname'), ''), s.first_name, 'Explorer'), 16),
    'avatar', sv->'avatar',
    'companion', sv->>'companion');
end $$;
alter function public.realm_mp_identity(text) owner to postgres;
revoke all on function public.realm_mp_identity(text) from public, anon, authenticated;
grant execute on function public.realm_mp_identity(text) to service_role;

-- Denúncias feitas dentro do jogo. A escola revisa; o motivo é de uma lista fechada.
create table if not exists private.realm_reports(
 id uuid primary key default gen_random_uuid(),
 tenant_id text not null,
 reporter uuid not null references public.profiles(id) on delete cascade,
 reported uuid not null references public.profiles(id) on delete cascade,
 room_code text not null,
 reason text not null check (reason in ('unkind', 'spam', 'other')),
 created_at timestamptz not null default clock_timestamp(),
 reviewed_at timestamptz,
 reviewed_by uuid references public.profiles(id));
create index if not exists realm_reports_open on private.realm_reports(tenant_id) where reviewed_at is null;
alter table private.realm_reports owner to postgres;
alter table private.realm_reports enable row level security;
revoke all on private.realm_reports from public, anon, authenticated, service_role;

create or replace function public.realm_mp_report(p_reporter uuid, p_reported uuid, p_room text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t1 text; t2 text;
begin
  select tenant_id into t1 from public.profiles where id = p_reporter and role = 'STUDENT';
  select tenant_id into t2 from public.profiles where id = p_reported and role = 'STUDENT';
  if t1 is null or t2 is null or t1 <> t2 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if p_reason not in ('unkind', 'spam', 'other') then return jsonb_build_object('ok', false, 'reason', 'reason'); end if;
  insert into private.realm_reports(tenant_id, reporter, reported, room_code, reason) values (t1, p_reporter, p_reported, left(coalesce(p_room, ''), 8), p_reason);
  return jsonb_build_object('ok', true);
end $$;
alter function public.realm_mp_report(uuid, uuid, text, text) owner to postgres;
revoke all on function public.realm_mp_report(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.realm_mp_report(uuid, uuid, text, text) to service_role;

-- A escola vê as denúncias abertas dos próprios alunos (direção e coordenação).
create or replace function public.realm_open_reports()
returns table(id uuid, created_at timestamptz, reporter_name text, reported_name text, room_code text, reason text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.created_at, a.full_name, b.full_name, r.room_code, r.reason
  from private.realm_reports r
  join public.profiles me on me.id = (select auth.uid()) and me.role in ('SCHOOL_ADMIN', 'COORDINATOR') and me.tenant_id = r.tenant_id
  join public.profiles a on a.id = r.reporter
  join public.profiles b on b.id = r.reported
  where r.reviewed_at is null
  order by r.created_at desc;
$$;
alter function public.realm_open_reports() owner to postgres;
revoke all on function public.realm_open_reports() from public, anon, service_role;
grant execute on function public.realm_open_reports() to authenticated;
