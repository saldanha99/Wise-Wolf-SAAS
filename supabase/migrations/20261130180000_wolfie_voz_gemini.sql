-- Wolfie ao vivo pelo Gemini Live (decisão do Vinícius, 30/11/2026): Gemini 3.1 Flash Live é o principal,
-- gpt-realtime-2.1-mini a reserva automática, o modelo completo fica no interruptor. Aditivo e reexecutável.
--   * wolfie_realtime_settings.provider: GEMINI | OPENAI_MINI | OPENAI_FULL (model_mode segue em sincronia).
--   * Resposta até 200 tokens (padrão novo).
--   * private.wolfie_voice_tickets: bilhete de uso único (60 s) que liga o navegador ao servidor de voz
--     (container wolfie-voice-server). O banco guarda só o sha256; instruções e travas ficam no servidor.
--   * Duração: toda concessão encerrada soma os segundos em wolfie_sessions.duration_seconds (antes ficava 0).
--   * A ociosidade do Gemini é vigiada pelo próprio servidor de voz; o cron de ociosidade só olha a OpenAI.

alter table public.wolfie_realtime_settings add column if not exists provider text not null default 'GEMINI';
do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'wolfie_realtime_settings_provider_check') then
    alter table public.wolfie_realtime_settings add constraint wolfie_realtime_settings_provider_check
      check (provider in ('GEMINI', 'OPENAI_MINI', 'OPENAI_FULL'));
  end if;
end
$c$;
alter table public.wolfie_realtime_settings alter column max_output_tokens set default 200;
update public.wolfie_realtime_settings set max_output_tokens = 200 where max_output_tokens = 300 and updated_by is null;

