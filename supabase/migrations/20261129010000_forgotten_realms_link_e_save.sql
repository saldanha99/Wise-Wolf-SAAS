-- Wise Wolves — The Forgotten Realms: link pessoal do aluno e save do jogo.
-- Decisão da direção (28/11/2026): só aluno matriculado entra, sem senha (criança
-- tem dificuldade com login). A escola gera um link por aluno; o banco guarda só o
-- hash do token. O link abre o jogo e grava o save daquele aluno; nada mais.
-- Dados mínimos: o jogo recebe só o primeiro nome (para sugerir o apelido).

create table if not exists private.realm_access_links(
 token_hash text primary key,
 tenant_id text not null,
 student_id uuid not null references public.profiles(id) on delete cascade,
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default clock_timestamp(),
 last_used_at timestamptz,
 revoked_at timestamptz);
create unique index if not exists realm_access_links_one_live on private.realm_access_links(student_id) where revoked_at is null;
alter table private.realm_access_links owner to postgres;
alter table private.realm_access_links enable row level security;
revoke all on private.realm_access_links from public, anon, authenticated, service_role;

create table if not exists private.realm_saves(
 student_id uuid primary key references public.profiles(id) on delete cascade,
 tenant_id text not null,
 data jsonb not null,
 version integer not null default 1,
 updated_at timestamptz not null default clock_timestamp(),
 constraint realm_saves_size check (pg_column_size(data) <= 32000));
alter table private.realm_saves owner to postgres;
alter table private.realm_saves enable row level security;
revoke all on private.realm_saves from public, anon, authenticated, service_role;

-- Aluno do link pode jogar? Aluno ativo da própria escola (mesma régua dos avisos).
create or replace function private.realm_link_student(p_token text)
returns table(student_id uuid, tenant_id text, first_name text)
language sql stable security definer set search_path = '' as $$
  select l.student_id, l.tenant_id, split_part(btrim(coalesce(p.full_name, '')), ' ', 1)
  from private.realm_access_links l
  join public.profiles p on p.id = l.student_id
  where l.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and l.revoked_at is null
    and length(coalesce(p_token, '')) = 64
    and p.role = 'STUDENT'
    and p.tenant_id = l.tenant_id
    and public.is_student_notifiable(p.id);
$$;
alter function private.realm_link_student(text) owner to postgres;
revoke all on function private.realm_link_student(text) from public, anon, authenticated, service_role;

-- Escola/professor gera (ou troca) o link de um aluno. Devolve o token uma vez só.
create or replace function public.realm_issue_link(p_student uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); role text; tenant text; st record; tok text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'reason', 'sem_sessao'); end if;
  select p.role, p.tenant_id into role, tenant from public.profiles p where p.id = uid;
  select p.id, p.tenant_id, p.role into st from public.profiles p where p.id = p_student;
  if st.id is null or st.role <> 'STUDENT' then return jsonb_build_object('ok', false, 'reason', 'aluno_invalido'); end if;
  if not (
    (role in ('SCHOOL_ADMIN', 'COORDINATOR') and tenant = st.tenant_id)
    or (role = 'TEACHER' and public._teacher_can_access_student(p_student, tenant))
  ) then return jsonb_build_object('ok', false, 'reason', 'sem_permissao'); end if;
  if not public.is_student_notifiable(p_student) then return jsonb_build_object('ok', false, 'reason', 'aluno_inativo'); end if;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  update private.realm_access_links set revoked_at = clock_timestamp() where student_id = p_student and revoked_at is null;
  insert into private.realm_access_links(token_hash, tenant_id, student_id, created_by)
  values (encode(extensions.digest(tok, 'sha256'), 'hex'), st.tenant_id, p_student, uid);
  return jsonb_build_object('ok', true, 'token', tok);
end $$;
alter function public.realm_issue_link(uuid) owner to postgres;
revoke all on function public.realm_issue_link(uuid) from public, anon, service_role;
grant execute on function public.realm_issue_link(uuid) to authenticated;

-- Abrir o jogo pelo link (sem login): primeiro nome + save.
create or replace function public.realm_session(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s record; sv record;
begin
  select * into s from private.realm_link_student(p_token);
  if s.student_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  update private.realm_access_links set last_used_at = clock_timestamp() where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  select data, version into sv from private.realm_saves where student_id = s.student_id;
  return jsonb_build_object('ok', true, 'first_name', s.first_name, 'save', sv.data, 'version', coalesce(sv.version, 0));
end $$;
alter function public.realm_session(text) owner to postgres;
revoke all on function public.realm_session(text) from public, authenticated, service_role;
grant execute on function public.realm_session(text) to anon, authenticated;

-- Gravar o save. Versão esperada evita duas abas apagando o progresso uma da outra.
create or replace function public.realm_save(p_token text, p_data jsonb, p_expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s record; cur integer; nv integer;
begin
  select * into s from private.realm_link_student(p_token);
  if s.student_id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or (p_data->>'v') is distinct from '1' then return jsonb_build_object('ok', false, 'reason', 'formato'); end if;
  if pg_column_size(p_data) > 32000 then return jsonb_build_object('ok', false, 'reason', 'grande_demais'); end if;
  select version into cur from private.realm_saves where student_id = s.student_id for update;
  if cur is null then
    if coalesce(p_expected_version, 0) <> 0 then return jsonb_build_object('ok', false, 'reason', 'version_conflict'); end if;
    insert into private.realm_saves(student_id, tenant_id, data) values (s.student_id, s.tenant_id, p_data);
    nv := 1;
  else
    if p_expected_version is distinct from cur then return jsonb_build_object('ok', false, 'reason', 'version_conflict'); end if;
    nv := cur + 1;
    update private.realm_saves set data = p_data, version = nv, updated_at = clock_timestamp() where student_id = s.student_id;
  end if;
  return jsonb_build_object('ok', true, 'version', nv);
end $$;
alter function public.realm_save(text, jsonb, integer) owner to postgres;
revoke all on function public.realm_save(text, jsonb, integer) from public, authenticated, service_role;
grant execute on function public.realm_save(text, jsonb, integer) to anon, authenticated;
