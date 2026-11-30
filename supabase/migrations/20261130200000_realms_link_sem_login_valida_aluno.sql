-- Forgotten Realms: o link pessoal (?t=) volta a abrir sem login.
--
-- Caso real (30/11/2026): o aluno abria o link e via "This link does not work
-- anymore". private.realm_link_student validava o aluno com
-- public.is_student_notifiable, que só responde para o próprio aluno logado,
-- staff da escola ou supabase_admin/service_role. Quem abre o link está sem
-- sessão (anon via PostgREST, session_user = authenticator), então a checagem
-- dava sempre false e todo link pessoal era recusado. Os testes rodavam como
-- supabase_admin e não pegavam isso.
--
-- Agora a validação usa private.realm_student_is_active, com as mesmas regras de
-- aluno ativo de is_student_notifiable (papel STUDENT, lifecycle active, status e
-- status financeiro ativos, sem desligamento em andamento), sem a regra de quem
-- pergunta: quem prova o direito é o próprio token (só o sha256 fica no banco,
-- link revogável, um vivo por aluno). Nada mais muda; is_student_notifiable fica
-- como está.

create or replace function private.realm_student_is_active(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select profile.role = 'STUDENT'
      and pg_catalog.lower(pg_catalog.btrim(coalesce(profile.lifecycle_status, ''))) = 'active'
      and pg_catalog.lower(pg_catalog.btrim(coalesce(profile.status, 'Ativo'))) not in
          ('inativo', 'inactive', 'arquivado', 'cancelado', 'trancado', 'suspenso', 'suspended', 'pausado')
      and pg_catalog.upper(pg_catalog.btrim(coalesce(profile.status_financial, 'ACTIVE'))) not in ('ARCHIVED', 'SUSPENDED')
      and not exists (select 1 from public.student_offboarding_operations operation
        where operation.student_id = profile.id and operation.tenant_id = profile.tenant_id
          and operation.target_lifecycle_status in ('suspended', 'offboarded')
          and operation.status not in ('COMPLETED', 'ABORTED'))
    from public.profiles as profile
    where profile.id = p_id
  ), false);
$$;
alter function private.realm_student_is_active(uuid) owner to postgres;
revoke all on function private.realm_student_is_active(uuid) from public, anon, authenticated, service_role;

create or replace function private.realm_link_student(p_token text)
returns table(student_id uuid, tenant_id text, first_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.student_id, l.tenant_id, split_part(btrim(coalesce(p.full_name, '')), ' ', 1)
  from private.realm_access_links l
  join public.profiles p on p.id = l.student_id
  where l.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and l.revoked_at is null
    and length(coalesce(p_token, '')) = 64
    and p.role = 'STUDENT'
    and p.tenant_id = l.tenant_id
    and private.realm_student_is_active(p.id);
$$;
alter function private.realm_link_student(text) owner to postgres;
