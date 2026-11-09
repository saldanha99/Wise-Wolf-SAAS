-- Contrato completo para o aluno antigo: a direção emite, o aluno assina pelo link.
-- Dados sintéticos; roda em savepoint e nenhuma fila real é reivindicada.
begin;

create function pg_temp.assert_cc(ok boolean, message text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'contrato do aluno antigo: %', message; end if;
end;
$$;
grant execute on function pg_temp.assert_cc(boolean, text) to authenticated, anon;

-- Calendário da escola: entre 21h e 24h em Brasília o UTC já é o dia seguinte.
create function pg_temp.hoje() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
grant execute on function pg_temp.hoje() to authenticated, anon;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
grant execute on function pg_temp.as_user(uuid) to authenticated, anon;
-- O link é aberto sem login, e o release roda com os cabeçalhos vazios.
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
  perform set_config('role', 'anon', true);
end;
$$;
grant execute on function pg_temp.as_anon() to authenticated, anon;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;
grant execute on function pg_temp.as_owner() to authenticated, anon;

insert into public.tenants(id, name, slug, saas_status, custom_domain, custom_domain_verified, school_info) values
  ('contrato-antigo-qa', 'Contrato Antigo QA', 'contrato-antigo-qa', 'active', 'contrato-antigo.example.invalid', true,
    jsonb_build_object('name', 'Escola Contrato QA', 'legalName', 'Escola Contrato QA Ltda', 'cnpj', '11222333000181')),
  ('contrato-antigo-outra', 'Outra QA', 'contrato-antigo-outra', 'active', null, false, null);
insert into public.tenant_notice_channels(tenant_id, channel, group_jid)
values ('contrato-antigo-qa', 'direcao', '120363000000000777@g.us');

insert into auth.users(id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, 'authenticated', 'authenticated', email, '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', name), now(), now()
from (values
  ('7e2c0000-0000-4000-8000-000000000001'::uuid, 'cc-admin@example.invalid', 'Direcao Sintetica'),
  ('7e2c0000-0000-4000-8000-000000000002'::uuid, 'cc-other@example.invalid', 'Direcao Outra'),
  ('7e2c0000-0000-4000-8000-000000000003'::uuid, 'cc-coord@example.invalid', 'Coordenacao Sintetica'),
  ('7e2c0000-0000-4000-8000-000000000004'::uuid, 'cc-teacher@example.invalid', 'Professora Sintetica'),
  ('7e2c0000-0000-4000-8000-000000000011'::uuid, 'cc-adulto@example.invalid', 'Aluno Adulto Sintetico'),
  ('7e2c0000-0000-4000-8000-000000000012'::uuid, 'cc-kids@example.invalid', 'Crianca Sintetica'),
  ('7e2c0000-0000-4000-8000-000000000013'::uuid, 'cc-pago@example.invalid', 'Aluno Pago Sintetico'),
  ('7e2c0000-0000-4000-8000-000000000014'::uuid, 'cc-sem-valor@example.invalid', 'Aluno Sem Valor'),
  ('7e2c0000-0000-4000-8000-000000000015'::uuid, 'cc-kids-sem-cpf@example.invalid', 'Crianca Sem Responsavel')
) f(id, email, name);

set local app.enrollment_claim = '1';
update public.profiles set
  tenant_id = case when id = '7e2c0000-0000-4000-8000-000000000002' then 'contrato-antigo-outra' else 'contrato-antigo-qa' end,
  role = case
    when id in ('7e2c0000-0000-4000-8000-000000000001', '7e2c0000-0000-4000-8000-000000000002') then 'SCHOOL_ADMIN'
    when id = '7e2c0000-0000-4000-8000-000000000003' then 'COORDINATOR'
    when id = '7e2c0000-0000-4000-8000-000000000004' then 'TEACHER'
    else 'STUDENT' end,
  status = 'Ativo', lifecycle_status = 'active', contract_accepted = false, wa_welcome_sent = false
where id in (select id from auth.users where email like 'cc-%@example.invalid');
update public.profiles set full_name = 'Aluno  Adulto Sintetico', monthly_fee = 208.05, due_day = 10, cpf = '111.222.333-44',
  phone = '11999990101', email = 'cc-adulto@example.invalid', address = 'Rua Sintetica', address_number = null,
  postal_code = null, documentation_status = 'PENDING'
where id = '7e2c0000-0000-4000-8000-000000000011';
update public.profiles set full_name = 'Crianca Sintetica', monthly_fee = 169, due_day = 10, is_kids = true, cpf = null,
  phone = '11999990102', guardian_name = 'Responsavel Sintetico Teste', guardian_cpf = '55566677788',
  guardian_phone = '11999990103', guardian_email = 'cc-resp@example.invalid', address = 'Rua Infantil',
  address_number = '7', postal_code = '01000-000'
where id = '7e2c0000-0000-4000-8000-000000000012';
update public.profiles set full_name = 'Aluno Pago Sintetico', monthly_fee = 187, due_day = 17, cpf = '11122233355',
  phone = '11999990104', address = 'Rua Paga', address_number = '1', postal_code = '01000001',
  paid_through = pg_temp.hoje() + 100
where id = '7e2c0000-0000-4000-8000-000000000013';
update public.profiles set monthly_fee = 0, due_day = 10, cpf = '11122233366', phone = '11999990105', address = 'Rua Zero'
where id = '7e2c0000-0000-4000-8000-000000000014';
update public.profiles set full_name = 'Crianca Sem Responsavel', monthly_fee = 150, due_day = 5, is_kids = true,
  phone = '11999990106', guardian_name = null, guardian_cpf = null, address = 'Rua Kids'
where id = '7e2c0000-0000-4000-8000-000000000015';
set local app.enrollment_claim = '';

insert into public.tenant_memberships(user_id, tenant_id, role, status)
select id, tenant_id, role, 'ACTIVE' from public.profiles
 where id in (select id from auth.users where email like 'cc-%@example.invalid')
on conflict do nothing;
update public.tenant_memberships set role = p.role, tenant_id = p.tenant_id, status = 'ACTIVE'
  from public.profiles p
 where p.id = tenant_memberships.user_id
   and p.id in (select id from auth.users where email like 'cc-%@example.invalid');

insert into public.bookings(tenant_id, student_id, teacher_id, day_of_week, time_slot, status, start_date)
select 'contrato-antigo-qa', s.student_id, '7e2c0000-0000-4000-8000-000000000004', s.dia, s.hora, 'SCHEDULED', pg_temp.hoje() - 60
from (values
  ('7e2c0000-0000-4000-8000-000000000011'::uuid, 'Segunda', '19:00'),
  ('7e2c0000-0000-4000-8000-000000000011'::uuid, 'Quarta', '19:00'),
  ('7e2c0000-0000-4000-8000-000000000011'::uuid, 'Quarta', '19:30'),
  ('7e2c0000-0000-4000-8000-000000000012'::uuid, 'Terça', '18:00'),
  ('7e2c0000-0000-4000-8000-000000000012'::uuid, 'Quinta', '18:00'),
  ('7e2c0000-0000-4000-8000-000000000013'::uuid, 'Sexta', '10:00'),
  ('7e2c0000-0000-4000-8000-000000000014'::uuid, 'Sexta', '11:00'),
  ('7e2c0000-0000-4000-8000-000000000015'::uuid, 'Sexta', '12:00')
) s(student_id, dia, hora);

-- ─── Quem pode ───────────────────────────────────────────────────────────────
select pg_temp.assert_cc(not has_function_privilege('anon', 'public.create_student_contract_offer(uuid,integer,date,boolean,uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_student_contract_context(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.list_students_without_contract(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_student_signed_contract(uuid)', 'EXECUTE'),
  'rota da direção aberta sem login');
select pg_temp.assert_cc(not has_function_privilege('anon', 'public.get_student_contract_signing_view(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.get_student_contract_signing_view(text)', 'EXECUTE'),
  'a leitura do link deveria passar só pela edge');
select pg_temp.assert_cc(has_function_privilege('anon', 'public.sign_student_contract(text,text,text,text,integer)', 'EXECUTE'),
  'o link sem login não consegue assinar');

select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000002');
select pg_temp.assert_cc(public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000011') ->> 'error' = 'sem_permissao',
  'direção de outra escola leu a ficha');
select pg_temp.as_owner();
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000003');
select pg_temp.assert_cc(public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 6, pg_temp.hoje(), false,
  gen_random_uuid()) ->> 'error' = 'sem_permissao', 'coordenação emitiu contrato');
