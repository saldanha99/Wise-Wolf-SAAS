-- Instalação guiada, alunos e cobranças Pix do professor NO SERVIDOR
-- (antes ficavam no localStorage). Pedido do Vinícius, 30/11.
--
-- * Tudo por conta do Hub (hub_accounts), só o dono (OWNER ativo) lê e grava.
-- * Liga/desliga por conta: hub_accounts.metadata.teacher_ops = true.
--   Ligado só para o parceiro e a demo; o resto segue sem nada.
-- * O BR Code (Pix copia e cola) continua montado no front (pix.ts); aqui o
--   formato é validado (000201 … 6304 + CRC16) e aluno+mês é único.
-- * LGPD: só os campos do formulário; apagar o aluno apaga as cobranças dele.
-- Asaas, WhatsApp e job mensal ficam para depois. Só aditiva.

begin;

create table if not exists public.hub_teacher_settings (
  account_id uuid primary key references public.hub_accounts(id) on delete cascade,
  profile_name text not null default '' check (char_length(profile_name) <= 120),
  profile_photo text check (profile_photo is null or (char_length(profile_photo) <= 400000
    and (profile_photo ~ '^data:image/(png|jpeg|webp);base64,' or profile_photo like 'https://%'))),
  lesson_type text not null default '' check (lesson_type in ('', 'online', 'presencial', 'ambos')),
  payment_method text not null default '' check (payment_method in ('', 'pix', 'asaas')),
  pix_key_type text not null default 'email' check (pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random')),
  pix_key text not null default '' check (char_length(pix_key) <= 77),
  receiver_name text not null default '' check (char_length(receiver_name) <= 120),
  city text not null default '' check (char_length(city) <= 60),
  whatsapp_interest boolean not null default false,
  steps jsonb not null default '{}'::jsonb check (jsonb_typeof(steps) = 'object' and pg_column_size(steps) < 2048),
  setup_dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hub_teacher_students (
  id uuid primary key,
  account_id uuid not null references public.hub_accounts(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  whatsapp text not null default '' check (char_length(whatsapp) <= 30),
  email text not null default '' check (char_length(email) <= 160),
  is_minor boolean not null default false,
  guardian_name text not null default '' check (char_length(guardian_name) <= 120),
  guardian_whatsapp text not null default '' check (char_length(guardian_whatsapp) <= 30),
  level text not null default '' check (char_length(level) <= 20),
  objective text not null default '' check (char_length(objective) <= 300),
  monthly_fee numeric(10, 2) not null default 0 check (monthly_fee >= 0 and monthly_fee <= 100000),
  due_day integer not null default 10 check (due_day between 1 and 31),
  schedule text not null default '' check (char_length(schedule) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hub_teacher_students_account_idx on public.hub_teacher_students (account_id, created_at);

create table if not exists public.hub_teacher_charges (
  id uuid primary key,
  account_id uuid not null references public.hub_accounts(id) on delete cascade,
  student_id uuid not null references public.hub_teacher_students(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount numeric(10, 2) not null check (amount > 0 and amount <= 100000),
  due_date date not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'PAID')),
  paid_at timestamptz,
  txid text not null check (txid ~ '^[A-Za-z0-9*]{1,25}$'),
  payload text not null check (char_length(payload) <= 512 and payload ~ '^000201.*6304[0-9A-F]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, month)
);
create index if not exists hub_teacher_charges_account_idx on public.hub_teacher_charges (account_id, month);

alter table public.hub_teacher_settings enable row level security;
alter table public.hub_teacher_students enable row level security;
alter table public.hub_teacher_charges enable row level security;
revoke all on public.hub_teacher_settings, public.hub_teacher_students, public.hub_teacher_charges from anon, authenticated;

-- CRC16-CCITT (0x1021, início 0xFFFF), o mesmo do BR Code / pix.ts.
create or replace function private.hub_pix_crc16(p text)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  crc integer := 65535;
  b bytea := convert_to(p, 'UTF8');
  i integer;
  j integer;
begin
  for i in 0 .. length(b) - 1 loop
    crc := crc # (get_byte(b, i) << 8);
    for j in 1 .. 8 loop
      if (crc & 32768) <> 0 then
        crc := ((crc << 1) # 4129) & 65535;
      else
        crc := (crc << 1) & 65535;
      end if;
    end loop;
  end loop;
  return upper(lpad(to_hex(crc), 4, '0'));
end;
$$;

-- Dono ativo da conta? Devolve se o teacher-ops está ligado. Senão, erro.
create or replace function private.hub_teacher_ops_owner(p_account_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_meta jsonb;
begin
  if auth.uid() is null then
    raise exception 'auth_required' using errcode = '42501';
  end if;
  select a.metadata into v_meta
    from public.hub_accounts a
    join public.hub_memberships m on m.account_id = a.id
   where a.id = p_account_id
     and a.status = 'ACTIVE'
     and m.user_id = auth.uid()
     and m.membership_role = 'OWNER'
     and m.status = 'ACTIVE';
  if not found then
    raise exception 'account_forbidden' using errcode = '42501';
  end if;
  return coalesce(v_meta ->> 'teacher_ops', 'false') = 'true';
end;
$$;

create or replace function private.hub_teacher_ops_require(p_account_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not private.hub_teacher_ops_owner(p_account_id) then
    raise exception 'teacher_ops_disabled' using errcode = '42501';
  end if;
end;
$$;

-- Estado no formato v1 do front.
create or replace function private.hub_teacher_ops_state(p_account_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'version', 1,
    'profile', jsonb_build_object(
      'name', coalesce(s.profile_name, a.name, ''),
      'photo', s.profile_photo,
      'lessonType', coalesce(s.lesson_type, '')),
    'payment', jsonb_build_object(
      'method', coalesce(s.payment_method, ''),
      'keyType', coalesce(s.pix_key_type, 'email'),
      'key', coalesce(s.pix_key, ''),
      'receiverName', coalesce(s.receiver_name, ''),
      'city', coalesce(s.city, '')),
    'whatsappInterest', coalesce(s.whatsapp_interest, false),
    'steps', jsonb_build_object('profile', false, 'students', false, 'payment', false, 'whatsapp', false, 'done', false)
             || coalesce(s.steps, '{}'::jsonb),
    'setupDismissed', coalesce(s.setup_dismissed, false),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', st.id, 'name', st.name, 'whatsapp', st.whatsapp, 'email', st.email, 'isMinor', st.is_minor,
        'guardianName', st.guardian_name, 'guardianWhatsapp', st.guardian_whatsapp, 'level', st.level,
        'objective', st.objective, 'monthlyFee', st.monthly_fee::float8, 'dueDay', st.due_day,
        'schedule', st.schedule, 'createdAt', st.created_at) order by st.created_at, st.id)
      from public.hub_teacher_students st where st.account_id = a.id), '[]'::jsonb),
    'charges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'studentId', c.student_id, 'month', c.month, 'amount', c.amount::float8,
        'dueDate', to_char(c.due_date, 'YYYY-MM-DD'), 'status', c.status, 'paidAt', c.paid_at,
        'txid', c.txid, 'payload', c.payload) order by c.month, c.due_date, c.id)
      from public.hub_teacher_charges c where c.account_id = a.id), '[]'::jsonb)
  )
  from public.hub_accounts a
  left join public.hub_teacher_settings s on s.account_id = a.id
  where a.id = p_account_id;