create table if not exists private.wolfie_voice_tickets (
  token_hash text primary key,
  grant_id uuid not null references public.wolfie_live_grants(id) on delete cascade,
  tenant_id text not null,
  student_id uuid not null,
  session_id uuid not null,
  instructions text not null,
  config jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
revoke all on table private.wolfie_voice_tickets from public, anon, authenticated;

create or replace function public.wolfie_voice_ticket_create(p_token_hash text, p_grant_id uuid, p_tenant_id text, p_student_id uuid,
                                                             p_session_id uuid, p_instructions text, p_config jsonb)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_ticket' using errcode = '22023'; end if;
  delete from private.wolfie_voice_tickets where expires_at < now() - interval '1 day';
  insert into private.wolfie_voice_tickets (token_hash, grant_id, tenant_id, student_id, session_id, instructions, config, expires_at)
  values (p_token_hash, p_grant_id, p_tenant_id, p_student_id, p_session_id, left(p_instructions, 20000), coalesce(p_config, '{}'::jsonb),
          now() + interval '60 seconds');
  return true;
end $$;

-- Uso único: o servidor de voz troca o bilhete pelos dados da conversa.
create or replace function public.wolfie_voice_ticket_claim(p_token_hash text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare t private.wolfie_voice_tickets%rowtype; g public.wolfie_live_grants%rowtype;
begin
  update private.wolfie_voice_tickets set claimed_at = now()
   where token_hash = p_token_hash and claimed_at is null and expires_at > now()
  returning * into t;
  if not found then return jsonb_build_object('ok', false, 'reason', 'ticket_invalid'); end if;
  select * into g from public.wolfie_live_grants where id = t.grant_id;
  if g.status <> 'ACTIVE' or g.lease_expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'grant_not_active'); end if;
  return jsonb_build_object('ok', true, 'grant_id', t.grant_id, 'tenant_id', t.tenant_id, 'student_id', t.student_id,
    'session_id', t.session_id, 'instructions', t.instructions, 'config', t.config,
    'max_seconds', greatest(0, floor(extract(epoch from (g.lease_expires_at - now()))))::int);
end $$;

revoke all on function public.wolfie_voice_ticket_create(text, uuid, text, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.wolfie_voice_ticket_claim(text) from public, anon, authenticated;
grant execute on function public.wolfie_voice_ticket_create(text, uuid, text, uuid, uuid, text, jsonb) to service_role;
grant execute on function public.wolfie_voice_ticket_claim(text) to service_role;

-- Duração da conversa: soma o consumido de cada concessão encerrada.
create or replace function private.wolfie_live_grant_add_duration()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status in ('SETTLED', 'EXPIRED') and old.status not in ('SETTLED', 'EXPIRED') and coalesce(new.consumed_seconds, 0) > 0 then
    update public.wolfie_sessions set duration_seconds = coalesce(duration_seconds, 0) + new.consumed_seconds where id = new.session_id;
  end if;
  return new;
exception when others then
  raise warning '[wolfie duração] %', sqlerrm;  -- nunca derruba o encerramento
  return new;
end $$;
drop trigger if exists zz_wolfie_live_grant_add_duration on public.wolfie_live_grants;
create trigger zz_wolfie_live_grant_add_duration after update of status on public.wolfie_live_grants
  for each row execute function private.wolfie_live_grant_add_duration();

-- Ociosidade: o cron só cuida da OpenAI (o servidor de voz encerra o Gemini sozinho).
create or replace function private.wolfie_live_close_idle()
returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  with idle as (
    select g.id
      from public.wolfie_live_grants g
      left join public.wolfie_realtime_settings s on s.tenant_id = g.tenant_id
     where g.status = 'ACTIVE' and g.started_at is not null and g.lease_expires_at > now()
       and coalesce(g.provider_call_id, '') not like 'gemini-%'
       and greatest(g.started_at,
                    coalesce((select max(t.created_at) from public.wolfie_turns t where t.session_id = g.session_id), g.started_at))
           < now() - make_interval(secs => coalesce(s.idle_seconds, 75))
  )
  update public.wolfie_live_grants g set lease_expires_at = now(), updated_at = now()
    from idle where g.id = idle.id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.wolfie_live_close_idle() from public, anon, authenticated;

create or replace function public.wolfie_realtime_settings_get(p_tenant text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return jsonb_build_object('provider', 'GEMINI', 'model_mode', 'MINI', 'daily_cap_minutes', 20, 'idle_seconds', 75, 'max_output_tokens', 200)
         || coalesce((select to_jsonb(s) - 'tenant_id' - 'updated_by' from public.wolfie_realtime_settings s where s.tenant_id = v_tenant), '{}'::jsonb);
end $$;

create or replace function public.wolfie_realtime_settings_save(p_settings jsonb, p_tenant text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant); v_old jsonb; v_row public.wolfie_realtime_settings%rowtype;
        v_provider text := coalesce(nullif(p_settings->>'provider', ''),
                                    case when p_settings->>'model_mode' = 'FULL' then 'OPENAI_FULL' when p_settings->>'model_mode' = 'MINI' then 'OPENAI_MINI' end,
                                    'GEMINI');
begin
  select to_jsonb(s) into v_old from public.wolfie_realtime_settings s where s.tenant_id = v_tenant;
  insert into public.wolfie_realtime_settings as s (tenant_id, provider, model_mode, daily_cap_minutes, idle_seconds, max_output_tokens, updated_at, updated_by)
  values (v_tenant, v_provider, case when v_provider = 'OPENAI_FULL' then 'FULL' else 'MINI' end,
          coalesce((p_settings->>'daily_cap_minutes')::int, 20),
          coalesce((p_settings->>'idle_seconds')::int, 75),
          coalesce((p_settings->>'max_output_tokens')::int, 200),
          now(), auth.uid())
  on conflict (tenant_id) do update set provider = excluded.provider, model_mode = excluded.model_mode,
         daily_cap_minutes = excluded.daily_cap_minutes, idle_seconds = excluded.idle_seconds,
         max_output_tokens = excluded.max_output_tokens, updated_at = now(), updated_by = auth.uid()
  returning * into v_row;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, old_values, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'wolfie_realtime_settings_saved', 'wolfie_realtime_settings', v_tenant,
          v_old, to_jsonb(v_row) - 'tenant_id');
  return jsonb_build_object('ok', true);
exception when check_violation then
  raise exception 'Valor fora da faixa permitida' using errcode = '22023';
end $$;
