-- CPF único por papel, não por pessoa (30/11/2026).
-- A mesma pessoa pode ser aluna, vendedora e professora na mesma escola, cada
-- papel com o próprio perfil. A regra antiga UNIQUE (cpf, tenant_id) impedia a
-- professora de salvar no contrato o CPF que já estava na conta de aluna dela,
-- e a tela só mostrava "Não foi possível salvar".
-- Regra nova: UNIQUE (cpf, tenant_id, role). Dois alunos (ou dois professores)
-- continuam sem poder dividir CPF na mesma escola.

-- 1) Regra nova primeiro; a antiga só sai depois que a nova existe.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.profiles'::regclass and conname = 'profiles_cpf_tenant_role_key') then
    alter table public.profiles
      add constraint profiles_cpf_tenant_role_key unique (cpf, tenant_id, role);
  end if;
  if exists (select 1 from pg_constraint
              where conrelid = 'public.profiles'::regclass and conname = 'profiles_cpf_tenant_key') then
    alter table public.profiles drop constraint profiles_cpf_tenant_key;
  end if;
end $$;

-- 2) A busca por CPF da direção (matrícula manual de aluno e responsável)
-- prefere o perfil de aluno/responsável, para não devolver o perfil de
-- professora ou vendedora da mesma pessoa.
create or replace function public.find_authorized_profile_by_cpf(p_tenant_id text, p_cpf text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text := public._my_role();
  v_tenant text := public._my_tenant_id();
  v_normalized_cpf text := pg_catalog.regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g');
  v_profile_id uuid;
begin
  if auth.uid() is null
     or p_tenant_id is null
     or not (
       v_role = 'SUPER_ADMIN'
       or (v_role = 'SCHOOL_ADMIN' and v_tenant = p_tenant_id)
     ) then
    raise exception 'CPF lookup is not authorized' using errcode = '42501';
  end if;

  if v_normalized_cpf = '' then
    return null;
  end if;

  select profile.id
    into v_profile_id
    from public.profiles as profile
   where profile.tenant_id = p_tenant_id
     and pg_catalog.regexp_replace(coalesce(profile.cpf, ''), '[^0-9]', '', 'g') = v_normalized_cpf
   order by case profile.role when 'STUDENT' then 0 when 'NON_STUDENT' then 1 else 2 end, profile.id
   limit 1;

  return v_profile_id;
end;
$$;

-- 3) Dados do contrato do professor: CPF repetido vira mensagem clara, nunca
-- erro genérico.
create or replace function public.save_my_teacher_contract_identity(
  p_cpf text, p_rg text, p_birth_date date, p_address text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); p public.profiles;
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_rg text := btrim(coalesce(p_rg, '')); v_address text := btrim(coalesce(p_address, ''));
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'nao_autenticado'); end if;
  select * into p from public.profiles where id = v_uid;
  if p.id is null or p.role is distinct from 'TEACHER' then
    return jsonb_build_object('ok', false, 'error', 'apenas_professor');
  end if;
  -- Dado pessoal do contrato já assinado não muda por aqui.
  if coalesce(p.contract_accepted, false) then
    return jsonb_build_object('ok', false, 'error', 'contrato_ja_assinado');
  end if;
  if not public.is_valid_cpf(v_cpf) then return jsonb_build_object('ok', false, 'error', 'cpf_invalido'); end if;
  if length(v_rg) not between 3 and 30 then return jsonb_build_object('ok', false, 'error', 'rg_invalido'); end if;
  if p_birth_date is null or p_birth_date > (now() at time zone 'America/Sao_Paulo')::date - interval '16 years'
     or p_birth_date < date '1900-01-01' then
    return jsonb_build_object('ok', false, 'error', 'nascimento_invalido');
  end if;
  if length(v_address) not between 5 and 300 then return jsonb_build_object('ok', false, 'error', 'endereco_invalido'); end if;
  if exists (select 1 from public.profiles other where other.id <> v_uid and other.tenant_id = p.tenant_id
               and other.role = 'TEACHER' and regexp_replace(coalesce(other.cpf, ''), '\D', '', 'g') = v_cpf) then
    return jsonb_build_object('ok', false, 'error', 'cpf_em_uso');
  end if;
  begin
    update public.profiles set cpf = v_cpf, rg = v_rg, birth_date = p_birth_date, address = v_address
     where id = v_uid;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'cpf_em_uso');
  end;
  return jsonb_build_object('ok', true);
end;
$$;
alter function public.save_my_teacher_contract_identity(text, text, date, text) owner to postgres;
revoke all on function public.save_my_teacher_contract_identity(text, text, date, text) from public, anon, service_role;
grant execute on function public.save_my_teacher_contract_identity(text, text, date, text) to authenticated;
