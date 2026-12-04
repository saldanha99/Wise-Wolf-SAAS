\set ON_ERROR_STOP on
-- Central de vendedores (migration 20261204200000): fila por setor, distribuição
-- por menor carga, recorte do vendedor, transferência, resolver/reabrir,
-- devolver à IA, modo "puxar", prazo (SLA) em horário comercial, respostas
-- rápidas, agenda e relatório. Tudo numa transação com contatos de mentira que
-- somem no rollback. Nenhuma mensagem sai: só o banco é exercitado.

begin;

create or replace function pg_temp.ok(value boolean, message text)
returns void language plpgsql as $$
begin
  if not coalesce(value, false) then
    raise exception 'central de vendedores: %', message;
  end if;
end $$;
grant execute on function pg_temp.ok(boolean, text) to public;

create or replace function pg_temp.as_user(p_id uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_user(uuid) to public;

-- Horário comercial: domingo à tarde só conta a partir de segunda 08:00.
select pg_temp.ok(
  private.desk_sla_due('desk-inexistente', 'VENDAS', '2026-12-06 15:00:00-03')
    = '2026-12-07 08:05:00-03'::timestamptz,
  'domingo não empurrou o prazo para segunda 08:05'
);
select pg_temp.ok(
  private.desk_sla_due('desk-inexistente', 'VENDAS', '2026-12-07 19:58:00-03')
    = '2026-12-08 08:03:00-03'::timestamptz,
  'fim do expediente não levou o saldo para o dia seguinte'
);
select pg_temp.ok(
  private.desk_sla_due('desk-inexistente', 'SUPORTE', '2026-12-07 10:00:00-03')
    = '2026-12-07 10:15:00-03'::timestamptz,
  'suporte deveria ter 15 minutos'
);
select pg_temp.ok(
  private.desk_queue_for('student', 'Oi, segue o comprovante do PIX') = 'FINANCEIRO'
  and private.desk_queue_for('student', 'Posso remarcar a aula?') = 'SUPORTE'
  and private.desk_queue_for('lead', 'quero saber o preço') = 'VENDAS'
  and private.desk_queue_for('group', 'oi') is null,
  'setor de entrada pelo tipo do contato'
);

-- Fixtures ----------------------------------------------------------------
set local request.jwt.claims = '{"role":"service_role"}';

insert into public.tenants (id, name, slug, saas_status, whatsapp_enabled)
values ('desk-test-a', 'Desk Test A', 'desk-test-a', 'active', true),
       ('desk-test-b', 'Desk Test B', 'desk-test-b', 'active', true);

insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id::uuid, 'authenticated', 'authenticated', email,
  '{"provider":"email","providers":["email"]}', json_build_object('full_name', name)::jsonb, now(), now()
from (values
  ('00000000-0000-4000-8000-0000000de501', 'desk-dir@example.invalid', 'Diretora Desk'),
  ('00000000-0000-4000-8000-0000000de502', 'desk-v1@example.invalid', 'Vendedor Um'),
  ('00000000-0000-4000-8000-0000000de503', 'desk-v2@example.invalid', 'Vendedora Dois'),
  ('00000000-0000-4000-8000-0000000de504', 'desk-v3@example.invalid', 'Vendedor Fora'),
  ('00000000-0000-4000-8000-0000000de5b1', 'desk-dir-b@example.invalid', 'Diretor B')
) as fixture(id, email, name);

update public.profiles as profile
set tenant_id = fixture.tenant_id, role = fixture.role, lifecycle_status = 'active',
    full_name = fixture.name
from (values
  ('00000000-0000-4000-8000-0000000de501'::uuid, 'desk-test-a', 'SCHOOL_ADMIN', 'Diretora Desk'),
  ('00000000-0000-4000-8000-0000000de502'::uuid, 'desk-test-a', 'COMMERCIAL', 'Vendedor Um'),
  ('00000000-0000-4000-8000-0000000de503'::uuid, 'desk-test-a', 'COMMERCIAL', 'Vendedora Dois'),
  ('00000000-0000-4000-8000-0000000de504'::uuid, 'desk-test-a', 'COMMERCIAL', 'Vendedor Fora'),
  ('00000000-0000-4000-8000-0000000de5b1'::uuid, 'desk-test-b', 'SCHOOL_ADMIN', 'Diretor B')
) as fixture(id, tenant_id, role, name)
where profile.id = fixture.id;

insert into public.tenant_memberships (user_id, tenant_id, role, status, is_primary)
values
  ('00000000-0000-4000-8000-0000000de501', 'desk-test-a', 'SCHOOL_ADMIN', 'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000de502', 'desk-test-a', 'COMMERCIAL', 'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000de503', 'desk-test-a', 'COMMERCIAL', 'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000de504', 'desk-test-a', 'COMMERCIAL', 'ACTIVE', true),
  ('00000000-0000-4000-8000-0000000de5b1', 'desk-test-b', 'SCHOOL_ADMIN', 'ACTIVE', true)
on conflict (user_id, tenant_id) do update
set role = excluded.role, status = excluded.status, is_primary = excluded.is_primary;

insert into public.tenant_user_contexts (user_id, tenant_id)
values
  ('00000000-0000-4000-8000-0000000de501', 'desk-test-a'),
  ('00000000-0000-4000-8000-0000000de502', 'desk-test-a'),
  ('00000000-0000-4000-8000-0000000de503', 'desk-test-a'),
  ('00000000-0000-4000-8000-0000000de504', 'desk-test-a'),
  ('00000000-0000-4000-8000-0000000de5b1', 'desk-test-b')
on conflict (user_id) do update set tenant_id = excluded.tenant_id, updated_at = now();

insert into public.whatsapp_instances (user_id, instance_name, instance_id, status)
values ('00000000-0000-4000-8000-0000000de501', 'desk-instance-a', 'provider-desk-a', 'connected');

insert into public.crm_leads (tenant_id, name, phone, status, source)
values
  ('desk-test-a', 'Lead Um', '(11) 97777-0001', 'CONTACTED', 'desk_test'),
  ('desk-test-a', 'Lead Dois', '(11) 97777-0002', 'CONTACTED', 'desk_test'),
  ('desk-test-a', 'Lead Tres', '(11) 97777-0003', 'CONTACTED', 'desk_test');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.enable_whatsapp_inbox('desk-test-a', 'desk-instance-a',
  '00000000-0000-4000-8000-0000000de501', true);

-- Quem não é gestão não monta a equipe; gestão monta.
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
do $$ begin
  perform public.desk_save_member('desk-test-a', '00000000-0000-4000-8000-0000000de502',
    array['VENDAS'], true, true, 8);
  raise exception 'central de vendedores: vendedor montou a equipe';
exception when insufficient_privilege then null;
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-0000000de501');
select public.desk_save_member('desk-test-a', '00000000-0000-4000-8000-0000000de502',
  array['VENDAS'], true, true, 8);
select public.desk_save_member('desk-test-a', '00000000-0000-4000-8000-0000000de503',
  array['VENDAS', 'SUPORTE'], true, true, 8);
do $$ begin
  perform public.desk_save_member('desk-test-a', '00000000-0000-4000-8000-0000000de503',
    array['INEXISTENTE'], true, true, 8);
  raise exception 'central de vendedores: setor inexistente aceito';
exception when invalid_parameter_value then null;
end $$;

-- Diretor de outra escola não enxerga esta central.
select pg_temp.as_user('00000000-0000-4000-8000-0000000de5b1');
do $$ begin
  perform public.desk_team('desk-test-a');
  raise exception 'central de vendedores: outra escola leu a equipe';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Mensagens chegam: lead com a IA cuidando NÃO entra na central -------------
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.store_whatsapp_provider_message('desk-test-a', 'desk-instance-a',
  '5511977770001@s.whatsapp.net', 'desk-in-1', 'in', 'contact', 'text',
  'Oi, quero saber das aulas', now(), null, null, 'received', '{"source":"webhook"}'::jsonb);
select public.store_whatsapp_provider_message('desk-test-a', 'desk-instance-a',
  '5511977770002@s.whatsapp.net', 'desk-in-2', 'in', 'contact', 'text',
  'Boa tarde', now(), null, null, 'received', '{"source":"webhook"}'::jsonb);
select public.store_whatsapp_provider_message('desk-test-a', 'desk-instance-a',
  '5511977770009@s.whatsapp.net', 'desk-in-9', 'in', 'contact', 'text',
  'Paguei o boleto ontem', now(), null, null, 'received', '{"source":"webhook"}'::jsonb);
reset role;

select pg_temp.ok(
  (select desk_status = 'IA' and assigned_to is null
   from public.whatsapp_conversations where remote_jid = '5511977770001@s.whatsapp.net'),
  'lead com a IA ativa entrou na central'
);

-- A IA passa os dois leads para humano: um para cada vendedor (menor carga).
update public.crm_leads set ai_handoff = true, ai_handoff_at = now()
where tenant_id = 'desk-test-a' and phone in ('(11) 97777-0001', '(11) 97777-0002');

select pg_temp.ok(
  (select count(*) = 2 and count(distinct assigned_to) = 2
     and bool_and(desk_status = 'ABERTA' and queue = 'VENDAS' and sla_due_at is not null)
   from public.whatsapp_conversations
   where remote_jid in ('5511977770001@s.whatsapp.net', '5511977770002@s.whatsapp.net')),
  'os dois leads não foram divididos entre os dois vendedores'
);
select pg_temp.ok(
  (select count(*) = 2 from public.crm_leads
   where tenant_id = 'desk-test-a' and owner_id is not null),
  'o vendedor que pegou o lead não virou o dono (carteira)'
);
select pg_temp.ok(
  (select count(*) >= 2 from public.whatsapp_desk_events
   where tenant_id = 'desk-test-a' and kind = 'ASSIGNED'),
  'atribuição não ficou registrada no livro'
);

-- Aluno: sempre entra na central; falando de dinheiro vai ao Financeiro, que
-- ninguém atende ainda → fica na fila.
update public.whatsapp_conversations set contact_kind = 'student'
where remote_jid = '5511977770009@s.whatsapp.net';
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.store_whatsapp_provider_message('desk-test-a', 'desk-instance-a',
  '5511977770009@s.whatsapp.net', 'desk-in-9b', 'in', 'contact', 'text',
  'Paguei o boleto, podem confirmar?', now(), null, null, 'received', '{"source":"webhook"}'::jsonb);
reset role;
select pg_temp.ok(
  (select desk_status = 'ABERTA' and queue = 'FINANCEIRO' and assigned_to is null
   from public.whatsapp_conversations where remote_jid = '5511977770009@s.whatsapp.net'),
  'aluno falando de boleto não caiu na fila do Financeiro'
);

-- Recorte do vendedor ------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
select pg_temp.ok(
  (select count(*) = 1 from public.whatsapp_conversations where tenant_id = 'desk-test-a')
  and (select bool_and(assigned_to = '00000000-0000-4000-8000-0000000de502')
       from public.whatsapp_conversations where tenant_id = 'desk-test-a'),
  'vendedor viu conversa que não é dele nem da fila dele'
);
select pg_temp.ok(
  (select count(distinct m.conversation_id) = 1 from public.whatsapp_messages m where m.tenant_id = 'desk-test-a'),
  'vendedor leu mensagens de conversa alheia'
);
do $$
declare v_other uuid;
begin
  select id into v_other from public.whatsapp_conversations
  where tenant_id = 'desk-test-a' and assigned_to = '00000000-0000-4000-8000-0000000de503'
  limit 1;
  -- Ele não enxerga; buscamos como dono do banco abaixo.
end $$;
reset role;

do $$
declare v_other uuid;
begin
  select id into v_other from public.whatsapp_conversations
  where tenant_id = 'desk-test-a' and assigned_to = '00000000-0000-4000-8000-0000000de503'
    and queue = 'VENDAS'
  limit 1;
  perform set_config('desk.other', v_other::text, true);
end $$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
do $$ begin
  perform public.desk_take('desk-test-a', current_setting('desk.other')::uuid);
  raise exception 'central de vendedores: vendedor tomou conversa do colega';
exception when insufficient_privilege then null;
end $$;

-- Fora da equipe = fora da inbox.
select pg_temp.as_user('00000000-0000-4000-8000-0000000de504');
select pg_temp.ok(
  not exists (select 1 from public.whatsapp_conversations where tenant_id = 'desk-test-a'),
  'vendedor fora da equipe enxergou a inbox'
);
reset role;

-- O vendedor responde pela inbox (mesmo caminho do proxy) ------------------
do $$
declare
  v_conv uuid;
  v_result jsonb;
begin
  select id into v_conv from public.whatsapp_conversations
  where tenant_id = 'desk-test-a' and assigned_to = '00000000-0000-4000-8000-0000000de502';
  perform set_config('desk.mine', v_conv::text, true);
  perform pg_temp.ok(public.desk_actor_can_work('00000000-0000-4000-8000-0000000de502', 'desk-test-a', v_conv),
    'proxy recusaria o dono da conversa');
  perform pg_temp.ok(not public.desk_actor_can_work('00000000-0000-4000-8000-0000000de502', 'desk-test-a',
    current_setting('desk.other')::uuid), 'proxy deixaria responder conversa do colega');
  v_result := public.prepare_whatsapp_outbound('desk-test-a', 'desk-instance-a', v_conv,
    '00000000-0000-4000-8000-0000000de502', gen_random_uuid(), 'Oi! Sou o Vendedor Um, vou te ajudar.');
  perform pg_temp.ok((v_result->>'ok')::boolean, 'vendedor não conseguiu responder pela inbox');
end $$;

select pg_temp.ok(
  (select waiting_since is null and first_human_reply_at is not null
   from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid)
  and exists (select 1 from public.whatsapp_desk_events
              where conversation_id = current_setting('desk.mine')::uuid
                and kind = 'REPLIED' and within_sla
                and assignee_id = '00000000-0000-4000-8000-0000000de502'),
  'resposta do vendedor não fechou a espera nem contou no prazo'
);

-- Transferir para a colega: some da tela dele --------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
select public.desk_transfer('desk-test-a', current_setting('desk.mine')::uuid,
  '00000000-0000-4000-8000-0000000de503', null);
select pg_temp.ok(
  not exists (select 1 from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid),
  'conversa transferida continuou visível para quem transferiu'
);

-- A colega resolve; o lead escreve de novo → reabre com ela -----------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000de503');
select public.desk_resolve('desk-test-a', current_setting('desk.mine')::uuid);
reset role;
select pg_temp.ok(
  (select desk_status = 'RESOLVIDA' and resolved_at is not null
   from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid),
  'resolver não resolveu'
);
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select public.store_whatsapp_provider_message('desk-test-a', 'desk-instance-a',
  '5511977770001@s.whatsapp.net', 'desk-in-1b', 'in', 'contact', 'text',
  'Esqueci de perguntar: tem aula aos sábados?', now(), null, null, 'received', '{"source":"webhook"}'::jsonb);
reset role;
select pg_temp.ok(
  (select desk_status = 'ABERTA' and reopen_count = 1
     and assigned_to = '00000000-0000-4000-8000-0000000de503' and waiting_since is not null
   from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid),
  'mensagem nova não reabriu com quem já atendia'
);

-- Devolver à IA: sai da central e o lead volta para a atendente -------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de503');
select public.desk_return_to_ai('desk-test-a', current_setting('desk.mine')::uuid);
reset role;
select pg_temp.ok(
  (select desk_status = 'IA' and assigned_to is null and not handoff_active
   from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid)
  and (select not coalesce(ai_handoff, false) from public.crm_leads
       where tenant_id = 'desk-test-a' and phone = '(11) 97777-0001'),
  'devolver à IA não devolveu'
);

-- Aluno não tem IA para onde voltar.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de501');
do $$
declare v_student uuid;
begin
  select id into v_student from public.whatsapp_conversations
  where remote_jid = '5511977770009@s.whatsapp.net';
  perform public.desk_return_to_ai('desk-test-a', v_student);
  raise exception 'central de vendedores: aluno foi devolvido a uma IA que não existe';
exception when invalid_parameter_value then null;
end $$;

-- Modo "puxar": ninguém recebe sozinho; o vendedor pega o próximo -----------
select public.desk_save_settings('desk-test-a', 'pull',
  '[{"key":"VENDAS","label":"Vendas","sla_min":5},{"key":"SUPORTE","label":"Suporte","sla_min":15},{"key":"FINANCEIRO","label":"Financeiro","sla_min":30}]'::jsonb,
  '{"start":"08:00","end":"20:00","days":[1,2,3,4,5,6]}'::jsonb, 48,
  '[{"shortcut":"/preco","title":"Preço","text":"Nossos planos começam em..."}]'::jsonb);
do $$ begin
  perform public.desk_save_settings('desk-test-a', 'auto', '[{"key":"VENDAS","label":"Vendas","sla_min":5}]'::jsonb,
    '{"start":"08:00","end":"20:00","days":[1,2,3,4,5,6]}'::jsonb, 48, '[]'::jsonb);
  raise exception 'central de vendedores: apagou a fila de Suporte';
exception when invalid_parameter_value then null;
end $$;
reset role;

update public.crm_leads set ai_handoff = true, ai_handoff_at = now()
where tenant_id = 'desk-test-a' and phone = '(11) 97777-0001';
select pg_temp.ok(
  (select desk_status = 'ABERTA' and assigned_to is null
   from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid),
  'no modo puxar a conversa foi entregue sozinha'
);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
select pg_temp.ok(
  exists (select 1 from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid),
  'vendedor de Vendas não enxerga a fila de Vendas'
);
select pg_temp.ok(
  (public.desk_pull_next('desk-test-a')->'conversation'->>'assignedTo')
    = '00000000-0000-4000-8000-0000000de502',
  'pegar o próximo não entregou a conversa a quem pediu'
);
reset role;

-- Prazo estourado vira evento pela rotina ---------------------------------
update public.whatsapp_conversations
set waiting_since = now() - interval '2 hours', sla_due_at = now() - interval '1 hour', sla_breached = false
where id = current_setting('desk.mine')::uuid;
set local role service_role;
select public.desk_sweep();
reset role;
select pg_temp.ok(
  (select sla_breached from public.whatsapp_conversations where id = current_setting('desk.mine')::uuid)
  and exists (select 1 from public.whatsapp_desk_events
              where conversation_id = current_setting('desk.mine')::uuid and kind = 'SLA_BREACHED'),
  'rotina não marcou o prazo estourado'
);

-- Respostas rápidas --------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
select pg_temp.ok(
  (public.desk_save_my_quick_replies('desk-test-a',
     '[{"shortcut":"/oi","title":"Saudação","text":"Oi! Tudo bem?"}]'::jsonb)->'mine'->0->>'shortcut') = 'oi'
  and (public.desk_quick_replies('desk-test-a')->'team'->0->>'shortcut') = 'preco',
  'respostas rápidas não salvaram ou não trouxeram as da escola'
);
do $$ begin
  perform public.desk_save_my_quick_replies('desk-test-a',
    '[{"shortcut":"oi","text":"a"},{"shortcut":"oi","text":"b"}]'::jsonb);
  raise exception 'central de vendedores: atalho repetido aceito';
exception when invalid_parameter_value then null;
end $$;

-- Agenda -------------------------------------------------------------------
do $$
declare
  v_lead uuid;
  v_act jsonb;
begin
  select id into v_lead from public.crm_leads where tenant_id = 'desk-test-a' and phone = '(11) 97777-0003';
  v_act := public.desk_save_activity('desk-test-a', null, v_lead, 'REUNIAO', 'Apresentar o método',
    '', now() + interval '1 day', null, 'https://meet.google.com/abc-defg-hij');
  perform pg_temp.ok((v_act->>'duration_min')::integer = 30, 'reunião sem duração padrão de 30 min');
  begin
    perform public.desk_delete_activity('desk-test-a', (v_act->>'id')::uuid);
    raise exception 'central de vendedores: apagou item ligado a lead';
  exception when invalid_parameter_value then null;
  end;
  perform public.desk_set_activity_done('desk-test-a', (v_act->>'id')::uuid, true);
  begin
    perform public.desk_save_activity('desk-test-a', null, null, 'TAREFA', 'Ligar', '', null, null, null,
      '00000000-0000-4000-8000-0000000de503');
    raise exception 'central de vendedores: vendedor criou tarefa para a colega';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.ok(
  (select count(*) = 1 from public.crm_lead_activities where tenant_id = 'desk-test-a'),
  'vendedor não enxerga a própria agenda'
);
select pg_temp.as_user('00000000-0000-4000-8000-0000000de503');
select pg_temp.ok(
  not exists (select 1 from public.crm_lead_activities where tenant_id = 'desk-test-a'),
  'colega enxergou a agenda do outro vendedor'
);

-- Relatório ----------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000de501');
select pg_temp.ok(
  (select (r->>'replied')::integer >= 1 and (r->>'withinSlaPct')::integer = 100
   from jsonb_array_elements(public.desk_report('desk-test-a', now() - interval '1 day', now() + interval '1 hour')->'people') as r
   where r->>'userId' = '00000000-0000-4000-8000-0000000de502'),
  'relatório da equipe não contou a resposta do Vendedor Um'
);
select pg_temp.ok(
  jsonb_array_length(public.desk_report('desk-test-a', now() - interval '1 day', now() + interval '1 hour')->'queues') >= 1,
  'relatório sem os setores'
);
select pg_temp.as_user('00000000-0000-4000-8000-0000000de502');
select pg_temp.ok(
  (public.desk_report('desk-test-a', now() - interval '1 day', now() + interval '1 hour')->>'scope') = 'me'
  and jsonb_array_length(public.desk_report('desk-test-a', now() - interval '1 day', now() + interval '1 hour')->'people') = 1,
  'vendedor viu a produção dos colegas'
);

-- Quem sai da equipe devolve as conversas para a fila -------------------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000de501');
select public.desk_save_member('desk-test-a', '00000000-0000-4000-8000-0000000de502',
  array['VENDAS'], true, false, 8);
reset role;
select pg_temp.ok(
  not exists (select 1 from public.whatsapp_conversations
              where assigned_to = '00000000-0000-4000-8000-0000000de502'
                and desk_status in ('ABERTA', 'PENDENTE')),
  'vendedor desligado ficou com conversa aberta'
);

rollback;