select pg_temp.as_owner();

-- ─── O que falta na ficha ────────────────────────────────────────────────────
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000001');
create temporary table cc_ctx on commit drop as
  select public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000011') as adulto,
         public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000013') as pago,
         public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000014') as sem_valor,
         public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000015') as sem_resp,
         public.get_student_contract_context('7e2c0000-0000-4000-8000-000000000012') as kids,
         public.list_students_without_contract() as lista;
grant select on cc_ctx to authenticated, anon;
select pg_temp.assert_cc((select jsonb_array_length(adulto -> 'blockers') = 0 from cc_ctx), 'aluno completo com bloqueio');
select pg_temp.assert_cc((select (adulto -> 'student' ->> 'weekly_lessons')::int = 3 from cc_ctx), 'aulas por semana não vieram da agenda');
select pg_temp.assert_cc((select (adulto -> 'needs_address' ->> 'postal_code')::boolean
  and (adulto -> 'needs_address' ->> 'address_number')::boolean from cc_ctx), 'não percebeu CEP e número faltando');
select pg_temp.assert_cc((select adulto -> 'signer' ->> 'phone_last4' = '0101' and (adulto ->> 'terms_version')::int >= 1 from cc_ctx),
  'quem assina ou versão do texto');
select pg_temp.assert_cc((select (adulto -> 'start' ->> 'min')::date = pg_temp.hoje() from cc_ctx), 'início mínimo não é hoje');
select pg_temp.assert_cc((select (pago -> 'start' ->> 'min')::date = pg_temp.hoje() + 100 and (pago -> 'start' ->> 'prepaid')::boolean from cc_ctx),
  'quem pagou adiantado começaria antes do fim do período pago');
