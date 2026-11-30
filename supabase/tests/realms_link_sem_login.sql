\set ON_ERROR_STOP on
-- Forgotten Realms (30/11/2026): o link pessoal abre sem login. A validação do
-- aluno não depende de quem chama (anon via PostgREST não passa em
-- is_student_notifiable). Prova de ponta a ponta via API: curl em
-- /rest/v1/rpc/realm_session com a chave anon.
begin;
create or replace function pg_temp.rl_assert(v boolean, m text) returns void language plpgsql as $$begin if not coalesce(v, false) then raise exception 'realms link sem login: %', m; end if; end$$;
do $test$
declare tenant text := 'realm-link-' || gen_random_uuid(); student uuid := gen_random_uuid(); tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 insert into public.tenants(id, name, slug, saas_status) values (tenant, 'Realm link', tenant, 'active');
 insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data) values (student, student || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}');
 update public.profiles set tenant_id = tenant, full_name = 'Luana Teste Link', role = 'STUDENT', status = 'Ativo', lifecycle_status = 'active', is_test_account = true where id = student;
 insert into private.realm_access_links(token_hash, tenant_id, student_id, created_by) values (encode(extensions.digest(tok, 'sha256'), 'hex'), tenant, student, student);

 perform pg_temp.rl_assert(private.realm_student_is_active(student), 'aluno ativo recusado');
 perform pg_temp.rl_assert(not has_function_privilege('anon', 'private.realm_student_is_active(uuid)', 'EXECUTE'), 'anon executa o helper');
 perform pg_temp.rl_assert(not has_function_privilege('authenticated', 'private.realm_student_is_active(uuid)', 'EXECUTE'), 'authenticated executa o helper');
 perform set_config('request.jwt.claims', '{"role":"anon"}', true);
 perform pg_temp.rl_assert(public.realm_session(tok)->>'first_name' = 'Luana', 'link valido nao abre');
 perform pg_temp.rl_assert(public.realm_session(repeat('0', 64))->>'reason' = 'invalid', 'token qualquer abre');

 update public.profiles set status = 'Inativo' where id = student;
 perform pg_temp.rl_assert(public.realm_session(tok)->>'reason' = 'invalid', 'aluno inativo abre');
 update public.profiles set status = 'Ativo', status_financial = 'SUSPENDED' where id = student;
 perform pg_temp.rl_assert(public.realm_session(tok)->>'reason' = 'invalid', 'aluno suspenso no financeiro abre');
 update public.profiles set status_financial = null where id = student;
 update private.realm_access_links set revoked_at = now() where student_id = student;
 perform pg_temp.rl_assert(public.realm_session(tok)->>'reason' = 'invalid', 'link revogado abre');
 raise notice 'ok realms_link_sem_login';
end;$test$;
rollback;
