-- Contrato completo para o aluno antigo (07/11/2026).
--
-- Quem foi matriculado à mão nunca assinou contrato no sistema
-- (contract_accepted = false), e a única porta de assinatura era a página de
-- matrícula. Daqui em diante a direção gera o contrato na ficha e o aluno (ou o
-- responsável) assina por um link pessoal, sem cobrança nem mudança de plano.
--
-- O que o link assina:
--   * o texto que a escola oferece hoje (tenant_contract_terms), sem texto novo;
--   * mensalidade, vencimento e aulas por semana do CADASTRO, congelados na
--     emissão. Mudar valor é a troca de plano, não este fluxo: o contrato não
--     pode dizer um valor enquanto a escola cobra outro;
--   * prazo (1, 6 ou 12 meses) e início escolhidos pela direção. Quem pagou
--     adiantado só tem contrato a partir do fim do período pago, porque a
--     Cláusula 3 só descreve parcelas mensais.
--
-- O link não mostra CPF, endereço, e-mail nem telefone: chega só a parte
-- mascarada. Só o hash do link fica guardado. Dados completos do contrato
-- assinado aparecem em "Meu contrato" (com login) e em Contratos (direção).
--
-- A assinatura grava, numa transação só: o aceite no perfil, a versão em
-- contract_terms_acceptances, a cópia do que foi assinado em
-- tenant_contract_records e o aviso à direção. Aluno antigo não recebe as
-- boas-vindas da matrícula: o gatilho handle_contract_signed_hook respeita
-- app.enrollment_claim = '1'.
--
-- Sem FK para profiles, auth.users ou tenants de propósito: criar FK seguraria
-- esses registros durante toda a transação do release (~20 min).
--
-- Re-executável: if not exists, drop ... if exists, create or replace. Sem
-- begin/commit.

-- ---------------------------------------------------------------------------
-- 1. O aceite conhece a nova origem
-- ---------------------------------------------------------------------------
alter table public.contract_terms_acceptances
  drop constraint if exists contract_terms_acceptances_source_check;
alter table public.contract_terms_acceptances
  add constraint contract_terms_acceptances_source_check check (
    source in ('ENROLLMENT_OFFER', 'TEACHER_INVITE', 'TEACHER_CONTRACT_ACCEPT', 'STUDENT_CONTRACT_LINK')
  );
alter table public.contract_terms_acceptances
  drop constraint if exists contract_terms_acceptances_source_shape;
alter table public.contract_terms_acceptances
  add constraint contract_terms_acceptances_source_shape check (
    (source = 'ENROLLMENT_OFFER' and contract_kind = 'STUDENT' and source_id is not null)
    or (source = 'TEACHER_INVITE' and contract_kind = 'TEACHER' and source_id is not null)
    or (source = 'TEACHER_CONTRACT_ACCEPT' and contract_kind = 'TEACHER' and source_id is null)
    or (source = 'STUDENT_CONTRACT_LINK' and contract_kind = 'STUDENT' and source_id is not null)
  );

-- ---------------------------------------------------------------------------
-- 2. O contrato emitido pela direção
-- ---------------------------------------------------------------------------
create table if not exists private.student_contract_offers (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  student_id uuid not null,
  request_id uuid not null unique,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'PENDING_SIGNATURE'
    check (status in ('PENDING_SIGNATURE', 'SIGNED', 'CANCELLED')),
  term_months smallint not null check (term_months in (1, 6, 12)),
  monthly_fee numeric(12, 2) not null check (monthly_fee > 0),
  classes_per_week smallint not null check (classes_per_week between 1 and 30),
  due_day smallint not null check (due_day between 1 and 31),
  contract_start date not null,
  contract_end date not null,
  terms_version integer not null,
  expires_at timestamptz not null,
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  opened_at timestamptz,
  signed_at timestamptz,
  signature_name text,
  signature_ip text,
  signature_user_agent text,
  signed_as_guardian boolean,
  closed_at timestamptz,
  closed_by uuid,
  closed_reason text,
  constraint student_contract_offers_period check (contract_end > contract_start),
  constraint student_contract_offers_signed_shape check (
    (status = 'SIGNED') = (signed_at is not null)
    and (status <> 'SIGNED' or nullif(btrim(coalesce(signature_name, '')), '') is not null)
  ),
  constraint student_contract_offers_closed_shape check (
    (status = 'CANCELLED') = (closed_at is not null)
  )
);

create unique index if not exists student_contract_offers_one_pending
  on private.student_contract_offers (student_id)
  where status = 'PENDING_SIGNATURE';