select pg_temp.assert_cc((select sem_valor -> 'blockers' ? 'sem_mensalidade' from cc_ctx), 'mensalidade zero passou');
select pg_temp.assert_cc((select sem_resp -> 'blockers' ? 'responsavel_sem_cpf' and sem_resp -> 'blockers' ? 'responsavel_sem_nome' from cc_ctx),
  'criança sem responsável passou');
select pg_temp.assert_cc((select kids -> 'signer' ->> 'name' = 'Responsavel Sintetico Teste'
  and (kids -> 'signer' ->> 'signed_as_guardian')::boolean and kids -> 'signer' ->> 'phone_last4' = '0103' from cc_ctx),
  'na turma kids quem assina é o responsável, no número dele');
select pg_temp.assert_cc((select jsonb_array_length(lista -> 'students') = 5 from cc_ctx), 'lista de alunos sem contrato');

-- ─── Emitir ──────────────────────────────────────────────────────────────────
select pg_temp.assert_cc(public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000014', 6, pg_temp.hoje(), false,
  gen_random_uuid()) ->> 'error' = 'sem_mensalidade', 'emitiu contrato com valor zero');
select pg_temp.assert_cc(public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000013', 6, pg_temp.hoje(), false,
  gen_random_uuid()) ->> 'error' = 'inicio_antes_do_permitido', 'contrato mensal por cima do período pago');
select pg_temp.assert_cc(public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 3, pg_temp.hoje(), false,
  gen_random_uuid()) ->> 'error' = 'prazo_invalido', 'prazo fora de 1, 6 e 12');

create temporary table cc_first on commit drop as
  select public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 6, pg_temp.hoje(), true,
    '7e2c0000-0000-4000-8000-0000000000a1') as j;
grant select on cc_first to authenticated, anon;
select pg_temp.assert_cc((select (j ->> 'ok')::boolean and (j ->> 'queued')::boolean from cc_first), 'primeira emissão');
select pg_temp.assert_cc((select j ->> 'link' ~ '^https://contrato-antigo\.example\.invalid/assinar-contrato\?token=[0-9a-f]{64}$' from cc_first),
  'link do portal da escola');
