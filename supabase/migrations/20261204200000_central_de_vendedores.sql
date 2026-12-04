-- =============================================================================
-- Central de vendedores — vários atendentes na inbox do WhatsApp (04/12/2026)
--
-- Adaptação da Central de atendimento da MotoFix (v1.245+): filas por setor com
-- prazo de resposta (SLA), distribuição automática por menor carga ou "pegar o
-- próximo", transferência, resolver/reabrir/adiar, respostas rápidas, dono do
-- lead (carteira), agenda do vendedor e relatório de produção por pessoa.
--
-- Decisões que valem para quem mexer aqui:
--   * O vendedor é o papel COMMERCIAL (já existia no banco, sem tela). Ele entra
--     na inbox só se tiver linha ATIVA em `whatsapp_desk_members`, e vê apenas as
--     conversas dele + a fila do(s) setor(es) dele (policy RESTRITIVA abaixo).
--   * A IA e o webhook NÃO mudaram. A central reage por gatilho no banco:
--     mensagem nova, resposta humana, handoff do lead (`crm_leads.ai_handoff`) e
--     troca de responsável. Assim a regra mora num lugar só.
--   * Fila = desk_status 'ABERTA' sem `assigned_to`. 'IA' = a IA está cuidando
--     (fora da central). Aluno não fala com IA, então mensagem de aluno sempre
--     entra na central (SUPORTE ou FINANCEIRO).
--   * Re-executável: roda inteira a cada release, sem begin/commit.
-- =============================================================================

-- 1. Conversa ganha o estado da central --------------------------------------
alter table public.whatsapp_conversations
  add column if not exists queue text,
  add column if not exists desk_status text not null default 'IA',
  add column if not exists assigned_at timestamptz,
  add column if not exists waiting_since timestamptz,
  add column if not exists sla_due_at timestamptz,
  add column if not exists sla_breached boolean not null default false,
  add column if not exists first_human_reply_at timestamptz,
  add column if not exists snoozed_until timestamptz,
  add column if not exists priority text not null default 'NORMAL',
  add column if not exists tags text[] not null default '{}'::text[],
  add column if not exists resolved_at timestamptz,
  add column if not exists reopen_count integer not null default 0;

alter table public.whatsapp_conversations
  drop constraint if exists whatsapp_conversations_desk_status_check;
alter table public.whatsapp_conversations
  add constraint whatsapp_conversations_desk_status_check
  check (desk_status in ('IA', 'ABERTA', 'PENDENTE', 'RESOLVIDA'));
alter table public.whatsapp_conversations
  drop constraint if exists whatsapp_conversations_priority_check;
alter table public.whatsapp_conversations
  add constraint whatsapp_conversations_priority_check
  check (priority in ('BAIXA', 'NORMAL', 'ALTA', 'URGENTE'));
alter table public.whatsapp_conversations
  drop constraint if exists whatsapp_conversations_queue_check;
alter table public.whatsapp_conversations
  add constraint whatsapp_conversations_queue_check
  check (queue is null or queue ~ '^[A-Z_]{2,20}$');
alter table public.whatsapp_conversations
  drop constraint if exists whatsapp_conversations_tags_check;
alter table public.whatsapp_conversations
  add constraint whatsapp_conversations_tags_check
  check (cardinality(tags) <= 10);

create index if not exists whatsapp_conversations_desk_queue_idx
  on public.whatsapp_conversations (tenant_id, queue, desk_status)
  where desk_status in ('ABERTA', 'PENDENTE');
create index if not exists whatsapp_conversations_desk_assignee_idx
  on public.whatsapp_conversations (tenant_id, assigned_to, desk_status)
  where assigned_to is not null;

-- 2. Configuração da central por escola --------------------------------------
create table if not exists public.whatsapp_desk_settings (
  tenant_id text primary key references public.tenants(id) on delete cascade,
  distribution_mode text not null default 'auto'
    check (distribution_mode in ('auto', 'pull')),
  queues jsonb not null default '[
    {"key":"VENDAS","label":"Vendas","sla_min":5},
    {"key":"SUPORTE","label":"Suporte ao aluno","sla_min":15},
    {"key":"FINANCEIRO","label":"Financeiro","sla_min":30}
  ]'::jsonb,
  business_hours jsonb not null default
    '{"start":"08:00","end":"20:00","days":[1,2,3,4,5,6]}'::jsonb,
  auto_resolve_hours integer not null default 48
    check (auto_resolve_hours between 1 and 720),
  team_quick_replies jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- 3. Equipe da central (vendedores e quem mais atende) ------------------------
create table if not exists public.whatsapp_desk_members (
  tenant_id text not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  queues text[] not null default array['VENDAS']::text[],
  available boolean not null default true,
  active boolean not null default true,
  capacity integer not null default 8 check (capacity between 1 and 100),
  last_assigned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

-- Respostas rápidas pessoais (as da escola ficam em whatsapp_desk_settings).
create table if not exists public.whatsapp_desk_quick_replies (
  tenant_id text not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

-- 4. Livro de eventos — base do relatório de produção -------------------------
create table if not exists public.whatsapp_desk_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  conversation_id uuid not null,
  kind text not null check (kind in (
    'QUEUED', 'ASSIGNED', 'TRANSFERRED', 'REPLIED', 'RESOLVED', 'REOPENED',
    'RETURNED_TO_AI', 'SLA_BREACHED', 'SNOOZED'
  )),
  queue text,
  actor_id uuid,
  assignee_id uuid,
  wait_seconds integer,
  within_sla boolean,
  occurred_at timestamptz not null default now(),
  constraint whatsapp_desk_events_conversation_fkey
    foreign key (tenant_id, conversation_id)
    references public.whatsapp_conversations(tenant_id, id) on delete cascade
);
create index if not exists whatsapp_desk_events_tenant_time_idx
  on public.whatsapp_desk_events (tenant_id, occurred_at desc);
create index if not exists whatsapp_desk_events_assignee_idx
  on public.whatsapp_desk_events (tenant_id, assignee_id, occurred_at desc);

-- Nota da IA para cada conversa resolvida (cordialidade, clareza, resolução, tom).
create table if not exists public.whatsapp_desk_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  conversation_id uuid not null,
  resolved_at timestamptz not null,
  assignee_id uuid,
  cordialidade smallint check (cordialidade between 0 and 10),
  clareza smallint check (clareza between 0 and 10),
  resolucao smallint check (resolucao between 0 and 10),
  tom smallint check (tom between 0 and 10),
  summary text not null default '' check (char_length(summary) <= 600),
  model text not null default '',
  created_at timestamptz not null default now(),
  constraint whatsapp_desk_reviews_conversation_fkey
    foreign key (tenant_id, conversation_id)
    references public.whatsapp_conversations(tenant_id, id) on delete cascade,
  unique (conversation_id, resolved_at)
);
create index if not exists whatsapp_desk_reviews_tenant_idx
  on public.whatsapp_desk_reviews (tenant_id, resolved_at desc);

-- 5. Carteira e agenda do vendedor ---------------------------------------------
alter table public.crm_leads
  add column if not exists owner_id uuid references public.profiles(id) on delete set null,
  add column if not exists owner_since timestamptz,
  add column if not exists next_action text,
  add column if not exists next_action_at timestamptz;
create index if not exists crm_leads_owner_idx
  on public.crm_leads (tenant_id, owner_id) where owner_id is not null;

create table if not exists public.crm_lead_activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id) on delete cascade,
  lead_id uuid references public.crm_leads(id) on delete cascade,
  kind text not null default 'TAREFA'
    check (kind in ('NOTA', 'TAREFA', 'LIGACAO', 'REUNIAO')),
  title text not null check (char_length(title) between 1 and 200),
  details text not null default '' check (char_length(details) <= 2000),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  due_at timestamptz,
  duration_min integer check (duration_min is null or duration_min between 15 and 240),
  link text check (link is null or (link ~ '^https?://[^[:space:]]+$' and char_length(link) <= 500)),
  done_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_lead_activities_agenda_idx
  on public.crm_lead_activities (tenant_id, owner_id, due_at)
  where done_at is null;
create index if not exists crm_lead_activities_lead_idx
  on public.crm_lead_activities (lead_id, created_at desc);

