\set ON_ERROR_STOP on
-- Forgotten Realms multiplayer (29/11/2026): o servidor de salas confere o link
-- por realm_mp_identity (só service_role, sem nome completo); denúncia só entre
-- alunos da mesma escola; a direção vê as denúncias da própria escola.
begin;
create or replace function pg_temp.mp_assert(v boolean, m text) returns void language plpgsql as $$begin if not coalesce(v, false) then raise exception 'realms multiplayer: %', m; end if; end$$;
do $test$
declare tenant text := 'realm-mp-' || gen_random_uuid(); other text := 'realm-mp-other-' || gen_random_uuid();
 director uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); tok text; r jsonb;
begin
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 insert into public.tenants(id, name, slug, saas_status) values (tenant, 'MP fixture', tenant, 'active'), (other, 'MP other', other, 'active');
 insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data) select id, id || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}' from unnest(array[director, a, b, c]) f(id);
 update public.profiles set tenant_id = case when id = c then other else tenant end, full_name = case id when a then 'Ana Sobrenome Fixture' when b then 'Beto Fixture' when c then 'Cris Fixture' else 'Diretora Fixture' end,
   role = case when id = director then 'SCHOOL_ADMIN' else 'STUDENT' end, status = 'Ativo', lifecycle_status = 'active', is_test_account = true
 where id = any(array[director, a, b, c]);
 insert into public.tenant_memberships(user_id, tenant_id, role, status, is_primary) select id, tenant_id, role, 'ACTIVE', true from public.profiles where id = any(array[director, a, b, c]) on conflict(user_id, tenant_id) do update set role = excluded.role, status = 'ACTIVE';
 insert into public.tenant_user_contexts(user_id, tenant_id) select id, tenant_id from public.profiles where id = any(array[director, a, b, c]) on conflict(user_id) do update set tenant_id = excluded.tenant_id;

 perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
 tok := public.realm_issue_link(a)->>'token';

 -- 1. Sem personagem criado, o servidor recusa; com save, devolve só o apelido.
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 perform pg_temp.mp_assert(public.realm_mp_identity(tok)->>'reason' = 'no_character', 'entrou sem personagem');
 perform set_config('request.jwt.claims', '{"role":"anon"}', true);
 perform public.realm_save(tok, '{"v":1,"nickname":"Aninha","avatar":{"hair":"long"},"companion":"lumi"}'::jsonb, 0);
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 r := public.realm_mp_identity(tok);
 perform pg_temp.mp_assert(r->>'ok' = 'true' and r->>'nickname' = 'Aninha' and r->>'tenant' = tenant and r->>'companion' = 'lumi', 'identidade: ' || r::text);
 perform pg_temp.mp_assert(position('Sobrenome' in r::text) = 0, 'identidade com nome completo');
 perform pg_temp.mp_assert(public.realm_mp_identity(repeat('1', 64))->>'reason' = 'invalid', 'token inventado aceito');

 -- 2. Só o servidor (service_role) chama a identidade e grava denúncia.
 perform pg_temp.mp_assert(not has_function_privilege('anon', 'public.realm_mp_identity(text)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.realm_mp_identity(text)', 'EXECUTE'), 'identidade aberta');
 perform pg_temp.mp_assert(not has_function_privilege('anon', 'public.realm_mp_report(uuid,uuid,text,text)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.realm_mp_report(uuid,uuid,text,text)', 'EXECUTE'), 'denuncia aberta');

 -- 3. Denúncia: mesma escola e motivo da lista.
 perform pg_temp.mp_assert(public.realm_mp_report(a, b, 'BCDF', 'unkind')->>'ok' = 'true', 'denuncia valida recusada');
 perform pg_temp.mp_assert(public.realm_mp_report(a, c, 'BCDF', 'unkind')->>'reason' = 'invalid', 'denuncia entre escolas aceita');
 perform pg_temp.mp_assert(public.realm_mp_report(a, b, 'BCDF', 'xingou')->>'reason' = 'reason', 'motivo livre aceito');

 -- 4. A direção vê a denúncia; aluno e outra escola não.
 perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
 perform pg_temp.mp_assert((select count(*) from public.realm_open_reports() where room_code = 'BCDF') = 1, 'direcao nao ve a denuncia');
 perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
 perform pg_temp.mp_assert((select count(*) from public.realm_open_reports()) = 0, 'aluno ve denuncias');
end;$test$;
rollback;