-- Clique repetido: nada novo, nenhuma mensagem a mais.
select pg_temp.assert_cc((select (public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 6, pg_temp.hoje(), true,
  '7e2c0000-0000-4000-8000-0000000000a1') ->> 'already')::boolean), 'pedido repetido criou outro contrato');
select pg_temp.as_owner();

select pg_temp.assert_cc((select count(*) = 1 from public.notification_queue
  where tenant_id = 'contrato-antigo-qa' and idempotency_key like 'student-contract-link:%'), 'mensagem do link');
select pg_temp.assert_cc((select student_phone = '5511999990101' and message_body like '%/assinar-contrato?token=%'
    and message_body like '%6 meses%' and message_body not like '%11122233344%' and message_body not like '%208%'
  from public.notification_queue where tenant_id = 'contrato-antigo-qa' and idempotency_key like 'student-contract-link:%'),
  'mensagem do link com destino, prazo e sem dado sensível');
select pg_temp.assert_cc((select token_hash <> split_part((select j ->> 'link' from cc_first), 'token=', 2)
  from private.student_contract_offers where request_id = '7e2c0000-0000-4000-8000-0000000000a1'), 'o link ficou guardado aberto');

-- Link novo derruba o anterior.
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000001');
create temporary table cc_second on commit drop as
  select public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 12, pg_temp.hoje(), false,
    '7e2c0000-0000-4000-8000-0000000000a2') as j;
grant select on cc_second to authenticated, anon;
select pg_temp.as_owner();
select pg_temp.assert_cc((select (j ->> 'ok')::boolean and not (j ->> 'queued')::boolean from cc_second), 'segunda emissão sem envio');
select pg_temp.assert_cc((select count(*) = 1 from private.student_contract_offers
  where student_id = '7e2c0000-0000-4000-8000-000000000011' and status = 'PENDING_SIGNATURE'), 'dois links vivos');
select pg_temp.assert_cc(public.get_student_contract_signing_view(split_part((select j ->> 'link' from cc_first), 'token=', 2)) ->> 'error'
  = 'link_substituido', 'link antigo continuou abrindo');

-- ─── O que o link mostra ─────────────────────────────────────────────────────
create temporary table cc_view on commit drop as
  select public.get_student_contract_signing_view(split_part((select j ->> 'link' from cc_second), 'token=', 2)) as j;
grant select on cc_view to authenticated, anon;
select pg_temp.assert_cc((select j ->> 'cpf_masked' = '***.***.***-44' and j ->> 'contratante_name' = 'Aluno Adulto Sintetico'
  and (j ->> 'term_months')::int = 12 and (j ->> 'classes_per_week')::int = 3 from cc_view), 'resumo do link');
select pg_temp.assert_cc((select j::text not like '%11122233344%' and j::text not like '%Rua Sintetica%'
  and j::text not like '%99999-0101%' and j::text not like '%cc-adulto@%' and not (j ? 'address') from cc_view),
  'o link expôs CPF, endereço, telefone ou e-mail');
select pg_temp.assert_cc((select (j ->> 'needs_postal_code')::boolean from cc_view), 'o link não pede o CEP que falta');
select pg_temp.assert_cc((select opened_at is not null from private.student_contract_offers
  where request_id = '7e2c0000-0000-4000-8000-0000000000a2'), 'abertura do link não registrada');

-- ─── Assinar pelo link, sem login ────────────────────────────────────────────
create temporary table cc_token on commit drop as
  select split_part((select j ->> 'link' from cc_second), 'token=', 2) as t,
         (select (j ->> 'terms_version')::int from cc_view) as v;
grant select on cc_token to authenticated, anon;

select pg_temp.as_anon();
select pg_temp.assert_cc(public.sign_student_contract((select t from cc_token), 'Outra Pessoa', '01000000', '10',
  (select v from cc_token)) ->> 'error' = 'assinatura_invalida', 'assinou com nome de outra pessoa');