-- 6. Quem é quem ------------------------------------------------------------
-- Mesmas condições de `whatsapp_inbox_actor_has_role`, sem olhar o papel.
create or replace function private.desk_actor_base(p_actor_id uuid, p_tenant_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_actor_id is not null
    and p_tenant_id is not null
    and private.tenant_is_operational(p_tenant_id)
    and private.active_tenant_id(p_actor_id) = p_tenant_id
    and exists (
      select 1
      from public.tenant_memberships as membership
      join public.profiles as profile
        on profile.id = membership.user_id
       and lower(pg_catalog.btrim(coalesce(profile.lifecycle_status, ''))) = 'active'
      where membership.user_id = p_actor_id
        and membership.tenant_id = p_tenant_id
        and membership.status = 'ACTIVE'
    );
$$;

-- 'MANAGER' (diretor, coordenador, super admin), 'SELLER' (vendedor ativo na
-- equipe) ou null.
create or replace function private.desk_actor_kind(p_actor_id uuid, p_tenant_id text)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when not private.desk_actor_base(p_actor_id, p_tenant_id) then null
    when private.active_tenant_role(p_actor_id) in ('SCHOOL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR')
      then 'MANAGER'
    when private.active_tenant_role(p_actor_id) = 'COMMERCIAL'
      and exists (
        select 1 from public.whatsapp_desk_members as member
        where member.tenant_id = p_tenant_id
          and member.user_id = p_actor_id
          and member.active
      )
      then 'SELLER'
    else null
  end;
$$;

-- A inbox inteira usa esta função com a lista da gestão. O vendedor ativo na
-- equipe passa quando a lista é a da inbox (marcada por conter COORDINATOR);
-- o recorte de QUAIS conversas ele vê fica nas policies restritivas abaixo e no
-- proxy (`desk_actor_can_work`).
create or replace function private.whatsapp_inbox_actor_has_role(
  p_actor_id uuid,
  p_tenant_id text,
  p_roles text[]
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_actor_id is not null
    and p_tenant_id is not null
    and p_roles is not null
    and private.tenant_is_operational(p_tenant_id)
    and private.active_tenant_id(p_actor_id) = p_tenant_id
    and (
      private.active_tenant_role(p_actor_id) = any(p_roles)
      or (
        'COORDINATOR' = any(p_roles)
        and private.active_tenant_role(p_actor_id) = 'COMMERCIAL'
        and exists (
          select 1 from public.whatsapp_desk_members as member
          where member.tenant_id = p_tenant_id
            and member.user_id = p_actor_id
            and member.active
        )
      )
    )
    and exists (
      select 1
      from public.tenant_memberships as membership
      join public.profiles as profile
        on profile.id = membership.user_id
       and lower(pg_catalog.btrim(coalesce(profile.lifecycle_status, ''))) = 'active'
      where membership.user_id = p_actor_id
        and membership.tenant_id = p_tenant_id
        and membership.status = 'ACTIVE'
    );
$$;

-- O vendedor enxerga: as conversas dele (inclusive resolvidas, para o
-- histórico) e a fila sem dono dos setores que atende. Gestão vê tudo.
create or replace function private.desk_conversation_visible(
  p_actor_id uuid,
  p_tenant_id text,
  p_assigned_to uuid,
  p_queue text,
  p_desk_status text
)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role text := private.active_tenant_role(p_actor_id);
  v_queues text[];
begin
  if v_role is distinct from 'COMMERCIAL' then
    return true; -- as policies permissivas já decidem para os outros papéis
  end if;
  if p_assigned_to = p_actor_id then
    return true;
  end if;
  if p_assigned_to is not null or p_desk_status <> 'ABERTA' then
    return false;
  end if;
  select member.queues into v_queues
  from public.whatsapp_desk_members as member
  where member.tenant_id = p_tenant_id
    and member.user_id = p_actor_id
    and member.active;
  if not found then
    return false;
  end if;
  return cardinality(v_queues) = 0 or p_queue = any(v_queues);
end;
$$;

create or replace function private.desk_message_visible(
  p_actor_id uuid,
  p_tenant_id text,
  p_conversation_id uuid
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.active_tenant_role(p_actor_id) is distinct from 'COMMERCIAL'
    or exists (
      select 1 from public.whatsapp_conversations as conversation
      where conversation.id = p_conversation_id
        and conversation.tenant_id = p_tenant_id
        and private.desk_conversation_visible(
          p_actor_id, conversation.tenant_id, conversation.assigned_to,
          conversation.queue, conversation.desk_status
        )
    );
$$;

-- Pode agir na conversa (responder, assumir, transferir, resolver)?
create or replace function private.desk_can_work(
  p_actor_id uuid,
  p_tenant_id text,
  p_conversation_id uuid
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case private.desk_actor_kind(p_actor_id, p_tenant_id)
    when 'MANAGER' then exists (
      select 1 from public.whatsapp_conversations as conversation
      where conversation.id = p_conversation_id
        and conversation.tenant_id = p_tenant_id
    )
    when 'SELLER' then exists (
      select 1 from public.whatsapp_conversations as conversation
      where conversation.id = p_conversation_id
        and conversation.tenant_id = p_tenant_id
        and private.desk_conversation_visible(
          p_actor_id, conversation.tenant_id, conversation.assigned_to,
          conversation.queue, conversation.desk_status
        )
    )
    else false
  end;
$$;

-- Usado pelo whatsapp-evolution-proxy (service_role) antes de enviar/marcar.
create or replace function public.desk_actor_can_work(
  p_actor_id uuid,
  p_tenant_id text,
  p_conversation_id uuid
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.desk_can_work(p_actor_id, p_tenant_id, p_conversation_id);
$$;

-- 7. Regras puras ------------------------------------------------------------
create or replace function private.desk_settings_for(p_tenant_id text)
returns public.whatsapp_desk_settings
language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.whatsapp_desk_settings;
begin
  select * into v from public.whatsapp_desk_settings where tenant_id = p_tenant_id;
  if not found then
    v.tenant_id := p_tenant_id;
    v.distribution_mode := 'auto';
    v.queues := '[
      {"key":"VENDAS","label":"Vendas","sla_min":5},
      {"key":"SUPORTE","label":"Suporte ao aluno","sla_min":15},
      {"key":"FINANCEIRO","label":"Financeiro","sla_min":30}
    ]'::jsonb;
    v.business_hours := '{"start":"08:00","end":"20:00","days":[1,2,3,4,5,6]}'::jsonb;
    v.auto_resolve_hours := 48;
    v.team_quick_replies := '[]'::jsonb;
  end if;
  return v;
end;
$$;

-- Setor de entrada pelo tipo do contato. Aluno falando de dinheiro vai ao
-- Financeiro; o resto do aluno é Suporte; lead e desconhecido são Vendas.
create or replace function private.desk_queue_for(p_kind text, p_body text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_kind = 'student' then
      case when lower(coalesce(p_body, '')) ~
        '(boleto|pix|pagamento|pagar|paguei|mensalidade|cobran|fatura|parcela|cart[aã]o|reembolso|vencimento)'
        then 'FINANCEIRO' else 'SUPORTE' end
    when p_kind in ('lead', 'unknown') then 'VENDAS'
    else null
  end;
$$;

-- Prazo de resposta contado só dentro do horário de atendimento (Brasília).
create or replace function private.desk_sla_due(
  p_tenant_id text,
  p_queue text,
  p_from timestamptz
)
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.whatsapp_desk_settings := private.desk_settings_for(p_tenant_id);
  v_minutes integer;
  v_local timestamp := (p_from at time zone 'America/Sao_Paulo');
  v_start time;
  v_end time;
  v_days integer[];
  v_open timestamp;
  v_close timestamp;
  v_available integer;
  i integer;
begin
  select coalesce(max((queue_item->>'sla_min')::integer), 15)
    into v_minutes
  from jsonb_array_elements(s.queues) as queue_item
  where queue_item->>'key' = p_queue;
  v_minutes := greatest(coalesce(v_minutes, 15), 1);

  begin
    v_start := (s.business_hours->>'start')::time;
    v_end := (s.business_hours->>'end')::time;
    select coalesce(array_agg(d::integer), array[1,2,3,4,5,6])
      into v_days
    from jsonb_array_elements_text(s.business_hours->'days') as d;
  exception when others then
    v_start := null;
  end;
  if v_start is null or v_end is null or v_end <= v_start or cardinality(v_days) = 0 then
    return p_from + make_interval(mins => v_minutes);
  end if;

  for i in 0..14 loop
    if extract(isodow from v_local)::integer = any(v_days) then
      v_open := v_local::date + v_start;
      v_close := v_local::date + v_end;
      if v_local < v_open then
        v_local := v_open;
      end if;
      if v_local < v_close then
        v_available := floor(extract(epoch from (v_close - v_local)) / 60)::integer;
        if v_minutes <= v_available then
          return (v_local + make_interval(mins => v_minutes)) at time zone 'America/Sao_Paulo';
        end if;
        v_minutes := v_minutes - v_available;
      end if;
    end if;
    v_local := (v_local::date + 1)::timestamp;
  end loop;
  return p_from + make_interval(mins => v_minutes);
end;
$$;

create or replace function private.desk_open_count(p_tenant_id text, p_user_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from public.whatsapp_conversations as conversation
  where conversation.tenant_id = p_tenant_id
    and conversation.assigned_to = p_user_id
    and conversation.desk_status in ('ABERTA', 'PENDENTE');
$$;

-- Membro que pode receber conversa agora: ativo, disponível, ainda na escola.
create or replace function private.desk_member_ready(
  p_tenant_id text,
  p_user_id uuid,
  p_queue text
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.whatsapp_desk_members as member
    join public.tenant_memberships as membership
      on membership.user_id = member.user_id
     and membership.tenant_id = member.tenant_id
     and membership.status = 'ACTIVE'
    join public.profiles as profile
      on profile.id = member.user_id
     and lower(pg_catalog.btrim(coalesce(profile.lifecycle_status, ''))) = 'active'
    where member.tenant_id = p_tenant_id
      and member.user_id = p_user_id
      and member.active
      and member.available
      and (p_queue is null or cardinality(member.queues) = 0 or p_queue = any(member.queues))
  );
$$;

-- Roteamento (herdado do multi atendente da MotoFix): o dono do lead primeiro
-- (carteira); senão quem tem MENOS conversas abertas, desempatando por quem
-- recebeu há mais tempo. Ninguém disponível = fica na fila do setor.
create or replace function private.desk_pick_member(
  p_tenant_id text,
  p_queue text,
  p_prefer uuid default null,
  p_exclude uuid default null
)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if p_prefer is not null
     and p_prefer is distinct from p_exclude
     and private.desk_member_ready(p_tenant_id, p_prefer, p_queue) then
    return p_prefer;
  end if;

  select member.user_id into v_user
  from public.whatsapp_desk_members as member
  where member.tenant_id = p_tenant_id
    and member.user_id is distinct from p_exclude
    and private.desk_member_ready(p_tenant_id, member.user_id, p_queue)
    and private.desk_open_count(p_tenant_id, member.user_id) < member.capacity
  order by private.desk_open_count(p_tenant_id, member.user_id),
    member.last_assigned_at nulls first,
    member.user_id
  limit 1;
  return v_user;
end;
$$;

create or replace function private.desk_lead_for_phone(p_tenant_id text, p_phone text)
returns public.crm_leads
language sql stable security definer set search_path = ''
as $$
  select lead.*
  from public.crm_leads as lead
  where lead.tenant_id = p_tenant_id
    and nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '') is not null
    and pg_catalog.right(regexp_replace(coalesce(lead.phone, ''), '\D', '', 'g'), 8)
      = pg_catalog.right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8)
    and private.commercial_phones_match(lead.phone, p_phone)
  order by lead.created_at desc nulls last
  limit 1;
$$;

-- Mesma validade do `handoffAtivo` (_shared/lead-contact.ts): 72 h.
create or replace function private.desk_lead_in_handoff(p_tenant_id text, p_phone text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.crm_leads as lead
    where lead.tenant_id = p_tenant_id
      and coalesce(lead.ai_handoff, false)
      and (lead.ai_handoff_at is null or lead.ai_handoff_at > now() - interval '72 hours')
      and pg_catalog.right(regexp_replace(coalesce(lead.phone, ''), '\D', '', 'g'), 8)
        = pg_catalog.right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8)
      and private.commercial_phones_match(lead.phone, p_phone)
  );
$$;

-- 8. Entrar na central ----------------------------------------------------
-- p_waiting_since: desde quando o contato espera resposta (null = ninguém está
-- esperando, a conversa só passou para humano).
create or replace function private.desk_enqueue(
  p_conversation_id uuid,
  p_queue text,
  p_waiting_since timestamptz
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations;
  s public.whatsapp_desk_settings;
  v_queue text;
  v_target uuid;
  v_owner uuid;
  v_was text;
begin
  select * into c from public.whatsapp_conversations
  where id = p_conversation_id for update;
  if not found or c.contact_kind = 'group' then
    return;
  end if;
  s := private.desk_settings_for(c.tenant_id);
  v_was := c.desk_status;
  v_queue := case
    when c.desk_status in ('IA', 'RESOLVIDA') then coalesce(p_queue, c.queue, 'VENDAS')
    else coalesce(c.queue, p_queue, 'VENDAS')
  end;

  -- Reabriu uma resolvida e o antigo responsável não está mais atendendo:
  -- volta para a fila em vez de ficar parada com quem saiu.
  if c.desk_status = 'RESOLVIDA' and c.assigned_to is not null
     and not private.desk_member_ready(c.tenant_id, c.assigned_to, null)
     and private.desk_actor_kind(c.assigned_to, c.tenant_id) is distinct from 'MANAGER' then
    c.assigned_to := null;
  end if;

  update public.whatsapp_conversations as conversation
  set desk_status = 'ABERTA',
      queue = v_queue,
      assigned_to = c.assigned_to,
      waiting_since = case
        when conversation.waiting_since is not null then conversation.waiting_since
        else p_waiting_since
      end,
      sla_due_at = case
        when conversation.waiting_since is not null then conversation.sla_due_at
        when p_waiting_since is null then null
        else private.desk_sla_due(c.tenant_id, v_queue, p_waiting_since)
      end,
      sla_breached = case when conversation.waiting_since is not null then conversation.sla_breached else false end,
      snoozed_until = null,
      resolved_at = null,
      reopen_count = conversation.reopen_count + case when v_was = 'RESOLVIDA' then 1 else 0 end
  where conversation.id = c.id;

  if v_was <> 'ABERTA' then
    insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, assignee_id)
    values (c.tenant_id, c.id, case when v_was = 'RESOLVIDA' then 'REOPENED' else 'QUEUED' end,
            v_queue, c.assigned_to);
  end if;

  if c.assigned_to is null and s.distribution_mode = 'auto' then
    if c.contact_kind in ('lead', 'unknown') then
      v_owner := (private.desk_lead_for_phone(c.tenant_id, c.phone)).owner_id;
    end if;
    v_target := private.desk_pick_member(c.tenant_id, v_queue, v_owner, null);
    if v_target is not null then
      update public.whatsapp_conversations set assigned_to = v_target where id = c.id;
    end if;
  end if;
end;
$$;

-- Distribui a fila parada (modo automático): quem espera há mais tempo primeiro.
create or replace function private.desk_distribute(p_tenant_id text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_target uuid;
  v_count integer := 0;
begin
  if (private.desk_settings_for(p_tenant_id)).distribution_mode <> 'auto' then
    return 0;
  end if;
  for r in
    select conversation.id, conversation.queue
    from public.whatsapp_conversations as conversation
    where conversation.tenant_id = p_tenant_id
      and conversation.desk_status = 'ABERTA'
      and conversation.assigned_to is null
    order by case conversation.priority when 'URGENTE' then 0 when 'ALTA' then 1 when 'NORMAL' then 2 else 3 end,
      coalesce(conversation.waiting_since, conversation.last_message_at) nulls last
    limit 200
  loop
    v_target := private.desk_pick_member(p_tenant_id, r.queue, null, null);
    if v_target is not null then
      update public.whatsapp_conversations
      set assigned_to = v_target
      where id = r.id and assigned_to is null;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- 9. Gatilhos -----------------------------------------------------------------
create or replace function private.desk_on_message()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations;
  v_needs boolean;
  v_wait integer;
begin
  -- Histórico importado pela sincronização não mexe na central.
  if new.occurred_at < now() - interval '2 hours' then
    return null;
  end if;

  if new.direction = 'in' and new.sender_kind = 'contact' then
    select * into c from public.whatsapp_conversations
    where id = new.conversation_id and tenant_id = new.tenant_id;
    if not found or c.contact_kind = 'group' then
      return null;
    end if;
    v_needs := c.contact_kind = 'student'
      or (c.handoff_active and coalesce(c.human_handoff_until > now(), false))
      or (c.contact_kind in ('lead', 'unknown') and private.desk_lead_in_handoff(c.tenant_id, c.phone))
      or (c.desk_status in ('ABERTA', 'PENDENTE') and c.assigned_to is not null);
    if v_needs then
      perform private.desk_enqueue(
        c.id,
        private.desk_queue_for(c.contact_kind, new.body),
        new.occurred_at
      );
    elsif c.desk_status in ('PENDENTE', 'RESOLVIDA') then
      -- Sem humano no caso: a IA volta a cuidar do contato.
      update public.whatsapp_conversations
      set desk_status = 'IA', waiting_since = null, sla_due_at = null, snoozed_until = null
      where id = c.id;
    end if;
  elsif new.direction = 'out' and new.sender_kind = 'human' then
    select * into c from public.whatsapp_conversations
    where id = new.conversation_id and tenant_id = new.tenant_id
    for update;
    if not found then
      return null;
    end if;
    if c.waiting_since is not null then
      v_wait := greatest(0, floor(extract(epoch from (new.occurred_at - c.waiting_since)))::integer);
      insert into public.whatsapp_desk_events (
        tenant_id, conversation_id, kind, queue, actor_id, assignee_id,
        wait_seconds, within_sla, occurred_at
      ) values (
        c.tenant_id, c.id, 'REPLIED', c.queue, new.sent_by_user_id,
        coalesce(c.assigned_to, new.sent_by_user_id), v_wait,
        c.sla_due_at is null or new.occurred_at <= c.sla_due_at, new.occurred_at
      );
    end if;
    update public.whatsapp_conversations
    set first_human_reply_at = coalesce(first_human_reply_at, new.occurred_at),
        waiting_since = null,
        sla_due_at = null,
        desk_status = case when desk_status in ('IA', 'RESOLVIDA') then 'ABERTA' else desk_status end,
        resolved_at = case when desk_status = 'RESOLVIDA' then null else resolved_at end,
        queue = coalesce(queue, private.desk_queue_for(contact_kind, ''), 'VENDAS')
    where id = c.id;
  end if;
  return null;
end;
$$;

drop trigger if exists whatsapp_messages_desk on public.whatsapp_messages;
create trigger whatsapp_messages_desk
after insert on public.whatsapp_messages
for each row execute function private.desk_on_message();

create or replace function private.desk_before_assignment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to then
    new.assigned_at := case when new.assigned_to is null then null else now() end;
    if new.assigned_to is not null and new.desk_status in ('IA', 'RESOLVIDA') then
      new.desk_status := 'ABERTA';
      new.resolved_at := null;
      new.queue := coalesce(new.queue, private.desk_queue_for(new.contact_kind, ''), 'VENDAS');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists whatsapp_conversations_desk_before on public.whatsapp_conversations;
create trigger whatsapp_conversations_desk_before
before update of assigned_to on public.whatsapp_conversations
for each row execute function private.desk_before_assignment();

create or replace function private.desk_after_assignment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead public.crm_leads;
begin
  if new.assigned_to is null or new.assigned_to is not distinct from old.assigned_to then
    return null;
  end if;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (new.tenant_id, new.id, 'ASSIGNED', new.queue, auth.uid(), new.assigned_to);

  update public.whatsapp_desk_members
  set last_assigned_at = now()
  where tenant_id = new.tenant_id and user_id = new.assigned_to;

  -- Carteira: o primeiro vendedor que pega o lead vira o dono dele.
  if new.contact_kind in ('lead', 'unknown')
     and exists (
       select 1 from public.whatsapp_desk_members as member
       where member.tenant_id = new.tenant_id and member.user_id = new.assigned_to and member.active
     ) then
    v_lead := private.desk_lead_for_phone(new.tenant_id, new.phone);
    if v_lead.id is not null and v_lead.owner_id is null then
      update public.crm_leads
      set owner_id = new.assigned_to, owner_since = now()
      where id = v_lead.id and owner_id is null;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists whatsapp_conversations_desk_after on public.whatsapp_conversations;
create trigger whatsapp_conversations_desk_after
after update of assigned_to on public.whatsapp_conversations
for each row execute function private.desk_after_assignment();

-- A IA passou o lead para humano (ou o humano devolveu / o prazo venceu).
create or replace function private.desk_on_lead_handoff()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  if coalesce(new.ai_handoff, false) is not distinct from coalesce(old.ai_handoff, false) then
    return null;
  end if;
  for r in
    select conversation.id, conversation.desk_status, conversation.contact_kind,
      conversation.last_message_direction, conversation.last_message_at,
      conversation.assigned_to, conversation.queue
    from public.whatsapp_conversations as conversation
    where conversation.tenant_id = new.tenant_id
      and conversation.contact_kind in ('lead', 'unknown')
      and pg_catalog.right(regexp_replace(coalesce(conversation.phone, ''), '\D', '', 'g'), 8)
        = pg_catalog.right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 8)
      and private.commercial_phones_match(conversation.phone, new.phone)
  loop
    if coalesce(new.ai_handoff, false) then
      perform private.desk_enqueue(
        r.id,
        'VENDAS',
        case when r.last_message_direction = 'in' then r.last_message_at end
      );
    elsif r.desk_status in ('ABERTA', 'PENDENTE') then
      update public.whatsapp_conversations
      set desk_status = 'IA', assigned_to = null, waiting_since = null,
          sla_due_at = null, snoozed_until = null
      where id = r.id;
      insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
      values (new.tenant_id, r.id, 'RETURNED_TO_AI', r.queue, auth.uid(), r.assigned_to);
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists crm_leads_desk_handoff on public.crm_leads;
create trigger crm_leads_desk_handoff
after update of ai_handoff on public.crm_leads
for each row execute function private.desk_on_lead_handoff();

-- 10. Ações da equipe (chamadas pela tela, com auth.uid()) -------------------
create or replace function private.desk_require(p_tenant_id text, p_conversation_id uuid)
returns public.whatsapp_conversations
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations;
begin
  if not private.desk_can_work(auth.uid(), p_tenant_id, p_conversation_id) then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  select * into c from public.whatsapp_conversations
  where id = p_conversation_id and tenant_id = p_tenant_id
  for update;
  if not found then
    raise exception 'whatsapp_conversation_not_found' using errcode = 'P0002';
  end if;
  return c;
end;
$$;

create or replace function private.desk_conversation_json(p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'deskStatus', c.desk_status, 'queue', c.queue,
    'assignedTo', c.assigned_to, 'assignedAt', c.assigned_at,
    'waitingSince', c.waiting_since, 'slaDueAt', c.sla_due_at,
    'slaBreached', c.sla_breached, 'snoozedUntil', c.snoozed_until,
    'priority', c.priority, 'tags', to_jsonb(c.tags),
    'handoffActive', c.handoff_active, 'handoffUntil', c.human_handoff_until
  )
  from public.whatsapp_conversations as c where c.id = p_id;
$$;

-- Assumir: a conversa passa a ser minha e a IA sai de cena por 72 h.
create or replace function public.desk_take(p_tenant_id text, p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
begin
  update public.whatsapp_conversations
  set assigned_to = auth.uid(),
      handoff_active = true,
      human_handoff_until = now() + interval '72 hours',
      desk_status = 'ABERTA',
      queue = coalesce(queue, private.desk_queue_for(contact_kind, ''), 'VENDAS'),
      snoozed_until = null
  where id = c.id;
  if c.phone is not null then
    perform private.apply_whatsapp_contact_handoff(c.tenant_id, c.phone, true);
  end if;
  return private.desk_conversation_json(c.id);
end;
$$;

-- Pegar o próximo da fila (modo "puxar" ou quando sobra tempo).
create or replace function public.desk_pull_next(p_tenant_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_queues text[];
  v_id uuid;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  select member.queues into v_queues
  from public.whatsapp_desk_members as member
  where member.tenant_id = p_tenant_id and member.user_id = auth.uid() and member.active;

  select conversation.id into v_id
  from public.whatsapp_conversations as conversation
  where conversation.tenant_id = p_tenant_id
    and conversation.desk_status = 'ABERTA'
    and conversation.assigned_to is null
    and (v_queues is null or cardinality(v_queues) = 0 or conversation.queue = any(v_queues))
  order by case conversation.priority when 'URGENTE' then 0 when 'ALTA' then 1 when 'NORMAL' then 2 else 3 end,
    coalesce(conversation.sla_due_at, conversation.waiting_since, conversation.last_message_at) nulls last
  limit 1
  for update skip locked;

  if v_id is null then
    return jsonb_build_object('ok', true, 'conversation', null);
  end if;
  return jsonb_build_object('ok', true, 'conversation', public.desk_take(p_tenant_id, v_id));
end;
$$;

-- Transferir para outra pessoa e/ou outro setor. Sem pessoa = volta à fila.
create or replace function public.desk_transfer(
  p_tenant_id text,
  p_conversation_id uuid,
  p_target_user_id uuid default null,
  p_queue text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
  v_queue text := coalesce(nullif(pg_catalog.btrim(p_queue), ''), c.queue);
  v_target uuid := p_target_user_id;
begin
  if p_queue is not null and not exists (
    select 1 from jsonb_array_elements((private.desk_settings_for(p_tenant_id)).queues) as q
    where q->>'key' = p_queue
  ) then
    raise exception 'desk_queue_unknown' using errcode = '22023';
  end if;
  if v_target is not null and private.desk_actor_kind(v_target, p_tenant_id) is null then
    raise exception 'desk_target_not_in_team' using errcode = '22023';
  end if;
  if v_target is null then
    v_target := private.desk_pick_member(p_tenant_id, v_queue, null, auth.uid());
    if (private.desk_settings_for(p_tenant_id)).distribution_mode <> 'auto' then
      v_target := null;
    end if;
  end if;

  update public.whatsapp_conversations
  set queue = v_queue, assigned_to = v_target, desk_status = 'ABERTA', snoozed_until = null
  where id = c.id;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (c.tenant_id, c.id, 'TRANSFERRED', v_queue, auth.uid(), v_target);
  return private.desk_conversation_json(c.id);
end;
$$;

-- Devolver à IA (lead). Aluno não tem IA: para ele use resolver ou transferir.
create or replace function public.desk_return_to_ai(p_tenant_id text, p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
begin
  if c.contact_kind not in ('lead', 'unknown') then
    raise exception 'desk_contact_has_no_ai' using errcode = '22023';
  end if;
  update public.whatsapp_conversations
  set handoff_active = false, human_handoff_until = null, assigned_to = null,
      desk_status = 'IA', waiting_since = null, sla_due_at = null, snoozed_until = null
  where id = c.id;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (c.tenant_id, c.id, 'RETURNED_TO_AI', c.queue, auth.uid(), c.assigned_to);
  if c.phone is not null then
    perform private.apply_whatsapp_contact_handoff(c.tenant_id, c.phone, false);
  end if;
  return private.desk_conversation_json(c.id);
end;
$$;

create or replace function public.desk_resolve(p_tenant_id text, p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
begin
  if c.desk_status = 'RESOLVIDA' then
    return private.desk_conversation_json(c.id);
  end if;
  update public.whatsapp_conversations
  set desk_status = 'RESOLVIDA', resolved_at = now(), waiting_since = null,
      sla_due_at = null, snoozed_until = null
  where id = c.id;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (c.tenant_id, c.id, 'RESOLVED', c.queue, auth.uid(), c.assigned_to);
  perform private.desk_distribute(p_tenant_id);
  return private.desk_conversation_json(c.id);
end;
$$;

create or replace function public.desk_reopen(p_tenant_id text, p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
begin
  update public.whatsapp_conversations
  set desk_status = 'ABERTA', resolved_at = null, snoozed_until = null,
      reopen_count = reopen_count + case when c.desk_status = 'RESOLVIDA' then 1 else 0 end,
      queue = coalesce(queue, private.desk_queue_for(contact_kind, ''), 'VENDAS')
  where id = c.id;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (c.tenant_id, c.id, 'REOPENED', c.queue, auth.uid(), c.assigned_to);
  return private.desk_conversation_json(c.id);
end;
$$;

-- Adiar: aguardando o cliente até a data; depois volta sozinha para a central.
create or replace function public.desk_snooze(
  p_tenant_id text,
  p_conversation_id uuid,
  p_until timestamptz
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
begin
  if p_until is null or p_until < now() + interval '5 minutes' or p_until > now() + interval '30 days' then
    raise exception 'desk_snooze_out_of_range' using errcode = '22023';
  end if;
  update public.whatsapp_conversations
  set desk_status = 'PENDENTE', snoozed_until = p_until, waiting_since = null, sla_due_at = null
  where id = c.id;
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, actor_id, assignee_id)
  values (c.tenant_id, c.id, 'SNOOZED', c.queue, auth.uid(), c.assigned_to);
  return private.desk_conversation_json(c.id);
end;
$$;

create or replace function public.desk_set_meta(
  p_tenant_id text,
  p_conversation_id uuid,
  p_priority text,
  p_tags text[]
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.whatsapp_conversations := private.desk_require(p_tenant_id, p_conversation_id);
  v_tags text[];
begin
  if p_priority is not null and p_priority not in ('BAIXA', 'NORMAL', 'ALTA', 'URGENTE') then
    raise exception 'desk_priority_invalid' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct t order by t), '{}'::text[]) into v_tags
  from (
    select left(pg_catalog.btrim(tag), 30) as t
    from unnest(coalesce(p_tags, c.tags)) as tag
    where pg_catalog.btrim(coalesce(tag, '')) <> ''
  ) as cleaned;
  if cardinality(v_tags) > 10 then
    raise exception 'desk_too_many_tags' using errcode = '22023';
  end if;
  update public.whatsapp_conversations
  set priority = coalesce(p_priority, priority), tags = v_tags
  where id = c.id;
  return private.desk_conversation_json(c.id);
end;
$$;

-- 11. Equipe e configuração -------------------------------------------------
create or replace function private.desk_require_manager(p_tenant_id text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.desk_actor_kind(auth.uid(), p_tenant_id) is distinct from 'MANAGER' then
    raise exception 'desk_manager_only' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.desk_queue_keys(p_tenant_id text)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(q->>'key'), '{}'::text[])
  from jsonb_array_elements((private.desk_settings_for(p_tenant_id)).queues) as q;
$$;

create or replace function public.desk_team(p_tenant_id text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  s public.whatsapp_desk_settings;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  s := private.desk_settings_for(p_tenant_id);
  return jsonb_build_object(
    'me', jsonb_build_object('userId', auth.uid(), 'kind', v_kind),
    'settings', jsonb_build_object(
      'distributionMode', s.distribution_mode,
      'queues', s.queues,
      'businessHours', s.business_hours,
      'autoResolveHours', s.auto_resolve_hours
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', member.user_id,
        'name', coalesce(profile.full_name, profile.email, 'Sem nome'),
        'role', private.active_tenant_role(member.user_id),
        'queues', to_jsonb(member.queues),
        'available', member.available,
        'active', member.active,
        'capacity', member.capacity,
        'openCount', private.desk_open_count(p_tenant_id, member.user_id),
        'lastAssignedAt', member.last_assigned_at
      ) order by member.active desc, profile.full_name)
      from public.whatsapp_desk_members as member
      join public.profiles as profile on profile.id = member.user_id
      where member.tenant_id = p_tenant_id
    ), '[]'::jsonb),
    -- Quem pode entrar na equipe: vendedores, coordenação e direção da escola.
    'candidates', case when v_kind = 'MANAGER' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', membership.user_id,
        'name', coalesce(profile.full_name, profile.email, 'Sem nome'),
        'role', membership.role
      ) order by profile.full_name)
      from public.tenant_memberships as membership
      join public.profiles as profile on profile.id = membership.user_id
      where membership.tenant_id = p_tenant_id
        and membership.status = 'ACTIVE'
        and membership.role in ('COMMERCIAL', 'COORDINATOR', 'SCHOOL_ADMIN')
        and lower(pg_catalog.btrim(coalesce(profile.lifecycle_status, ''))) = 'active'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

create or replace function public.desk_save_member(
  p_tenant_id text,
  p_user_id uuid,
  p_queues text[],
  p_available boolean,
  p_active boolean,
  p_capacity integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_keys text[];
  v_queues text[];
begin
  perform private.desk_require_manager(p_tenant_id);
  if not exists (
    select 1 from public.tenant_memberships as membership
    where membership.tenant_id = p_tenant_id
      and membership.user_id = p_user_id
      and membership.status = 'ACTIVE'
      and membership.role in ('COMMERCIAL', 'COORDINATOR', 'SCHOOL_ADMIN')
  ) then
    raise exception 'desk_member_not_eligible' using errcode = '22023';
  end if;
  v_keys := private.desk_queue_keys(p_tenant_id);
  select coalesce(array_agg(distinct q), '{}'::text[]) into v_queues
  from unnest(coalesce(p_queues, '{}'::text[])) as q;
  if exists (select 1 from unnest(v_queues) as q where not (q = any(v_keys))) then
    raise exception 'desk_queue_unknown' using errcode = '22023';
  end if;
  if p_capacity is not null and (p_capacity < 1 or p_capacity > 100) then
    raise exception 'desk_capacity_invalid' using errcode = '22023';
  end if;

  insert into public.whatsapp_desk_members (tenant_id, user_id, queues, available, active, capacity)
  values (p_tenant_id, p_user_id, v_queues, coalesce(p_available, true), coalesce(p_active, true), coalesce(p_capacity, 8))
  on conflict (tenant_id, user_id) do update
  set queues = excluded.queues,
      available = excluded.available,
      active = excluded.active,
      capacity = excluded.capacity,
      updated_at = now();

  -- Quem saiu da equipe devolve as conversas abertas para a fila.
  if not coalesce(p_active, true) then
    update public.whatsapp_conversations
    set assigned_to = null
    where tenant_id = p_tenant_id
      and assigned_to = p_user_id
      and desk_status in ('ABERTA', 'PENDENTE');
  end if;
  perform private.desk_distribute(p_tenant_id);
  return public.desk_team(p_tenant_id);
end;
$$;

create or replace function public.desk_set_my_availability(p_tenant_id text, p_available boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if private.desk_actor_kind(auth.uid(), p_tenant_id) is null
     or not exists (
       select 1 from public.whatsapp_desk_members
       where tenant_id = p_tenant_id and user_id = auth.uid()
     ) then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  update public.whatsapp_desk_members
  set available = coalesce(p_available, available), updated_at = now()
  where tenant_id = p_tenant_id and user_id = auth.uid();
  if p_available then
    perform private.desk_distribute(p_tenant_id);
  end if;
  return public.desk_team(p_tenant_id);
end;
$$;

-- Respostas rápidas: até 50, atalho /xxx, título até 60, texto até 2000.
create or replace function private.desk_clean_quick_replies(p_items jsonb)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_shortcut text;
  v_title text;
  v_text text;
  v_seen text[] := '{}'::text[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'desk_quick_replies_invalid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'desk_quick_replies_too_many' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_shortcut := lower(regexp_replace(coalesce(v_item->>'shortcut', ''), '^/+', ''));
    v_title := pg_catalog.btrim(coalesce(v_item->>'title', ''));
    v_text := pg_catalog.btrim(coalesce(v_item->>'text', ''));
    if v_shortcut !~ '^[a-z0-9_-]{1,30}$' or v_text = '' or char_length(v_text) > 2000
       or char_length(v_title) > 60 or v_shortcut = any(v_seen) then
      raise exception 'desk_quick_reply_invalid: %', v_shortcut using errcode = '22023';
    end if;
    v_seen := v_seen || v_shortcut;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'shortcut', v_shortcut,
      'title', coalesce(nullif(v_title, ''), v_shortcut),
      'text', v_text
    ));
  end loop;
  return v_out;
end;
$$;

create or replace function public.desk_save_settings(
  p_tenant_id text,
  p_distribution_mode text,
  p_queues jsonb,
  p_business_hours jsonb,
  p_auto_resolve_hours integer,
  p_team_quick_replies jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_queues jsonb := '[]'::jsonb;
  v_item jsonb;
  v_key text;
  v_keys text[] := '{}'::text[];
  v_days jsonb;
begin
  perform private.desk_require_manager(p_tenant_id);
  if p_distribution_mode not in ('auto', 'pull') then
    raise exception 'desk_mode_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(p_queues) <> 'array' or jsonb_array_length(p_queues) not between 1 and 8 then
    raise exception 'desk_queues_invalid' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_queues) loop
    v_key := upper(pg_catalog.btrim(coalesce(v_item->>'key', '')));
    if v_key !~ '^[A-Z_]{2,20}$' or v_key = any(v_keys)
       or coalesce((v_item->>'sla_min')::integer, 0) not between 1 and 1440
       or char_length(pg_catalog.btrim(coalesce(v_item->>'label', ''))) not between 1 and 40 then
      raise exception 'desk_queue_invalid: %', v_key using errcode = '22023';
    end if;
    v_keys := v_keys || v_key;
    v_queues := v_queues || jsonb_build_array(jsonb_build_object(
      'key', v_key,
      'label', pg_catalog.btrim(v_item->>'label'),
      'sla_min', (v_item->>'sla_min')::integer
    ));
  end loop;
  -- Vendas e Suporte recebem as conversas automáticas: não podem sumir.
  if not ('VENDAS' = any(v_keys) and 'SUPORTE' = any(v_keys)) then
    raise exception 'desk_queues_need_vendas_suporte' using errcode = '22023';
  end if;

  v_days := p_business_hours->'days';
  if jsonb_typeof(v_days) <> 'array'
     or exists (select 1 from jsonb_array_elements_text(v_days) as d where d !~ '^[1-7]$')
     or coalesce(p_business_hours->>'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or coalesce(p_business_hours->>'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or (p_business_hours->>'end')::time <= (p_business_hours->>'start')::time then
    raise exception 'desk_hours_invalid' using errcode = '22023';
  end if;
  if p_auto_resolve_hours is null or p_auto_resolve_hours not between 1 and 720 then
    raise exception 'desk_auto_resolve_invalid' using errcode = '22023';
  end if;

  insert into public.whatsapp_desk_settings (
    tenant_id, distribution_mode, queues, business_hours, auto_resolve_hours,
    team_quick_replies, updated_at, updated_by
  ) values (
    p_tenant_id, p_distribution_mode, v_queues,
    jsonb_build_object('start', p_business_hours->>'start', 'end', p_business_hours->>'end', 'days', v_days),
    p_auto_resolve_hours,
    private.desk_clean_quick_replies(coalesce(p_team_quick_replies, '[]'::jsonb)),
    now(), auth.uid()
  )
  on conflict (tenant_id) do update
  set distribution_mode = excluded.distribution_mode,
      queues = excluded.queues,
      business_hours = excluded.business_hours,
      auto_resolve_hours = excluded.auto_resolve_hours,
      team_quick_replies = excluded.team_quick_replies,
      updated_at = now(),
      updated_by = auth.uid();

  -- Setor que deixou de existir sai das listas de quem atende.
  update public.whatsapp_desk_members
  set queues = array(select q from unnest(queues) as q where q = any(v_keys))
  where tenant_id = p_tenant_id
    and exists (select 1 from unnest(queues) as q where not (q = any(v_keys)));

  perform private.desk_distribute(p_tenant_id);
  return public.desk_team(p_tenant_id);
end;
$$;

create or replace function public.desk_quick_replies(p_tenant_id text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.desk_actor_kind(auth.uid(), p_tenant_id) is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'mine', coalesce((
      select items from public.whatsapp_desk_quick_replies
      where tenant_id = p_tenant_id and user_id = auth.uid()
    ), '[]'::jsonb),
    'team', (private.desk_settings_for(p_tenant_id)).team_quick_replies
  );
end;
$$;

create or replace function public.desk_save_my_quick_replies(p_tenant_id text, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if private.desk_actor_kind(auth.uid(), p_tenant_id) is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  insert into public.whatsapp_desk_quick_replies (tenant_id, user_id, items, updated_at)
  values (p_tenant_id, auth.uid(), private.desk_clean_quick_replies(p_items), now())
  on conflict (tenant_id, user_id) do update
  set items = excluded.items, updated_at = now();
  return public.desk_quick_replies(p_tenant_id);
end;
$$;

-- 12. Carteira e agenda -----------------------------------------------------
create or replace function public.desk_set_lead_owner(
  p_tenant_id text,
  p_lead_id uuid,
  p_owner_id uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_lead public.crm_leads;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  select * into v_lead from public.crm_leads
  where id = p_lead_id and tenant_id = p_tenant_id for update;
  if not found then
    raise exception 'lead_not_found' using errcode = 'P0002';
  end if;
  if v_kind = 'SELLER' and not (
    (p_owner_id = auth.uid() and v_lead.owner_id is null)
    or (p_owner_id is null and v_lead.owner_id = auth.uid())
  ) then
    raise exception 'desk_owner_change_forbidden' using errcode = '42501';
  end if;
  if p_owner_id is not null and private.desk_actor_kind(p_owner_id, p_tenant_id) is null then
    raise exception 'desk_target_not_in_team' using errcode = '22023';
  end if;
  update public.crm_leads
  set owner_id = p_owner_id,
      owner_since = case when p_owner_id is null then null else now() end
  where id = p_lead_id;
  return jsonb_build_object('ok', true, 'leadId', p_lead_id, 'ownerId', p_owner_id);
end;
$$;

create or replace function public.desk_save_activity(
  p_tenant_id text,
  p_id uuid,
  p_lead_id uuid,
  p_kind text,
  p_title text,
  p_details text,
  p_due_at timestamptz,
  p_duration_min integer,
  p_link text,
  p_owner_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_row public.crm_lead_activities;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  if v_kind = 'SELLER' and v_owner <> auth.uid() then
    raise exception 'desk_activity_owner_forbidden' using errcode = '42501';
  end if;
  if v_owner <> auth.uid() and private.desk_actor_kind(v_owner, p_tenant_id) is null then
    raise exception 'desk_target_not_in_team' using errcode = '22023';
  end if;
  if p_lead_id is not null and not exists (
    select 1 from public.crm_leads where id = p_lead_id and tenant_id = p_tenant_id
  ) then
    raise exception 'lead_not_found' using errcode = 'P0002';
  end if;
  if p_kind = 'REUNIAO' and p_due_at is null then
    raise exception 'desk_meeting_needs_date' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.crm_lead_activities (
      tenant_id, lead_id, kind, title, details, owner_id, due_at,
      duration_min, link, created_by
    ) values (
      p_tenant_id, p_lead_id, coalesce(p_kind, 'TAREFA'), pg_catalog.btrim(coalesce(p_title, '')),
      coalesce(p_details, ''), v_owner, p_due_at,
      case when p_kind = 'REUNIAO' then coalesce(p_duration_min, 30) else p_duration_min end,
      nullif(pg_catalog.btrim(coalesce(p_link, '')), ''), auth.uid()
    ) returning * into v_row;
  else
    update public.crm_lead_activities
    set lead_id = p_lead_id, kind = coalesce(p_kind, kind), title = pg_catalog.btrim(coalesce(p_title, title)),
        details = coalesce(p_details, details), owner_id = v_owner, due_at = p_due_at,
        duration_min = case when coalesce(p_kind, kind) = 'REUNIAO' then coalesce(p_duration_min, 30) else p_duration_min end,
        link = nullif(pg_catalog.btrim(coalesce(p_link, '')), ''), updated_at = now()
    where id = p_id and tenant_id = p_tenant_id
      and (v_kind = 'MANAGER' or owner_id = auth.uid())
    returning * into v_row;
    if not found then
      raise exception 'desk_activity_not_found' using errcode = 'P0002';
    end if;
  end if;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.desk_set_activity_done(p_tenant_id text, p_id uuid, p_done boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_row public.crm_lead_activities;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  update public.crm_lead_activities
  set done_at = case when p_done then coalesce(done_at, now()) else null end, updated_at = now()
  where id = p_id and tenant_id = p_tenant_id
    and (v_kind = 'MANAGER' or owner_id = auth.uid())
  returning * into v_row;
  if not found then
    raise exception 'desk_activity_not_found' using errcode = 'P0002';
  end if;
  return to_jsonb(v_row);
end;
$$;

-- Item ligado a lead não se apaga: vira histórico (marque como feito).
create or replace function public.desk_delete_activity(p_tenant_id text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_row public.crm_lead_activities;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  select * into v_row from public.crm_lead_activities
  where id = p_id and tenant_id = p_tenant_id
    and (v_kind = 'MANAGER' or owner_id = auth.uid());
  if not found then
    raise exception 'desk_activity_not_found' using errcode = 'P0002';
  end if;
  if v_row.lead_id is not null then
    raise exception 'desk_activity_linked_mark_done' using errcode = '22023';
  end if;
  delete from public.crm_lead_activities where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- 13. Relatório de produção -------------------------------------------------
create or replace function public.desk_report(
  p_tenant_id text,
  p_from timestamptz,
  p_to timestamptz
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_kind text := private.desk_actor_kind(auth.uid(), p_tenant_id);
  v_only uuid;
  v_people jsonb;
  v_queues jsonb;
  v_totals jsonb;
begin
  if v_kind is null then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'desk_report_range_invalid' using errcode = '22023';
  end if;
  v_only := case when v_kind = 'SELLER' then auth.uid() end;

  with people as (
    select member.user_id from public.whatsapp_desk_members as member
    where member.tenant_id = p_tenant_id
    union
    select event.assignee_id from public.whatsapp_desk_events as event
    where event.tenant_id = p_tenant_id and event.assignee_id is not null
      and event.occurred_at >= p_from and event.occurred_at < p_to
  ), ev as (
    select * from public.whatsapp_desk_events as event
    where event.tenant_id = p_tenant_id
      and event.occurred_at >= p_from and event.occurred_at < p_to
  )
  select coalesce(jsonb_agg(row_data order by (row_data->>'replied')::integer desc), '[]'::jsonb)
  into v_people
  from (
    select jsonb_build_object(
      'userId', p.user_id,
      'name', coalesce(profile.full_name, profile.email, 'Sem nome'),
      'assigned', (select count(*) from ev where ev.kind = 'ASSIGNED' and ev.assignee_id = p.user_id),
      'replied', (select count(*) from ev where ev.kind = 'REPLIED' and ev.assignee_id = p.user_id),
      'avgWaitSeconds', (select round(avg(ev.wait_seconds)) from ev where ev.kind = 'REPLIED' and ev.assignee_id = p.user_id),
      'withinSlaPct', (select round(100.0 * count(*) filter (where ev.within_sla) / nullif(count(*), 0))
                        from ev where ev.kind = 'REPLIED' and ev.assignee_id = p.user_id),
      'slaBreaches', (select count(*) from ev where ev.kind = 'SLA_BREACHED' and ev.assignee_id = p.user_id),
      'resolved', (select count(*) from ev where ev.kind = 'RESOLVED' and ev.assignee_id = p.user_id),
      'openNow', private.desk_open_count(p_tenant_id, p.user_id),
      'leadsOwned', (select count(*) from public.crm_leads as lead
                     where lead.tenant_id = p_tenant_id and lead.owner_id = p.user_id
                       and lead.owner_since >= p_from and lead.owner_since < p_to),
      'trials', (select count(*) from public.crm_leads as lead
                 where lead.tenant_id = p_tenant_id and lead.owner_id = p.user_id
                   and lead.trial_lesson_id is not null
                   and coalesce(lead.last_status_change, lead.created_at) >= p_from
                   and coalesce(lead.last_status_change, lead.created_at) < p_to),
      'won', (select count(*) from public.crm_leads as lead
              where lead.tenant_id = p_tenant_id and lead.owner_id = p.user_id
                and lead.status = 'WON'
                and coalesce(lead.last_status_change, lead.created_at) >= p_from
                and coalesce(lead.last_status_change, lead.created_at) < p_to),
      'reviewScore', (select round(avg((coalesce(r.cordialidade,0) + coalesce(r.clareza,0) + coalesce(r.resolucao,0) + coalesce(r.tom,0)) / 4.0), 1)
                      from public.whatsapp_desk_reviews as r
                      where r.tenant_id = p_tenant_id and r.assignee_id = p.user_id
                        and r.resolved_at >= p_from and r.resolved_at < p_to),
      'reviews', (select count(*) from public.whatsapp_desk_reviews as r
                  where r.tenant_id = p_tenant_id and r.assignee_id = p.user_id
                    and r.resolved_at >= p_from and r.resolved_at < p_to)
    ) as row_data
    from people as p
    join public.profiles as profile on profile.id = p.user_id
    where v_only is null or p.user_id = v_only
  ) as rows_;

  if v_only is null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'queue', q.queue,
      'queued', q.queued,
      'replied', q.replied,
      'avgWaitSeconds', q.avg_wait,
      'withinSlaPct', q.within_pct,
      'waitingNow', (select count(*) from public.whatsapp_conversations as c
                     where c.tenant_id = p_tenant_id and c.queue = q.queue
                       and c.desk_status = 'ABERTA' and c.assigned_to is null)
    ) order by q.queue), '[]'::jsonb)
    into v_queues
    from (
      select event.queue,
        count(*) filter (where event.kind in ('QUEUED', 'REOPENED')) as queued,
        count(*) filter (where event.kind = 'REPLIED') as replied,
        round(avg(event.wait_seconds) filter (where event.kind = 'REPLIED')) as avg_wait,
        round(100.0 * count(*) filter (where event.kind = 'REPLIED' and event.within_sla)
          / nullif(count(*) filter (where event.kind = 'REPLIED'), 0)) as within_pct
      from public.whatsapp_desk_events as event
      where event.tenant_id = p_tenant_id
        and event.occurred_at >= p_from and event.occurred_at < p_to
        and event.queue is not null
      group by event.queue
    ) as q;

    select jsonb_build_object(
      'queued', count(*) filter (where kind in ('QUEUED', 'REOPENED')),
      'replied', count(*) filter (where kind = 'REPLIED'),
      'resolved', count(*) filter (where kind = 'RESOLVED'),
      'returnedToAi', count(*) filter (where kind = 'RETURNED_TO_AI'),
      'slaBreaches', count(*) filter (where kind = 'SLA_BREACHED'),
      'avgWaitSeconds', round(avg(wait_seconds) filter (where kind = 'REPLIED')),
      'withinSlaPct', round(100.0 * count(*) filter (where kind = 'REPLIED' and within_sla)
        / nullif(count(*) filter (where kind = 'REPLIED'), 0))
    )
    into v_totals
    from public.whatsapp_desk_events
    where tenant_id = p_tenant_id and occurred_at >= p_from and occurred_at < p_to;
  end if;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'scope', case when v_only is null then 'team' else 'me' end,
    'people', v_people,
    'queues', coalesce(v_queues, '[]'::jsonb),
    'totals', coalesce(v_totals, '{}'::jsonb)
  );
end;
$$;

-- 14. Rotina de 1 em 1 minuto -----------------------------------------------
-- Prazo estourado vira evento; adiadas voltam; sem resposta do contato por
-- `auto_resolve_hours` resolve sozinha; a fila parada é distribuída.
create or replace function public.desk_sweep()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_breached integer := 0;
  v_woke integer := 0;
  v_resolved integer := 0;
  v_tenant text;
  r record;
begin
  with breached as (
    update public.whatsapp_conversations
    set sla_breached = true
    where desk_status = 'ABERTA'
      and waiting_since is not null
      and sla_due_at < now()
      and not sla_breached
    returning tenant_id, id, queue, assigned_to
  )
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, assignee_id)
  select tenant_id, id, 'SLA_BREACHED', queue, assigned_to from breached;
  get diagnostics v_breached = row_count;

  for r in
    select id, tenant_id, queue from public.whatsapp_conversations
    where desk_status = 'PENDENTE' and snoozed_until is not null and snoozed_until <= now()
    limit 500
  loop
    update public.whatsapp_conversations
    set desk_status = 'ABERTA', snoozed_until = null, waiting_since = now(),
        sla_due_at = private.desk_sla_due(r.tenant_id, coalesce(r.queue, 'VENDAS'), now()),
        sla_breached = false
    where id = r.id;
    insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue)
    values (r.tenant_id, r.id, 'QUEUED', r.queue);
    v_woke := v_woke + 1;
  end loop;

  with stale as (
    update public.whatsapp_conversations as conversation
    set desk_status = 'RESOLVIDA', resolved_at = now(), waiting_since = null, sla_due_at = null
    where conversation.desk_status in ('ABERTA', 'PENDENTE')
      and conversation.waiting_since is null
      and conversation.snoozed_until is null
      and conversation.last_message_direction = 'out'
      and conversation.last_message_at < now() - make_interval(
        hours => (private.desk_settings_for(conversation.tenant_id)).auto_resolve_hours
      )
    returning conversation.tenant_id, conversation.id, conversation.queue, conversation.assigned_to
  )
  insert into public.whatsapp_desk_events (tenant_id, conversation_id, kind, queue, assignee_id)
  select tenant_id, id, 'RESOLVED', queue, assigned_to from stale;
  get diagnostics v_resolved = row_count;

  for v_tenant in
    select distinct tenant_id from public.whatsapp_conversations
    where desk_status = 'ABERTA' and assigned_to is null
  loop
    perform private.desk_distribute(v_tenant);
  end loop;

  return jsonb_build_object('breached', v_breached, 'woke', v_woke, 'resolved', v_resolved);
end;
$$;

do $cron$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wisewolf-desk-sweep', '* * * * *', 'select public.desk_sweep();');
  end if;
end $cron$;

-- 15. RLS --------------------------------------------------------------------
alter table public.whatsapp_desk_settings enable row level security;
alter table public.whatsapp_desk_members enable row level security;
alter table public.whatsapp_desk_quick_replies enable row level security;
alter table public.whatsapp_desk_events enable row level security;
alter table public.whatsapp_desk_reviews enable row level security;
alter table public.crm_lead_activities enable row level security;

revoke all on public.whatsapp_desk_settings, public.whatsapp_desk_members,
  public.whatsapp_desk_quick_replies, public.whatsapp_desk_events,
  public.whatsapp_desk_reviews, public.crm_lead_activities
  from public, anon, authenticated;
grant select on public.whatsapp_desk_members, public.whatsapp_desk_events,
  public.whatsapp_desk_reviews, public.crm_lead_activities to authenticated;
grant all on public.whatsapp_desk_settings, public.whatsapp_desk_members,
  public.whatsapp_desk_quick_replies, public.whatsapp_desk_events,
  public.whatsapp_desk_reviews, public.crm_lead_activities to service_role;

drop policy if exists whatsapp_desk_members_read on public.whatsapp_desk_members;
create policy whatsapp_desk_members_read on public.whatsapp_desk_members
for select to authenticated
using (private.desk_actor_kind((select auth.uid()), tenant_id) is not null);

drop policy if exists whatsapp_desk_events_manager_read on public.whatsapp_desk_events;
create policy whatsapp_desk_events_manager_read on public.whatsapp_desk_events
for select to authenticated
using (private.desk_actor_kind((select auth.uid()), tenant_id) = 'MANAGER');

drop policy if exists whatsapp_desk_reviews_read on public.whatsapp_desk_reviews;
create policy whatsapp_desk_reviews_read on public.whatsapp_desk_reviews
for select to authenticated
using (
  private.desk_actor_kind((select auth.uid()), tenant_id) = 'MANAGER'
  or (assignee_id = (select auth.uid())
      and private.desk_actor_kind((select auth.uid()), tenant_id) = 'SELLER')
);

drop policy if exists crm_lead_activities_read on public.crm_lead_activities;
create policy crm_lead_activities_read on public.crm_lead_activities
for select to authenticated
using (
  private.desk_actor_kind((select auth.uid()), tenant_id) = 'MANAGER'
  or (owner_id = (select auth.uid())
      and private.desk_actor_kind((select auth.uid()), tenant_id) = 'SELLER')
);

-- Recorte do vendedor: RESTRITIVAS, somam (AND) às permissivas que já existem.
drop policy if exists whatsapp_conversations_desk_scope on public.whatsapp_conversations;
create policy whatsapp_conversations_desk_scope on public.whatsapp_conversations
as restrictive for select to authenticated
using (private.desk_conversation_visible((select auth.uid()), tenant_id, assigned_to, queue, desk_status));

drop policy if exists whatsapp_messages_desk_scope on public.whatsapp_messages;
create policy whatsapp_messages_desk_scope on public.whatsapp_messages
as restrictive for select to authenticated
using (private.desk_message_visible((select auth.uid()), tenant_id, conversation_id));

-- 16. Permissões das funções -------------------------------------------------
revoke all on function private.desk_actor_base(uuid, text) from public, anon;
revoke all on function private.desk_actor_kind(uuid, text) from public, anon;
revoke all on function private.desk_conversation_visible(uuid, text, uuid, text, text) from public, anon;
revoke all on function private.desk_message_visible(uuid, text, uuid) from public, anon;
revoke all on function private.desk_can_work(uuid, text, uuid) from public, anon;
grant execute on function private.desk_actor_base(uuid, text) to authenticated, service_role;
grant execute on function private.desk_actor_kind(uuid, text) to authenticated, service_role;
grant execute on function private.desk_conversation_visible(uuid, text, uuid, text, text) to authenticated, service_role;
grant execute on function private.desk_message_visible(uuid, text, uuid) to authenticated, service_role;
grant execute on function private.desk_can_work(uuid, text, uuid) to authenticated, service_role;

revoke all on function public.desk_actor_can_work(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.desk_actor_can_work(uuid, text, uuid) to service_role;
revoke all on function public.desk_sweep() from public, anon, authenticated;
grant execute on function public.desk_sweep() to service_role;

do $grants$
declare
  f text;
begin
  foreach f in array array[
    'public.desk_take(text, uuid)',
    'public.desk_pull_next(text)',
    'public.desk_transfer(text, uuid, uuid, text)',
    'public.desk_return_to_ai(text, uuid)',
    'public.desk_resolve(text, uuid)',
    'public.desk_reopen(text, uuid)',
    'public.desk_snooze(text, uuid, timestamptz)',
    'public.desk_set_meta(text, uuid, text, text[])',
    'public.desk_team(text)',
    'public.desk_save_member(text, uuid, text[], boolean, boolean, integer)',
    'public.desk_set_my_availability(text, boolean)',
    'public.desk_save_settings(text, text, jsonb, jsonb, integer, jsonb)',
    'public.desk_quick_replies(text)',
    'public.desk_save_my_quick_replies(text, jsonb)',
    'public.desk_set_lead_owner(text, uuid, uuid)',
    'public.desk_save_activity(text, uuid, uuid, text, text, text, timestamptz, integer, text, uuid)',
    'public.desk_set_activity_done(text, uuid, boolean)',
    'public.desk_delete_activity(text, uuid)',
    'public.desk_report(text, timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $grants$;
