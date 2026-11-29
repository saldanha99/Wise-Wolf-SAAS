\set ON_ERROR_STOP on
-- Forgotten Realms (28/11/2026): link pessoal do aluno abre o jogo e grava o save
-- dele; só o hash no banco; professor só gera link de aluno que é dele; aluno
-- inativo não entra; versão esperada impede duas abas de apagarem o progresso.
begin;
create or replace function pg_temp.fr_assert(v boolean, m text) returns void language plpgsql as $$begin if not coalesce(v, false) then raise exception 'forgotten realms: %', m; end if; end$$;
do $test$
declare tenant text := 'realm-fixture-' || gen_random_uuid(); other text := 'realm-other-' || gen_random_uuid();
 director uuid := gen_random_uuid(); teacher uuid := gen_random_uuid(); stranger uuid := gen_random_uuid(); student uuid := gen_random_uuid(); student2 uuid := gen_random_uuid();
 r jsonb; tok text; tok2 text; s jsonb;
begin
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 insert into public.tenants(id, name, slug, saas_status) values (tenant, 'Realm fixture', tenant, 'active'), (other, 'Realm other', other, 'active');
 insert into auth.users(id, email, raw_app_meta_data, raw_user_meta_data) select id, id || '@example.invalid', '{"provider":"email"}', '{"test_fixture":true}' from unnest(array[director, teacher, stranger, student, student2]) f(id);
 update public.profiles set tenant_id = case when id = stranger then other else tenant end,
   full_name = case id when student then 'Davi Teste Realm' when student2 then 'Outro Aluno' else 'Equipe Realm' end,
   role = case when id = director then 'SCHOOL_ADMIN' when id in (teacher, stranger) then 'TEACHER' else 'STUDENT' end,
   status = 'Ativo', lifecycle_status = 'active', is_test_account = true
 where id = any(array[director, teacher, stranger, student, student2]);
 insert into public.tenant_memberships(user_id, tenant_id, role, status, is_primary) select id, tenant_id, role, 'ACTIVE', true from public.profiles where id = any(array[director, teacher, stranger, student, student2]) on conflict(user_id, tenant_id) do update set role = excluded.role, status = 'ACTIVE';
 insert into public.tenant_user_contexts(user_id, tenant_id) select id, tenant_id from public.profiles where id = any(array[director, teacher, stranger, student, student2]) on conflict(user_id) do update set tenant_id = excluded.tenant_id;

 -- 1. A direção gera o link; o banco guarda só o hash.
 perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
 r := public.realm_issue_link(student);
 tok := r->>'token';
 perform pg_temp.fr_assert(r->>'ok' = 'true' and length(tok) = 64, 'direcao nao gerou link: ' || r::text);
 perform pg_temp.fr_assert(not exists(select 1 from private.realm_access_links where token_hash = tok), 'token guardado em claro');

 -- 2. Professor de outra escola e professor sem vínculo com o aluno não geram.
 perform set_config('request.jwt.claims', jsonb_build_object('sub', stranger, 'role', 'authenticated')::text, true);
 perform pg_temp.fr_assert(public.realm_issue_link(student)->>'reason' = 'sem_permissao', 'professor de outra escola gerou link');
 perform set_config('request.jwt.claims', jsonb_build_object('sub', teacher, 'role', 'authenticated')::text, true);
 perform pg_temp.fr_assert(public.realm_issue_link(student)->>'reason' = 'sem_permissao', 'professor sem vinculo gerou link');
 perform set_config('request.jwt.claims', jsonb_build_object('sub', student, 'role', 'authenticated')::text, true);
 perform pg_temp.fr_assert(public.realm_issue_link(student2)->>'reason' = 'sem_permissao', 'aluno gerou link');

 -- 3. Sessão pelo link (anon): só o primeiro nome, sem save ainda.
 perform set_config('request.jwt.claims', '{"role":"anon"}', true);
 s := public.realm_session(tok);
 perform pg_temp.fr_assert(s->>'ok' = 'true' and s->>'first_name' = 'Davi' and s->'save' = 'null'::jsonb and (s->>'version')::int = 0, 'sessao: ' || s::text);
 perform pg_temp.fr_assert(position('Teste' in s::text) = 0 and position('Realm' in s::text) = 0, 'sessao devolveu sobrenome');
 perform pg_temp.fr_assert(public.realm_session(repeat('0', 64))->>'reason' = 'invalid', 'token inventado aceito');
 perform pg_temp.fr_assert(public.realm_session('abc')->>'reason' = 'invalid', 'token curto aceito');

 -- 4. Save com versão esperada.
 r := public.realm_save(tok, '{"v":1,"nickname":"Davi"}'::jsonb, 0);
 perform pg_temp.fr_assert(r->>'ok' = 'true' and (r->>'version')::int = 1, 'primeiro save: ' || r::text);
 perform pg_temp.fr_assert(public.realm_save(tok, '{"v":1,"nickname":"Aba velha"}'::jsonb, 0)->>'reason' = 'version_conflict', 'aba velha sobrescreveu');
 r := public.realm_save(tok, '{"v":1,"nickname":"Davi","petals":9}'::jsonb, 1);
 perform pg_temp.fr_assert((r->>'version')::int = 2, 'segundo save');
 perform pg_temp.fr_assert((public.realm_session(tok)->'save'->>'petals')::int = 9, 'save nao voltou');
 perform pg_temp.fr_assert(public.realm_save(tok, '{"nickname":"sem versao"}'::jsonb, 2)->>'reason' = 'formato', 'formato invalido aceito');
 perform pg_temp.fr_assert(public.realm_save(tok, jsonb_build_object('v', 1, 'big', repeat('x', 40000)), 2)->>'reason' = 'grande_demais', 'save gigante aceito');

 -- 5. Gerar de novo revoga o anterior.
 perform set_config('request.jwt.claims', jsonb_build_object('sub', director, 'role', 'authenticated')::text, true);
 tok2 := public.realm_issue_link(student)->>'token';
 perform set_config('request.jwt.claims', '{"role":"anon"}', true);
 perform pg_temp.fr_assert(public.realm_session(tok)->>'reason' = 'invalid', 'link antigo continua valendo');
 perform pg_temp.fr_assert((public.realm_session(tok2)->'save'->>'petals')::int = 9, 'link novo perdeu o save');

 -- 6. Aluno inativo não entra.
 perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
 update public.profiles set status = 'Inativo' where id = student;
 perform set_config('request.jwt.claims', '{"role":"anon"}', true);
 perform pg_temp.fr_assert(public.realm_session(tok2)->>'reason' = 'invalid', 'aluno inativo entrou');
 perform pg_temp.fr_assert(public.realm_save(tok2, '{"v":1}'::jsonb, 2)->>'reason' = 'invalid', 'aluno inativo salvou');

 -- 7. Tabelas fechadas para a API.
 perform pg_temp.fr_assert(not has_table_privilege('anon', 'private.realm_saves', 'SELECT') and not has_table_privilege('authenticated', 'private.realm_access_links', 'SELECT'), 'tabela aberta');
 perform pg_temp.fr_assert(not has_function_privilege('anon', 'public.realm_issue_link(uuid)', 'EXECUTE'), 'anon gera link');
end;$test$;
rollback;