select pg_temp.assert_cc(public.sign_student_contract((select t from cc_token), 'aluno adulto sintetico', '123', '10',
  (select v from cc_token)) ->> 'error' = 'cep_invalido', 'CEP inválido passou');
select pg_temp.assert_cc(public.sign_student_contract((select t from cc_token), 'aluno adulto sintetico', '01000000', '',
  (select v from cc_token)) ->> 'error' = 'numero_invalido', 'número vazio passou');
select pg_temp.assert_cc(public.sign_student_contract((select t from cc_token), 'aluno adulto sintetico', '01000000', '10',
  (select v from cc_token) + 1) ->> 'error' = 'versao_desatualizada', 'versão diferente da mostrada passou');
select pg_temp.as_owner();

-- Mensalidade mudou depois do link: o contrato diria um valor e a escola cobraria outro.
set local app.enrollment_claim = '1';
update public.profiles set monthly_fee = 230 where id = '7e2c0000-0000-4000-8000-000000000011';
set local app.enrollment_claim = '';
select pg_temp.as_anon();
select pg_temp.assert_cc(public.sign_student_contract((select t from cc_token), 'aluno adulto sintetico', '01000000', '10',
  (select v from cc_token)) ->> 'error' = 'condicoes_mudaram', 'assinou com valor diferente do cadastro');
select pg_temp.as_owner();
set local app.enrollment_claim = '1';
update public.profiles set monthly_fee = 208.05 where id = '7e2c0000-0000-4000-8000-000000000011';
set local app.enrollment_claim = '';

select pg_temp.assert_cc((select contract_accepted is false from public.profiles where id = '7e2c0000-0000-4000-8000-000000000011'),
  'recusa marcou o aceite');

select pg_temp.as_anon();
create temporary table cc_signed on commit drop as
  select public.sign_student_contract((select t from cc_token), ' Aluno Adulto  Sintético ', '01000-000', '10',
    (select v from cc_token)) as j;
select pg_temp.assert_cc((select (j ->> 'ok')::boolean from cc_signed), 'assinatura válida recusada');
select pg_temp.assert_cc((public.sign_student_contract((select t from cc_token), 'Aluno Adulto Sintetico', null, null,
  (select v from cc_token)) ->> 'already')::boolean, 'assinar de novo deveria só confirmar');
select pg_temp.as_owner();

select pg_temp.assert_cc((select contract_accepted and accepted_at is not null and typed_signature is not null
    and signature_hash ~ '^[0-9a-f]{64}$' and postal_code = '01000000' and address_number = '10'
    and documentation_status = 'APPROVED'
  from public.profiles where id = '7e2c0000-0000-4000-8000-000000000011'), 'aceite no perfil');
select pg_temp.assert_cc((select count(*) = 1 from public.contract_terms_acceptances a
  join private.student_contract_offers o on o.id = a.source_id
  where a.user_id = '7e2c0000-0000-4000-8000-000000000011' and a.source = 'STUDENT_CONTRACT_LINK'
    and a.terms_version = (select v from cc_token) and not a.signed_as_guardian), 'versão do texto no aceite');
select pg_temp.assert_cc((select r.commercial_snapshot ->> 'contractEnd' = to_char((pg_temp.hoje() + interval '12 months')::date, 'YYYY-MM-DD')
    and (r.commercial_snapshot ->> 'monthlyFee')::numeric = 208.05 and r.party_snapshot ->> 'cpf' = '11122233344'
    and r.party_snapshot ->> 'address' = 'Rua Sintetica, 10 - 01000000'
  from public.tenant_contract_records r
  where r.user_id = '7e2c0000-0000-4000-8000-000000000011' and r.contract_kind = 'STUDENT'), 'cópia do que foi assinado');
select pg_temp.assert_cc((select count(*) = 0 from public.whatsapp_messages_log
  where student_id = '7e2c0000-0000-4000-8000-000000000011' and message_type = 'WELCOME_ENROLLMENT'),
  'aluno antigo recebeu boas-vindas de matrícula');