create index if not exists student_contract_offers_tenant_student_idx
  on private.student_contract_offers (tenant_id, student_id, created_at desc);

alter table private.student_contract_offers owner to postgres;
alter table private.student_contract_offers enable row level security;
revoke all on table private.student_contract_offers from public, anon, authenticated, service_role;

comment on table private.student_contract_offers is
  'Contrato completo emitido pela direção para aluno sem contrato no sistema. O aceite real fica em profiles, contract_terms_acceptances e tenant_contract_records.';

-- ---------------------------------------------------------------------------
-- 3. Auxiliares
-- ---------------------------------------------------------------------------
-- Quem é o CONTRATANTE. Dependente, menor ou turma KIDS: o responsável.
create or replace function private.student_contract_party(p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.profiles;
  g public.profiles;
  v_today date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
  v_guardian boolean;
  v_clean_full text;
begin
  select * into p from public.profiles where id = p_student and role = 'STUDENT';
  if p.id is null then return null; end if;
  if p.guardian_id is not null and p.guardian_id <> p.id then
    select * into g from public.profiles where id = p.guardian_id and tenant_id = p.tenant_id;
  end if;
  v_guardian := coalesce(p.is_kids, false)
    or p.guardian_id is not null
    or nullif(btrim(coalesce(p.guardian_cpf, '')), '') is not null
    or nullif(btrim(coalesce(p.guardian_name, '')), '') is not null
    or (p.birth_date is not null and p.birth_date > (v_today - interval '18 years')::date);
  v_clean_full := regexp_replace(btrim(coalesce(p.full_name, '')), '\s+', ' ', 'g');
  return jsonb_build_object(
    'signed_as_guardian', v_guardian,
    'student_name', v_clean_full,
    'name', case when v_guardian
      then regexp_replace(btrim(coalesce(nullif(btrim(coalesce(p.guardian_name, '')), ''), g.full_name, '')), '\s+', ' ', 'g')
      else v_clean_full end,
    'cpf', regexp_replace(coalesce(case when v_guardian
      then coalesce(nullif(btrim(coalesce(p.guardian_cpf, '')), ''), g.cpf) else p.cpf end, ''), '\D', '', 'g'),
    'email', btrim(coalesce(case when v_guardian
      then coalesce(nullif(btrim(coalesce(p.guardian_email, '')), ''), g.email) else p.email end, '')),
    'phone', case when v_guardian
      then coalesce(private.lesson_recording_guardian_phone(p.id),
                    private.whatsapp_digits(coalesce(nullif(btrim(coalesce(p.guardian_phone, '')), ''), g.phone)))
      else private.whatsapp_digits(p.phone) end,
    'address', nullif(btrim(coalesce(p.address, '')), ''),
    'address_number', nullif(btrim(coalesce(p.address_number, '')), ''),
    'postal_code', nullif(regexp_replace(coalesce(p.postal_code, ''), '\D', '', 'g'), '')
  );
end;
$$;
alter function private.student_contract_party(uuid) owner to postgres;
revoke all on function private.student_contract_party(uuid) from public, anon, authenticated, service_role;

-- Aulas fixas de 30 min na semana: é o que o contrato chama de frequência.
create or replace function private.student_contract_weekly_lessons(p_student uuid, p_tenant text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.bookings b
   where b.student_id = p_student and b.tenant_id = p_tenant
     and upper(coalesce(b.status, '')) = 'SCHEDULED' and b.date is null;
$$;
alter function private.student_contract_weekly_lessons(uuid, text) owner to postgres;
revoke all on function private.student_contract_weekly_lessons(uuid, text) from public, anon, authenticated, service_role;

-- O que impede emitir ou assinar. public.is_student_notifiable não serve aqui:
-- ela responde "não" para quem chama sem login, e a assinatura é por link.
create or replace function private.student_contract_blockers(p_student uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.profiles;
  v_party jsonb;
  v_blockers text[] := '{}';
  v_guardian boolean;
begin
  select * into p from public.profiles where id = p_student and role = 'STUDENT';
  if p.id is null then return array['aluno_nao_encontrado']; end if;
  v_party := private.student_contract_party(p_student);
  v_guardian := (v_party ->> 'signed_as_guardian')::boolean;

  if coalesce(p.contract_accepted, false) then v_blockers := array_append(v_blockers, 'contrato_ja_assinado'); end if;
  if lower(btrim(coalesce(p.lifecycle_status, ''))) <> 'active'
     or lower(btrim(coalesce(p.status, 'Ativo'))) in ('inativo', 'inactive', 'arquivado', 'cancelado', 'trancado', 'suspenso', 'suspended', 'pausado')
     or upper(btrim(coalesce(p.status_financial, 'ACTIVE'))) in ('ARCHIVED', 'SUSPENDED')
     or exists (select 1 from public.student_offboarding_operations operation
       where operation.student_id = p.id and operation.tenant_id = p.tenant_id
         and operation.target_lifecycle_status in ('suspended', 'offboarded')
         and operation.status not in ('COMPLETED', 'ABORTED')) then
    v_blockers := array_append(v_blockers, 'aluno_inativo');
  end if;
  if coalesce(p.monthly_fee, 0) <= 0 then v_blockers := array_append(v_blockers, 'sem_mensalidade'); end if;
  if p.due_day is null or p.due_day not between 1 and 31 then v_blockers := array_append(v_blockers, 'sem_vencimento'); end if;
  if private.student_contract_weekly_lessons(p.id, p.tenant_id) = 0 then v_blockers := array_append(v_blockers, 'sem_agenda'); end if;
  if v_party ->> 'address' is null then v_blockers := array_append(v_blockers, 'sem_endereco'); end if;
  if length(split_part(v_party ->> 'name', ' ', 2)) = 0 then
    v_blockers := array_append(v_blockers, (case when v_guardian then 'responsavel_sem_nome' else 'sem_nome' end));
  end if;
  if (v_party ->> 'cpf') !~ '^[0-9]{11}$' then
    v_blockers := array_append(v_blockers, (case when v_guardian then 'responsavel_sem_cpf' else 'sem_cpf' end));
  end if;
  if private.lesson_recording_portal_url(p.tenant_id) is null then
    v_blockers := array_append(v_blockers, 'escola_sem_portal');
  end if;
  return v_blockers;
end;
$$;
alter function private.student_contract_blockers(uuid) owner to postgres;
revoke all on function private.student_contract_blockers(uuid) from public, anon, authenticated, service_role;

create or replace function private.student_contract_plan_name(p_term integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_term when 12 then 'Plano Anual' when 6 then 'Plano Semestral' else 'Plano Mensal' end;
$$;
alter function private.student_contract_plan_name(integer) owner to postgres;
revoke all on function private.student_contract_plan_name(integer) from public, anon, authenticated, service_role;

-- Primeiro dia possível do contrato: hoje, ou o fim do período já pago.
create or replace function private.student_contract_min_start(p_paid_through date)
returns date
language sql
stable
set search_path = ''
as $$
  select greatest((clock_timestamp() at time zone 'America/Sao_Paulo')::date, coalesce(p_paid_through, '-infinity'::date));
$$;
alter function private.student_contract_min_start(date) owner to postgres;
revoke all on function private.student_contract_min_start(date) from public, anon, authenticated, service_role;

create or replace function private.student_contract_offer_json(o private.student_contract_offers)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id, 'status', o.status, 'term_months', o.term_months,
    'monthly_fee', o.monthly_fee, 'classes_per_week', o.classes_per_week, 'due_day', o.due_day,
    'contract_start', o.contract_start, 'contract_end', o.contract_end,
    'expires_at', o.expires_at, 'created_at', o.created_at, 'opened_at', o.opened_at,
    'signed_at', o.signed_at,
    'expired', (o.status = 'PENDING_SIGNATURE' and o.expires_at < clock_timestamp()),
    'notice_status', (select n.status from public.notification_queue n
      where n.tenant_id = o.tenant_id and n.idempotency_key = 'student-contract-link:' || o.id::text));
$$;
alter function private.student_contract_offer_json(private.student_contract_offers) owner to postgres;
revoke all on function private.student_contract_offer_json(private.student_contract_offers) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. A direção: ler, emitir, cancelar, listar
-- ---------------------------------------------------------------------------
create or replace function public.get_student_contract_context(p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.profiles;
  o private.student_contract_offers;
  v_party jsonb;
  v_min date;
begin
  select * into p from public.profiles where id = p_student and role = 'STUDENT';
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'aluno_nao_encontrado'); end if;
  if not private.prepayment_caller_can_write(p.tenant_id) then
    return jsonb_build_object('ok', false, 'error', 'sem_permissao');
  end if;
  v_party := private.student_contract_party(p_student);
  v_min := private.student_contract_min_start(p.paid_through);
  select * into o from private.student_contract_offers
   where student_id = p.id and tenant_id = p.tenant_id and status <> 'CANCELLED'
   order by created_at desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object(
      'id', p.id,
      'full_name', v_party ->> 'student_name',
      'contract_accepted', coalesce(p.contract_accepted, false),
      'monthly_fee', p.monthly_fee,
      'due_day', p.due_day,
      'weekly_lessons', private.student_contract_weekly_lessons(p.id, p.tenant_id),
      'paid_through', p.paid_through),
    'signer', jsonb_build_object(
      'signed_as_guardian', (v_party ->> 'signed_as_guardian')::boolean,
      'name', v_party ->> 'name',
      'phone_last4', right(v_party ->> 'phone', 4)),
    'needs_address', jsonb_build_object(
      'postal_code', v_party ->> 'postal_code' is null,
      'address_number', v_party ->> 'address_number' is null),
    'blockers', to_jsonb(private.student_contract_blockers(p.id)),
    'start', jsonb_build_object('min', v_min, 'max', v_min + 60, 'prepaid', coalesce(p.paid_through > (clock_timestamp() at time zone 'America/Sao_Paulo')::date, false)),
    'terms_version', private.contract_terms_offered_version(p.tenant_id, 'STUDENT'),
    'offer', case when o.id is null then null else private.student_contract_offer_json(o) end);
end;
$$;
alter function public.get_student_contract_context(uuid) owner to postgres;
revoke all on function public.get_student_contract_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_student_contract_context(uuid) to authenticated, service_role;

create or replace function public.create_student_contract_offer(
  p_student uuid,
  p_term_months integer,
  p_contract_start date,
  p_send_link boolean,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.profiles;
  o private.student_contract_offers;
  v_actor uuid := (select auth.uid());
  v_party jsonb;
  v_blockers text[];
  v_min date;
  v_token text;
  v_portal text;
  v_link text;
  v_school text;
  v_phone text;
  v_first text;
  v_message text;
  v_queued boolean := false;
begin
  select * into p from public.profiles where id = p_student and role = 'STUDENT' for update;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'aluno_nao_encontrado'); end if;
  if not private.prepayment_caller_can_write(p.tenant_id) then
    return jsonb_build_object('ok', false, 'error', 'sem_permissao');
  end if;
  if p_request_id is null then return jsonb_build_object('ok', false, 'error', 'pedido_invalido'); end if;

  -- Clique repetido não troca o link nem manda outra mensagem.
  select * into o from private.student_contract_offers where request_id = p_request_id;
  if o.id is not null then
    if o.student_id <> p.id then return jsonb_build_object('ok', false, 'error', 'pedido_invalido'); end if;
    return jsonb_build_object('ok', true, 'already', true, 'offer', private.student_contract_offer_json(o));
  end if;

  v_blockers := private.student_contract_blockers(p.id);
  if cardinality(v_blockers) > 0 then
    return jsonb_build_object('ok', false, 'error', v_blockers[1], 'blockers', to_jsonb(v_blockers));
  end if;
  if coalesce(p_term_months, 0) not in (1, 6, 12) then
    return jsonb_build_object('ok', false, 'error', 'prazo_invalido');
  end if;
  v_min := private.student_contract_min_start(p.paid_through);
  if p_contract_start is null or p_contract_start < v_min then
    return jsonb_build_object('ok', false, 'error', 'inicio_antes_do_permitido', 'min', v_min);
  end if;
  if p_contract_start > v_min + 60 then
    return jsonb_build_object('ok', false, 'error', 'inicio_muito_distante', 'max', v_min + 60);
  end if;

  v_party := private.student_contract_party(p.id);
  v_portal := private.lesson_recording_portal_url(p.tenant_id);

  -- O link antigo deixa de valer antes de nascer o novo.
  update private.student_contract_offers
     set status = 'CANCELLED', closed_at = clock_timestamp(), closed_by = v_actor,
         closed_reason = 'Substituído por um link novo'
   where student_id = p.id and status = 'PENDING_SIGNATURE';

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.student_contract_offers(
    tenant_id, student_id, request_id, token_hash, term_months, monthly_fee, classes_per_week,
    due_day, contract_start, contract_end, terms_version, expires_at, created_by)
  values (
    p.tenant_id, p.id, p_request_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_term_months,
    p.monthly_fee, private.student_contract_weekly_lessons(p.id, p.tenant_id), p.due_day,
    p_contract_start, (p_contract_start + make_interval(months => p_term_months))::date,
    private.contract_terms_offered_version(p.tenant_id, 'STUDENT'),
    clock_timestamp() + interval '14 days',
    coalesce(v_actor, '00000000-0000-0000-0000-000000000000'::uuid))
  returning * into o;

  v_link := v_portal || '/assinar-contrato?token=' || v_token;
  v_phone := v_party ->> 'phone';
  if coalesce(p_send_link, false) and v_phone is not null
     and not coalesce(p.is_test_account, false) and p.test_fixture_key is null then
    select coalesce(nullif(btrim(t.school_info ->> 'name'), ''), t.name) into v_school
      from public.tenants t where t.id = p.tenant_id;
    v_first := split_part(v_party ->> 'name', ' ', 1);
    v_message := format(
      E'Oi, %s! Aqui é da %s.\n\nEstamos colocando no sistema os contratos de quem já estuda com a gente, e %s ainda não está lá. A mensalidade, o vencimento e as aulas continuam como estão.\n\nO contrato é de %s, a partir de %s. Toque no link, leia com calma e assine:\n%s\n\nO link vale até %s. Qualquer dúvida, é só responder aqui.',
      v_first, v_school,
      case when (v_party ->> 'signed_as_guardian')::boolean
        then 'o de ' || split_part(v_party ->> 'student_name', ' ', 1) else 'o seu' end,
      case when p_term_months = 1 then '1 mês' else p_term_months || ' meses' end,
      to_char(p_contract_start, 'DD/MM/YYYY'), v_link,
      to_char(o.expires_at at time zone 'America/Sao_Paulo', 'DD/MM'));
    insert into public.notification_queue(tenant_id, student_id, student_name, student_phone, message_body,
      scheduled_for, status, source_id, source_type, notification_kind, idempotency_key)
    values (p.tenant_id, p.id, v_party ->> 'student_name', v_phone, v_message,
      now(), 'pending', o.id, 'MANAGEMENT_NOTICE', 'MANAGEMENT_NOTICE', 'student-contract-link:' || o.id::text)
    on conflict (tenant_id, idempotency_key) where idempotency_key is not null do nothing;
    v_queued := found;
  end if;

  return jsonb_build_object('ok', true, 'already', false, 'link', v_link, 'queued', v_queued,
    'phone_last4', right(v_phone, 4), 'offer', private.student_contract_offer_json(o));
end;
$$;
alter function public.create_student_contract_offer(uuid, integer, date, boolean, uuid) owner to postgres;
revoke all on function public.create_student_contract_offer(uuid, integer, date, boolean, uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_student_contract_offer(uuid, integer, date, boolean, uuid) to authenticated, service_role;

create or replace function public.cancel_student_contract_offer(p_offer uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o private.student_contract_offers;
begin
  select * into o from private.student_contract_offers where id = p_offer for update;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'contrato_nao_encontrado'); end if;
  if not private.prepayment_caller_can_write(o.tenant_id) then
    return jsonb_build_object('ok', false, 'error', 'sem_permissao');
  end if;
  if o.status <> 'PENDING_SIGNATURE' then
    return jsonb_build_object('ok', false, 'error', 'contrato_nao_esta_pendente');
  end if;
  update private.student_contract_offers
     set status = 'CANCELLED', closed_at = clock_timestamp(), closed_by = (select auth.uid()),
         closed_reason = left(coalesce(nullif(btrim(p_reason), ''), 'Cancelado pela direção'), 300)
   where id = o.id;
  return jsonb_build_object('ok', true);
end;
$$;
alter function public.cancel_student_contract_offer(uuid, text) owner to postgres;
revoke all on function public.cancel_student_contract_offer(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.cancel_student_contract_offer(uuid, text) to authenticated, service_role;

-- Quem estuda hoje (agenda fixa viva) e não tem contrato no sistema.
create or replace function public.list_students_without_contract(p_tenant text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant text := coalesce(p_tenant, public._my_tenant_id());
begin
  if not private.prepayment_caller_can_write(v_tenant) then
    return jsonb_build_object('ok', false, 'error', 'sem_permissao');
  end if;
  return jsonb_build_object('ok', true, 'students', coalesce((
    select jsonb_agg(row_data order by row_data ->> 'full_name')
    from (
      select jsonb_build_object(
        'id', p.id,
        'full_name', regexp_replace(btrim(coalesce(p.full_name, '')), '\s+', ' ', 'g'),
        'blockers', to_jsonb(private.student_contract_blockers(p.id)),
        'offer', (select private.student_contract_offer_json(o) from private.student_contract_offers o
          where o.student_id = p.id and o.tenant_id = p.tenant_id and o.status = 'PENDING_SIGNATURE' limit 1)
      ) as row_data
      from public.profiles p
      where p.tenant_id = v_tenant and p.role = 'STUDENT'
        and not coalesce(p.contract_accepted, false)
        and not coalesce(p.is_test_account, false) and p.test_fixture_key is null
        and lower(btrim(coalesce(p.lifecycle_status, ''))) = 'active'
        and lower(btrim(coalesce(p.status, 'Ativo'))) not in ('inativo', 'inactive', 'arquivado', 'cancelado', 'trancado', 'suspenso', 'suspended', 'pausado')
        and upper(btrim(coalesce(p.status_financial, 'ACTIVE'))) not in ('ARCHIVED', 'SUSPENDED')
        and private.student_contract_weekly_lessons(p.id, p.tenant_id) > 0
    ) listed), '[]'::jsonb));
end;
$$;
alter function public.list_students_without_contract(text) owner to postgres;
revoke all on function public.list_students_without_contract(text) from public, anon, authenticated, service_role;
grant execute on function public.list_students_without_contract(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. O link: o que a página pode ver e a assinatura
-- ---------------------------------------------------------------------------
-- Só a edge tenant-legal-assets chama (ela soma a identidade da escola com a
-- assinatura temporária). Daqui não sai CPF, endereço, e-mail nem telefone.
create or replace function public.get_student_contract_signing_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o private.student_contract_offers;
  v_party jsonb;
  v_school jsonb;
  v_email text;
  v_guardian boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'link_invalido');
  end if;
  select * into o from private.student_contract_offers
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'link_invalido'); end if;
  if o.status = 'CANCELLED' then return jsonb_build_object('ok', false, 'error', 'link_substituido'); end if;
  select t.school_info into v_school from public.tenants t where t.id = o.tenant_id;
  if o.status = 'SIGNED' then
    return jsonb_build_object('ok', true, 'status', 'SIGNED', 'signed_at', o.signed_at,
      'tenant_id', o.tenant_id, 'school_info', v_school);
  end if;
  if o.expires_at < clock_timestamp() then
    return jsonb_build_object('ok', false, 'error', 'link_expirado');
  end if;
  update private.student_contract_offers
     set opened_at = coalesce(opened_at, clock_timestamp()) where id = o.id;
  v_party := private.student_contract_party(o.student_id);
  v_guardian := (v_party ->> 'signed_as_guardian')::boolean;
  v_email := v_party ->> 'email';
  return jsonb_build_object(
    'ok', true,
    'status', 'PENDING_SIGNATURE',
    'tenant_id', o.tenant_id,
    'school_info', v_school,
    'contratante_name', v_party ->> 'name',
    'dependent_name', case when v_guardian then v_party ->> 'student_name' end,
    'signed_as_guardian', v_guardian,
    'cpf_masked', '***.***.***-' || right(v_party ->> 'cpf', 2),
    'email_masked', case when position('@' in v_email) > 1
      then left(v_email, 1) || '***@' || split_part(v_email, '@', 2) else '' end,
    'phone_masked', case when v_party ->> 'phone' is not null
      then '(**) *****-' || right(v_party ->> 'phone', 4) else '' end,
    'needs_postal_code', v_party ->> 'postal_code' is null,
    'needs_address_number', v_party ->> 'address_number' is null,
    'plan_name', private.student_contract_plan_name(o.term_months),
    'term_months', o.term_months,
    'monthly_fee', o.monthly_fee,
    'total_value', o.monthly_fee * o.term_months,
    'classes_per_week', o.classes_per_week,
    'due_day', o.due_day,
    'contract_start', o.contract_start,
    'contract_end', o.contract_end,
    'terms_version', o.terms_version,
    'expires_at', o.expires_at);
end;
$$;
alter function public.get_student_contract_signing_view(text) owner to postgres;
revoke all on function public.get_student_contract_signing_view(text) from public, anon, authenticated, service_role;
grant execute on function public.get_student_contract_signing_view(text) to service_role;

create or replace function public.sign_student_contract(
  p_token text,
  p_typed_signature text,
  p_postal_code text,
  p_address_number text,
  p_terms_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o private.student_contract_offers;
  p public.profiles;
  v_party jsonb;
  v_blockers text[];
  v_signature text := regexp_replace(btrim(coalesce(p_typed_signature, '')), '\s+', ' ', 'g');
  v_postal text := regexp_replace(coalesce(p_postal_code, ''), '\D', '', 'g');
  v_number text := btrim(coalesce(p_address_number, ''));
  v_now timestamptz := clock_timestamp();
  v_headers jsonb;
  v_ip text;
  v_agent text;
  v_guardian boolean;
  v_school jsonb;
  v_dest text;
  v_address text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'link_invalido');
  end if;
  select * into o from private.student_contract_offers
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'link_invalido'); end if;
  if o.status = 'SIGNED' then return jsonb_build_object('ok', true, 'already', true, 'signed_at', o.signed_at); end if;
  if o.status = 'CANCELLED' then return jsonb_build_object('ok', false, 'error', 'link_substituido'); end if;
  if o.expires_at < v_now then return jsonb_build_object('ok', false, 'error', 'link_expirado'); end if;

  select * into p from public.profiles
   where id = o.student_id and tenant_id = o.tenant_id and role = 'STUDENT' for update;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'link_invalido'); end if;

  v_blockers := private.student_contract_blockers(p.id);
  if cardinality(v_blockers) > 0 then
    return jsonb_build_object('ok', false, 'error',
      case when 'contrato_ja_assinado' = any(v_blockers) then 'contrato_ja_assinado'
           when 'aluno_inativo' = any(v_blockers) then 'aluno_inativo'
           else 'condicoes_mudaram' end);
  end if;
  -- O contrato tem de dizer o que a escola cobra e dá hoje.
  if p.monthly_fee is distinct from o.monthly_fee
     or p.due_day is distinct from o.due_day::integer
     or private.student_contract_weekly_lessons(p.id, p.tenant_id) <> o.classes_per_week then
    return jsonb_build_object('ok', false, 'error', 'condicoes_mudaram');
  end if;
  if p_terms_version is distinct from o.terms_version
     or o.terms_version is distinct from private.contract_terms_offered_version(o.tenant_id, 'STUDENT') then
    return jsonb_build_object('ok', false, 'error', 'versao_desatualizada');
  end if;

  v_party := private.student_contract_party(p.id);
  v_guardian := (v_party ->> 'signed_as_guardian')::boolean;
  if length(v_signature) < 3
     or public.normalize_signature_name(v_signature) <> public.normalize_signature_name(v_party ->> 'name') then
    return jsonb_build_object('ok', false, 'error', 'assinatura_invalida');
  end if;
  -- Só completa o que falta; nunca troca o que a escola já tem.
  if v_party ->> 'postal_code' is null and v_postal !~ '^[0-9]{8}$' then
    return jsonb_build_object('ok', false, 'error', 'cep_invalido');
  end if;
  if v_party ->> 'address_number' is null and (length(v_number) = 0 or length(v_number) > 20) then
    return jsonb_build_object('ok', false, 'error', 'numero_invalido');
  end if;

  v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip := nullif(left(btrim(split_part(coalesce(v_headers ->> 'x-real-ip', v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-forwarded-for', ''), ',', 1)), 64), '');
  v_agent := nullif(left(coalesce(v_headers ->> 'user-agent', ''), 300), '');

  -- app.enrollment_claim: aluno antigo não recebe boas-vindas da matrícula
  -- (handle_contract_signed_hook) e quem assina logado no mesmo navegador passa
  -- pela trava de campos contratuais (protect_student_sensitive_profile_fields).
  perform pg_catalog.set_config('app.enrollment_claim', '1', true);
  update public.profiles
     set contract_accepted = true,
         accepted_at = v_now,
         typed_signature = v_signature,
         signature_ip = v_ip,
         signature_hash = encode(extensions.digest(p.id::text || '|' || v_signature || '|' || v_now::text, 'sha256'), 'hex'),
         postal_code = coalesce(nullif(btrim(coalesce(postal_code, '')), ''), nullif(v_postal, '')),
         address_number = coalesce(nullif(btrim(coalesce(address_number, '')), ''), nullif(v_number, '')),
         documentation_status = case when coalesce(documentation_status, 'PENDING') = 'PENDING' then 'APPROVED' else documentation_status end
   where id = p.id;
  perform pg_catalog.set_config('app.enrollment_claim', '', true);

  update private.student_contract_offers
     set status = 'SIGNED', signed_at = v_now, signature_name = v_signature, signature_ip = v_ip,
         signature_user_agent = v_agent, signed_as_guardian = v_guardian, opened_at = coalesce(opened_at, v_now)
   where id = o.id;

  insert into public.contract_terms_acceptances(
    tenant_id, user_id, contract_kind, terms_version, source, source_id, signed_as_guardian, accepted_at)
  values (o.tenant_id, p.id, 'STUDENT', o.terms_version, 'STUDENT_CONTRACT_LINK', o.id, v_guardian, v_now);

  -- A cópia do que foi assinado: "Meu contrato" e Contratos leem daqui, porque o
  -- cadastro muda depois e o contrato assinado não.
  v_address := (v_party ->> 'address')
    || ', ' || coalesce(v_party ->> 'address_number', v_number)
    || ' - ' || coalesce(v_party ->> 'postal_code', v_postal);
  select t.school_info into v_school from public.tenants t where t.id = o.tenant_id;
  insert into public.tenant_contract_records(
    tenant_id, user_id, contract_kind, party_snapshot, legal_snapshot, commercial_snapshot,
    signed_document_path, accepted_at, accepted_ip)
  values (
    o.tenant_id, p.id, 'STUDENT',
    jsonb_build_object(
      'name', v_party ->> 'name', 'cpf', v_party ->> 'cpf', 'email', v_party ->> 'email',
      'phone', v_party ->> 'phone', 'address', v_address,
      'dependentName', case when v_guardian then v_party ->> 'student_name' end,
      'signedAsGuardian', v_guardian),
    coalesce(v_school, '{}'::jsonb),
    jsonb_build_object(
      'offerId', o.id, 'acceptedVia', 'STUDENT_CONTRACT_LINK',
      'contractTermsVersion', o.terms_version,
      'planName', private.student_contract_plan_name(o.term_months),
      'termMonths', o.term_months, 'monthlyFee', o.monthly_fee,
      'totalValue', o.monthly_fee * o.term_months,
      'classesPerWeek', o.classes_per_week, 'dueDay', o.due_day,
      'contractStart', o.contract_start, 'contractEnd', o.contract_end),
    null, v_now, v_ip);

  -- Aviso à direção: falha aqui nunca derruba a assinatura.
  begin
    v_dest := private.tenant_notice_destination(o.tenant_id, 'direcao');
    if v_dest is not null and not coalesce(p.is_test_account, false) and p.test_fixture_key is null then
      insert into public.notification_queue(tenant_id, student_id, student_name, student_phone, message_body,
        scheduled_for, status, source_id, source_type, notification_kind, idempotency_key)
      values (o.tenant_id, p.id, 'Direção', v_dest,
        format(E'📄 Contrato assinado: *%s*\n%s de R$ %s por mês, a partir de %s.%s',
          v_party ->> 'student_name',
          case when o.term_months = 1 then '1 mês' else o.term_months || ' meses' end,
          private.renewal_brl(o.monthly_fee), to_char(o.contract_start, 'DD/MM/YYYY'),
          case when v_guardian then E'\nAssinado pelo responsável: ' || (v_party ->> 'name') else '' end),
        now(), 'pending', o.id, 'MANAGEMENT_NOTICE', 'MANAGEMENT_NOTICE', 'student-contract-signed:' || o.id::text)
      on conflict (tenant_id, idempotency_key) where idempotency_key is not null do nothing;
    end if;
  exception when others then
    raise warning '[contrato do aluno] aviso de assinatura falhou para %: %', o.id, sqlerrm;
  end;

  return jsonb_build_object('ok', true, 'already', false, 'signed_at', v_now, 'terms_version', o.terms_version);
end;
$$;
alter function public.sign_student_contract(text, text, text, text, integer) owner to postgres;
revoke all on function public.sign_student_contract(text, text, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.sign_student_contract(text, text, text, text, integer) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Ler o que foi assinado
-- ---------------------------------------------------------------------------
-- Mesma régua de get_contract_terms. Só devolve a cópia enquanto o aceite mais
-- recente for o deste fluxo: numa rematrícula, a tela volta ao caminho de sempre.
create or replace function public.get_student_signed_contract(p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_role text;
  v_tenant text;
  v_source text;
  r public.tenant_contract_records;
begin
  if v_caller is null or p_student is null then return null; end if;
  select profile.tenant_id into v_tenant from public.profiles as profile where profile.id = p_student;
  if v_tenant is null then return null; end if;
  if v_caller is distinct from p_student then
    v_role := coalesce(public._my_role(), '');
    if not (v_role = 'SUPER_ADMIN'
      or (v_role in ('SCHOOL_ADMIN', 'COORDINATOR') and public._my_tenant_id() is not distinct from v_tenant)) then
      return null;
    end if;
  end if;
  select acceptance.source into v_source
    from public.contract_terms_acceptances as acceptance
   where acceptance.user_id = p_student and acceptance.contract_kind = 'STUDENT'
     and acceptance.tenant_id = v_tenant
   order by acceptance.accepted_at desc, acceptance.recorded_at desc limit 1;
  if v_source is distinct from 'STUDENT_CONTRACT_LINK' then return null; end if;
  select * into r from public.tenant_contract_records
   where tenant_id = v_tenant and user_id = p_student and contract_kind = 'STUDENT';
  if r.id is null then return null; end if;
  return jsonb_build_object('party', r.party_snapshot, 'commercial', r.commercial_snapshot,
    'accepted_at', r.accepted_at, 'accepted_ip', r.accepted_ip);
end;
$$;
alter function public.get_student_signed_contract(uuid) owner to postgres;
revoke all on function public.get_student_signed_contract(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_student_signed_contract(uuid) to authenticated, service_role;