$$;

create or replace function public.hub_teacher_ops_get(p_account_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_enabled boolean := private.hub_teacher_ops_owner(p_account_id);
begin
  if not v_enabled then
    return jsonb_build_object('enabled', false);
  end if;
  return jsonb_build_object('enabled', true, 'state', private.hub_teacher_ops_state(p_account_id));
end;
$$;

-- Configurações (perfil, recebimento, passos).
create or replace function private.hub_teacher_ops_write_settings(p_account_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_photo text := nullif(p #>> '{profile,photo}', '');
begin
  insert into public.hub_teacher_settings as t (
    account_id, profile_name, profile_photo, lesson_type, payment_method, pix_key_type, pix_key,
    receiver_name, city, whatsapp_interest, steps, setup_dismissed, updated_at
  ) values (
    p_account_id,
    coalesce(p #>> '{profile,name}', ''),
    v_photo,
    coalesce(p #>> '{profile,lessonType}', ''),
    coalesce(p #>> '{payment,method}', ''),
    coalesce(nullif(p #>> '{payment,keyType}', ''), 'email'),
    coalesce(p #>> '{payment,key}', ''),
    coalesce(p #>> '{payment,receiverName}', ''),
    coalesce(p #>> '{payment,city}', ''),
    coalesce((p ->> 'whatsappInterest')::boolean, false),
    coalesce((select jsonb_object_agg(k, to_jsonb(coalesce((p -> 'steps' ->> k)::boolean, false)))
                from unnest(array['profile', 'students', 'payment', 'whatsapp', 'done']) k
               where p -> 'steps' ? k), '{}'::jsonb),
    coalesce((p ->> 'setupDismissed')::boolean, false),
    now()
  )
  on conflict (account_id) do update set
    profile_name = excluded.profile_name,
    profile_photo = excluded.profile_photo,
    lesson_type = excluded.lesson_type,
    payment_method = excluded.payment_method,
    pix_key_type = excluded.pix_key_type,
    pix_key = excluded.pix_key,
    receiver_name = excluded.receiver_name,
    city = excluded.city,
    whatsapp_interest = excluded.whatsapp_interest,
    steps = excluded.steps,
    setup_dismissed = excluded.setup_dismissed,
    updated_at = now();
end;
$$;

create or replace function public.hub_teacher_ops_save_settings(p_account_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform private.hub_teacher_ops_require(p_account_id);
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_settings' using errcode = '22023';
  end if;
  perform private.hub_teacher_ops_write_settings(p_account_id, p);
  return private.hub_teacher_ops_state(p_account_id);
end;
$$;

-- Aluno (id gerado no front).
create or replace function private.hub_teacher_ops_write_student(p_account_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_saved uuid;
begin
  if v_id is null then
    raise exception 'invalid_student' using errcode = '22023';
  end if;
  insert into public.hub_teacher_students as t (
    id, account_id, name, whatsapp, email, is_minor, guardian_name, guardian_whatsapp, level,
    objective, monthly_fee, due_day, schedule, created_at, updated_at
  ) values (
    v_id, p_account_id, btrim(coalesce(p ->> 'name', '')), coalesce(p ->> 'whatsapp', ''),
    coalesce(p ->> 'email', ''), coalesce((p ->> 'isMinor')::boolean, false),
    coalesce(p ->> 'guardianName', ''), coalesce(p ->> 'guardianWhatsapp', ''), coalesce(p ->> 'level', ''),
    coalesce(p ->> 'objective', ''), coalesce((p ->> 'monthlyFee')::numeric, 0),
    coalesce((p ->> 'dueDay')::integer, 10), coalesce(p ->> 'schedule', ''),
    coalesce((p ->> 'createdAt')::timestamptz, now()), now()
  )
  on conflict (id) do update set
    name = excluded.name, whatsapp = excluded.whatsapp, email = excluded.email, is_minor = excluded.is_minor,
    guardian_name = excluded.guardian_name, guardian_whatsapp = excluded.guardian_whatsapp,
    level = excluded.level, objective = excluded.objective, monthly_fee = excluded.monthly_fee,
    due_day = excluded.due_day, schedule = excluded.schedule, updated_at = now()
  where t.account_id = p_account_id
  returning t.id into v_saved;
  if v_saved is null then
    raise exception 'student_not_found' using errcode = '42501'; -- id de outra conta
  end if;
  return v_saved;
end;
$$;

create or replace function public.hub_teacher_ops_upsert_student(p_account_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
begin
  perform private.hub_teacher_ops_require(p_account_id);
  v_id := private.hub_teacher_ops_write_student(p_account_id, p);
  return (select s from jsonb_array_elements(private.hub_teacher_ops_state(p_account_id) -> 'students') s
           where s ->> 'id' = v_id::text);
end;
$$;

create or replace function public.hub_teacher_ops_delete_student(p_account_id uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform private.hub_teacher_ops_require(p_account_id);
  delete from public.hub_teacher_students where id = p_id and account_id = p_account_id;
  return jsonb_build_object('deleted', found);
end;
$$;

-- Cobranças: validadas (BR Code com CRC certo, aluno da mesma conta).
create or replace function private.hub_teacher_ops_write_charge(p_account_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_payload text := coalesce(p ->> 'payload', '');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'PENDING');
begin
  if not exists (select 1 from public.hub_teacher_students st
                  where st.id = (p ->> 'studentId')::uuid and st.account_id = p_account_id) then
    raise exception 'student_not_found' using errcode = '42501';
  end if;
  if char_length(v_payload) > 512
     or v_payload !~ '^000201.*6304[0-9A-F]{4}$'
     or private.hub_pix_crc16(left(v_payload, length(v_payload) - 4)) <> right(v_payload, 4) then
    raise exception 'invalid_pix_payload' using errcode = '22023';
  end if;
  insert into public.hub_teacher_charges as t (
    id, account_id, student_id, month, amount, due_date, status, paid_at, txid, payload
  ) values (
    (p ->> 'id')::uuid, p_account_id, (p ->> 'studentId')::uuid, p ->> 'month',
    (p ->> 'amount')::numeric, (p ->> 'dueDate')::date, v_status,
    case when v_status = 'PAID' then coalesce((p ->> 'paidAt')::timestamptz, now()) end,
    p ->> 'txid', v_payload
  )
  on conflict do nothing; -- id repetido ou aluno+mês já cobrado: mantém o que existe
end;
$$;

create or replace function public.hub_teacher_ops_upsert_charges(p_account_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  c jsonb;
begin
  perform private.hub_teacher_ops_require(p_account_id);
  if p is null or jsonb_typeof(p) <> 'array' then
    raise exception 'invalid_charges' using errcode = '22023';
  end if;
  if jsonb_array_length(p) > 500 then
    raise exception 'too_many_charges' using errcode = '22023';
  end if;
  for c in select * from jsonb_array_elements(p) loop
    perform private.hub_teacher_ops_write_charge(p_account_id, c);
  end loop;
  return private.hub_teacher_ops_state(p_account_id) -> 'charges';
end;
$$;

create or replace function public.hub_teacher_ops_set_charge_status(p_account_id uuid, p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform private.hub_teacher_ops_require(p_account_id);
  if p_status not in ('PENDING', 'PAID') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.hub_teacher_charges
     set status = p_status,
         paid_at = case when p_status = 'PAID' then coalesce(paid_at, now()) end,
         updated_at = now()
   where id = p_id and account_id = p_account_id;
  if not found then
    raise exception 'charge_not_found' using errcode = '42501';
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;

-- Migração única do localStorage: só com o servidor vazio para a conta.
create or replace function public.hub_teacher_ops_import(p_account_id uuid, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  s jsonb;
  c jsonb;
begin
  perform private.hub_teacher_ops_require(p_account_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hub-teacher-ops-import:' || p_account_id::text, 0));
  if exists (select 1 from public.hub_teacher_settings where account_id = p_account_id)
     or exists (select 1 from public.hub_teacher_students where account_id = p_account_id)
     or p_state is null or jsonb_typeof(p_state) <> 'object' or (p_state ->> 'version') is distinct from '1'
  then
    return jsonb_build_object('imported', false, 'state', private.hub_teacher_ops_state(p_account_id));
  end if;
  if jsonb_array_length((case when jsonb_typeof(p_state -> 'students') = 'array' then p_state -> 'students' else '[]'::jsonb end)) > 500
     or jsonb_array_length((case when jsonb_typeof(p_state -> 'charges') = 'array' then p_state -> 'charges' else '[]'::jsonb end)) > 2000 then
    raise exception 'import_too_large' using errcode = '22023';
  end if;
  perform private.hub_teacher_ops_write_settings(p_account_id, p_state);
  for s in select * from jsonb_array_elements((case when jsonb_typeof(p_state -> 'students') = 'array' then p_state -> 'students' else '[]'::jsonb end)) loop
    perform private.hub_teacher_ops_write_student(p_account_id, s);
  end loop;
  for c in select * from jsonb_array_elements((case when jsonb_typeof(p_state -> 'charges') = 'array' then p_state -> 'charges' else '[]'::jsonb end)) loop
    perform private.hub_teacher_ops_write_charge(p_account_id, c);
  end loop;
  return jsonb_build_object('imported', true, 'state', private.hub_teacher_ops_state(p_account_id));
end;
$$;

-- Permissões: só as RPCs públicas, só para quem está logado.
do $grants$
declare f text;
begin
  foreach f in array array[
    'public.hub_teacher_ops_get(uuid)',
    'public.hub_teacher_ops_save_settings(uuid, jsonb)',
    'public.hub_teacher_ops_upsert_student(uuid, jsonb)',
    'public.hub_teacher_ops_delete_student(uuid, uuid)',
    'public.hub_teacher_ops_upsert_charges(uuid, jsonb)',
    'public.hub_teacher_ops_set_charge_status(uuid, uuid, text)',
    'public.hub_teacher_ops_import(uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'private.hub_pix_crc16(text)',
    'private.hub_teacher_ops_owner(uuid)',
    'private.hub_teacher_ops_require(uuid)',
    'private.hub_teacher_ops_state(uuid)',
    'private.hub_teacher_ops_write_settings(uuid, jsonb)',
    'private.hub_teacher_ops_write_student(uuid, jsonb)',
    'private.hub_teacher_ops_write_charge(uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$grants$;

commit;

-- Rollback (manual): apaga só o que esta migration criou.
-- begin;
-- drop function if exists public.hub_teacher_ops_import(uuid, jsonb), public.hub_teacher_ops_set_charge_status(uuid, uuid, text),
--   public.hub_teacher_ops_upsert_charges(uuid, jsonb), public.hub_teacher_ops_delete_student(uuid, uuid),
--   public.hub_teacher_ops_upsert_student(uuid, jsonb), public.hub_teacher_ops_save_settings(uuid, jsonb),
--   public.hub_teacher_ops_get(uuid), private.hub_teacher_ops_write_charge(uuid, jsonb),
--   private.hub_teacher_ops_write_student(uuid, jsonb), private.hub_teacher_ops_write_settings(uuid, jsonb),
--   private.hub_teacher_ops_state(uuid), private.hub_teacher_ops_require(uuid), private.hub_teacher_ops_owner(uuid),
--   private.hub_pix_crc16(text);
-- drop table if exists public.hub_teacher_charges, public.hub_teacher_students, public.hub_teacher_settings;
-- commit;