select pg_temp.assert_cc((select count(*) = 1 from public.notification_queue
  where tenant_id = 'contrato-antigo-qa' and idempotency_key like 'student-contract-signed:%'
    and student_phone = '120363000000000777@g.us' and message_body like '%Contrato assinado%'), 'aviso no grupo da direção');

-- ─── Ler o que foi assinado ──────────────────────────────────────────────────
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000011');
select pg_temp.assert_cc(public.get_student_signed_contract('7e2c0000-0000-4000-8000-000000000011') -> 'party' ->> 'cpf' = '11122233344',
  'o aluno não lê o próprio contrato');
select pg_temp.as_owner();
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000002');
select pg_temp.assert_cc(public.get_student_signed_contract('7e2c0000-0000-4000-8000-000000000011') is null,
  'direção de outra escola leu o contrato');
select pg_temp.as_owner();
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000001');
select pg_temp.assert_cc((public.get_student_signed_contract('7e2c0000-0000-4000-8000-000000000011') -> 'commercial' ->> 'termMonths')::int = 12,
  'a direção não lê o contrato');
select pg_temp.assert_cc(public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000011', 6, pg_temp.hoje(), false,
  gen_random_uuid()) ->> 'error' = 'contrato_ja_assinado', 'emitiu contrato para quem já assinou');
select pg_temp.assert_cc(jsonb_array_length(public.list_students_without_contract() -> 'students') = 4, 'quem assinou continuou na lista');

-- ─── Turma kids: o responsável assina ────────────────────────────────────────
create temporary table cc_kids on commit drop as
  select public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000012', 1, pg_temp.hoje() + 3, false,
    '7e2c0000-0000-4000-8000-0000000000a3') as j;
grant select on cc_kids to authenticated, anon;
select pg_temp.as_owner();
select pg_temp.assert_cc((select (j ->> 'ok')::boolean from cc_kids), 'contrato da criança');
select pg_temp.as_anon();
select pg_temp.assert_cc(public.sign_student_contract(split_part((select j ->> 'link' from cc_kids), 'token=', 2), 'Crianca Sintetica', null, null,
  (select v from cc_token)) ->> 'error' = 'assinatura_invalida', 'a criança assinou no lugar do responsável');
select pg_temp.assert_cc((public.sign_student_contract(split_part((select j ->> 'link' from cc_kids), 'token=', 2), 'Responsavel Sintetico Teste', null, null,
  (select v from cc_token)) ->> 'ok')::boolean, 'o responsável não conseguiu assinar');
select pg_temp.as_owner();
select pg_temp.assert_cc((select a.signed_as_guardian from public.contract_terms_acceptances a
  where a.user_id = '7e2c0000-0000-4000-8000-000000000012' and a.source = 'STUDENT_CONTRACT_LINK'), 'assinatura do responsável não marcada');
select pg_temp.assert_cc((select r.party_snapshot ->> 'name' = 'Responsavel Sintetico Teste'
    and r.party_snapshot ->> 'dependentName' = 'Crianca Sintetica'
  from public.tenant_contract_records r where r.user_id = '7e2c0000-0000-4000-8000-000000000012' and r.contract_kind = 'STUDENT'),
  'contratante da criança');

-- ─── Link vencido ────────────────────────────────────────────────────────────
select pg_temp.as_user('7e2c0000-0000-4000-8000-000000000001');
create temporary table cc_old on commit drop as
  select public.create_student_contract_offer('7e2c0000-0000-4000-8000-000000000013', 6, pg_temp.hoje() + 100, false,
    '7e2c0000-0000-4000-8000-0000000000a4') as j;
grant select on cc_old to authenticated, anon;
select pg_temp.as_owner();
update private.student_contract_offers set expires_at = now() - interval '1 minute'
 where request_id = '7e2c0000-0000-4000-8000-0000000000a4';
select pg_temp.as_anon();
select pg_temp.assert_cc(public.sign_student_contract(split_part((select j ->> 'link' from cc_old), 'token=', 2), 'Aluno Pago Sintetico', null, null,
  (select v from cc_token)) ->> 'error' = 'link_expirado', 'link vencido assinou');
select pg_temp.as_owner();

rollback;
