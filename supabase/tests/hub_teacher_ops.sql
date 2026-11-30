-- Teste do teacher-ops no servidor (migration 20261201030000).
-- Roda como supabase_admin numa transação desfeita; sai com erro na 1ª falha.
\set ON_ERROR_STOP on
begin;

create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;

do $t$
declare
  ids uuid[];
  u_a uuid; u_b uuid; u_c uuid;
  acc_a uuid; acc_b uuid; acc_c uuid;
  st_a uuid := gen_random_uuid();
  st_minor uuid := gen_random_uuid();
  ch_a uuid := gen_random_uuid();
  -- gerado pelo components/hub/teacher/pix.ts (buildPixPayload)
  payload text := '00020126600014br.gov.bcb.pix0121professor@example.com0213Aulas 2026-125204000053039865406320.005802BR5915Professor Teste6009SAO PAULO62170513WWTESTE202612630408AF';
  res jsonb;
  ok boolean;
begin
  -- 0) CRC igual ao do front
  if private.hub_pix_crc16('123456789') <> '29B1' then raise exception 'FALHA: crc16 referência'; end if;
  if private.hub_pix_crc16(left(payload, length(payload) - 4)) <> right(payload, 4) then raise exception 'FALHA: crc do BR Code do front'; end if;

  select array_agg(id) into ids from (
    select u.id from auth.users u
     where not exists (select 1 from public.hub_accounts h where h.owner_user_id = u.id)
     order by u.id limit 3) x;
  u_a := ids[1]; u_b := ids[2]; u_c := ids[3];
  insert into public.hub_accounts (account_type, audience, name, owner_user_id, status, metadata)
  values ('PERSONAL', 'EDUCATOR', 'Prof A', u_a, 'ACTIVE', '{"teacher_ops": true}') returning id into acc_a;
  insert into public.hub_accounts (account_type, audience, name, owner_user_id, status, metadata)
  values ('PERSONAL', 'EDUCATOR', 'Prof B', u_b, 'ACTIVE', '{"teacher_ops": true}') returning id into acc_b;
  insert into public.hub_accounts (account_type, audience, name, owner_user_id, status)
  values ('PERSONAL', 'EDUCATOR', 'Prof C desligado', u_c, 'ACTIVE') returning id into acc_c;
  insert into public.hub_memberships (account_id, user_id, membership_role, status)
  values (acc_a, u_a, 'OWNER', 'ACTIVE'), (acc_b, u_b, 'OWNER', 'ACTIVE'), (acc_c, u_c, 'OWNER', 'ACTIVE');

  -- 1) Conta desligada: get responde enabled false; gravar é recusado
  perform pg_temp.as_user(u_c);
  if (public.hub_teacher_ops_get(acc_c) ->> 'enabled')::boolean then raise exception 'FALHA: desligada ligada'; end if;
  begin
    perform public.hub_teacher_ops_save_settings(acc_c, '{}'::jsonb);
    raise exception 'FALHA: gravou com a conta desligada';
  exception when sqlstate '42501' then null;
  end;

  -- 2) A configura, cadastra aluno (adulto e menor) e gera cobrança
  perform pg_temp.as_user(u_a);
  res := public.hub_teacher_ops_get(acc_a);
  if not (res ->> 'enabled')::boolean or (res -> 'state' -> 'profile' ->> 'name') <> 'Prof A' then raise exception 'FALHA: get A %', res; end if;
  res := public.hub_teacher_ops_save_settings(acc_a, '{"profile":{"name":"Prof A","lessonType":"online"},"payment":{"method":"pix","keyType":"email","key":"professor@example.com","receiverName":"Professor Teste","city":"SAO PAULO"},"steps":{"profile":true,"payment":true},"setupDismissed":false}');
  if (res -> 'payment' ->> 'key') <> 'professor@example.com' or not (res -> 'steps' ->> 'profile')::boolean then raise exception 'FALHA: settings %', res; end if;
  res := public.hub_teacher_ops_upsert_student(acc_a, jsonb_build_object('id', st_a, 'name', 'Ana Teste', 'monthlyFee', 320, 'dueDay', 10, 'level', 'A1'));
  if (res ->> 'monthlyFee')::numeric <> 320 then raise exception 'FALHA: aluno %', res; end if;
  perform public.hub_teacher_ops_upsert_student(acc_a, jsonb_build_object('id', st_minor, 'name', 'Lia Teste', 'isMinor', true, 'guardianName', 'Marta Teste', 'monthlyFee', 280, 'dueDay', 15));
  res := public.hub_teacher_ops_upsert_charges(acc_a, jsonb_build_array(jsonb_build_object('id', ch_a, 'studentId', st_a, 'month', '2026-12', 'amount', 320, 'dueDate', '2026-12-10', 'status', 'PENDING', 'txid', 'WWTESTE202612', 'payload', payload)));
  if jsonb_array_length(res) <> 1 then raise exception 'FALHA: cobrança %', res; end if;
  -- mesmo aluno+mês com outro id: ignorado
  res := public.hub_teacher_ops_upsert_charges(acc_a, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'studentId', st_a, 'month', '2026-12', 'amount', 999, 'dueDate', '2026-12-10', 'txid', 'X1', 'payload', payload)));
  if jsonb_array_length(res) <> 1 or (res -> 0 ->> 'amount')::numeric <> 320 then raise exception 'FALHA: duplicou aluno+mês %', res; end if;
  -- BR Code com CRC errado: recusado
  begin
    perform public.hub_teacher_ops_upsert_charges(acc_a, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'studentId', st_minor, 'month', '2026-12', 'amount', 280, 'dueDate', '2026-12-15', 'txid', 'X2', 'payload', left(payload, length(payload) - 4) || '0000')));
    raise exception 'FALHA: BR Code inválido aceito';
  exception when sqlstate '22023' then null;
  end;
  res := public.hub_teacher_ops_set_charge_status(acc_a, ch_a, 'PAID');
  if (select status from public.hub_teacher_charges where id = ch_a) <> 'PAID'
     or (select paid_at from public.hub_teacher_charges where id = ch_a) is null then raise exception 'FALHA: marcar pago'; end if;

  -- 3) Isolamento: B não lê nem grava nada da conta A
  perform pg_temp.as_user(u_b);
  begin
    perform public.hub_teacher_ops_get(acc_a);
    raise exception 'FALHA: B leu a conta A';
  exception when sqlstate '42501' then null;
  end;
  res := public.hub_teacher_ops_get(acc_b);
  if jsonb_array_length(res -> 'state' -> 'students') <> 0 or jsonb_array_length(res -> 'state' -> 'charges') <> 0 then
    raise exception 'FALHA: B vê alunos/cobranças de A %', res;
  end if;
  begin -- sequestrar o aluno de A pelo id, gravando na conta B
    perform public.hub_teacher_ops_upsert_student(acc_b, jsonb_build_object('id', st_a, 'name', 'Roubado'));
    raise exception 'FALHA: B sobrescreveu aluno de A';
  exception when sqlstate '42501' then null;
  end;
  if (select name from public.hub_teacher_students where id = st_a) <> 'Ana Teste' then raise exception 'FALHA: aluno de A mudou'; end if;
  begin
    perform public.hub_teacher_ops_upsert_charges(acc_b, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'studentId', st_a, 'month', '2027-01', 'amount', 1, 'dueDate', '2027-01-10', 'txid', 'X3', 'payload', payload)));
    raise exception 'FALHA: B cobrou aluno de A';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.hub_teacher_ops_set_charge_status(acc_b, ch_a, 'PENDING');
    raise exception 'FALHA: B mexeu na cobrança de A';
  exception when sqlstate '42501' then null;
  end;
  perform public.hub_teacher_ops_delete_student(acc_b, st_a);
  if not exists (select 1 from public.hub_teacher_students where id = st_a) then raise exception 'FALHA: B apagou aluno de A'; end if;

  -- 4) Import: B (vazio) importa; A (com dados) não importa
  res := public.hub_teacher_ops_import(acc_b, jsonb_build_object('version', 1,
    'profile', jsonb_build_object('name', 'Prof B'), 'payment', jsonb_build_object('method', 'pix', 'keyType', 'email', 'key', 'professor@example.com', 'receiverName', 'Professor Teste', 'city', 'SAO PAULO'),
    'steps', jsonb_build_object('students', true),
    'students', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'name', 'Bruno Local', 'monthlyFee', 400, 'dueDay', 5)),
    'charges', '[]'::jsonb));
  if not (res ->> 'imported')::boolean or jsonb_array_length(res -> 'state' -> 'students') <> 1 then raise exception 'FALHA: import B %', res; end if;
  res := public.hub_teacher_ops_import(acc_b, jsonb_build_object('version', 1, 'students', '[]'::jsonb));
  if (res ->> 'imported')::boolean then raise exception 'FALHA: import repetido sobrescreveu'; end if;
  perform pg_temp.as_user(u_a);
  res := public.hub_teacher_ops_import(acc_a, jsonb_build_object('version', 1, 'students', '[]'::jsonb));
  if (res ->> 'imported')::boolean or jsonb_array_length(res -> 'state' -> 'students') <> 2 then raise exception 'FALHA: import em conta com dados %', res; end if;

  -- 5) Apagar aluno (LGPD) apaga as cobranças dele
  perform public.hub_teacher_ops_delete_student(acc_a, st_a);
  if exists (select 1 from public.hub_teacher_charges where student_id = st_a) then raise exception 'FALHA: cobrança órfã'; end if;

  -- 6) Permissões: navegador não lê tabela; anon não chama RPC; foto enorme recusada
  if has_table_privilege('authenticated', 'public.hub_teacher_students', 'select')
     or has_table_privilege('authenticated', 'public.hub_teacher_charges', 'select')
     or has_function_privilege('anon', 'public.hub_teacher_ops_get(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.hub_teacher_ops_state(uuid)', 'execute') then
    raise exception 'FALHA: permissão aberta';
  end if;
  begin
    perform public.hub_teacher_ops_save_settings(acc_a, jsonb_build_object('profile', jsonb_build_object('photo', 'data:image/png;base64,' || repeat('A', 400001))));
    raise exception 'FALHA: foto enorme aceita';
  exception when sqlstate '23514' then null;
  end;

  -- 7) Endurecimento (Revisor): SVG recusado; BR Code gigante recusado; import com students/charges null
  begin
    perform public.hub_teacher_ops_save_settings(acc_a, jsonb_build_object('profile', jsonb_build_object('photo', 'data:image/svg+xml;base64,PHN2Zy8+')));
    raise exception 'FALHA: foto SVG aceita';
  exception when sqlstate '23514' then null;
  end;
  begin
    perform public.hub_teacher_ops_upsert_charges(acc_a, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'studentId', st_minor, 'month', '2027-02', 'amount', 280, 'dueDate', '2027-02-15', 'txid', 'X4', 'payload', '000201' || repeat('9', 100000) || '6304ABCD')));
    raise exception 'FALHA: BR Code gigante aceito';
  exception when sqlstate '22023' then null;
  end;
  update public.hub_accounts set metadata = coalesce(metadata, '{}'::jsonb) || '{"teacher_ops": true}'::jsonb where id = acc_c;
  perform pg_temp.as_user(u_c);
  res := public.hub_teacher_ops_import(acc_c, jsonb_build_object('version', 1, 'students', 'null'::jsonb, 'charges', 'null'::jsonb));
  if not (res ->> 'imported')::boolean then raise exception 'FALHA: import com null %', res; end if;

  raise notice 'OK: teacher-ops no servidor — 8 grupos de checagem passaram';
end
$t$;

rollback;
