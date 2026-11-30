-- Wolfie ao vivo: modelo mini com interruptor e travas de custo (decisão do Vinícius, 30/11/2026).
-- Aditivo e reexecutável. Nada aqui chama a OpenAI.
--   * wolfie_realtime_settings: modelo (MINI | FULL), teto de minutos por aluno por dia,
--     encerramento por ociosidade e teto de tokens da resposta. Sem linha = padrão do código
--     (mini, 20 min/dia, 75 s, 300 tokens).
--   * wolfie_live_seconds_today: quanto o aluno já usou hoje (dia de São Paulo).
--   * private.wolfie_live_close_idle: a cada 15 s, a sessão ativa sem nenhuma fala registrada
--     há mais de idle_seconds tem a concessão vencida agora; a limpeza que já existe
--     (wisewolf-live-grant-cleanup, a cada 10 s) desliga a chamada na OpenAI.

create table if not exists public.wolfie_realtime_settings (
  tenant_id text primary key references public.tenants(id) on delete cascade,
  model_mode text not null default 'MINI' check (model_mode in ('MINI', 'FULL')),
  daily_cap_minutes integer not null default 20 check (daily_cap_minutes between 0 and 240),
  idle_seconds integer not null default 75 check (idle_seconds between 30 and 600),
  max_output_tokens integer not null default 300 check (max_output_tokens between 100 and 1024),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.wolfie_realtime_settings enable row level security;
revoke all on table public.wolfie_realtime_settings from public, anon, authenticated;

insert into public.wolfie_realtime_settings (tenant_id)
select id from public.tenants where id = 'school-wise-wolf'
on conflict (tenant_id) do nothing;

-- Leitura da edge (service_role). Sem linha: objeto vazio → padrão do código.
create or replace function public.wolfie_realtime_settings_for(p_tenant_id text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select to_jsonb(s) - 'tenant_id' - 'updated_by' from public.wolfie_realtime_settings s
                    where s.tenant_id = p_tenant_id), '{}'::jsonb);
$$;
revoke all on function public.wolfie_realtime_settings_for(text) from public, anon, authenticated;
grant execute on function public.wolfie_realtime_settings_for(text) to service_role;

-- Segundos já usados hoje: concessões encerradas contam o consumido; as vivas contam o reservado.
create or replace function public.wolfie_live_seconds_today(p_tenant_id text, p_student_id uuid)
returns integer language sql stable security definer set search_path to '' as $$
  select coalesce(sum(case when g.status in ('SETTLED', 'EXPIRED') then g.consumed_seconds
                           when g.status in ('RESERVED', 'ACTIVE', 'CLOSING') then g.reserved_seconds
                           else 0 end), 0)::integer
    from public.wolfie_live_grants g
   where g.tenant_id = p_tenant_id and g.student_id = p_student_id
     and g.created_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo');
$$;
revoke all on function public.wolfie_live_seconds_today(text, uuid) from public, anon, authenticated;
grant execute on function public.wolfie_live_seconds_today(text, uuid) to service_role;

create or replace function private.wolfie_live_close_idle()
returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  with idle as (
    select g.id
      from public.wolfie_live_grants g
      left join public.wolfie_realtime_settings s on s.tenant_id = g.tenant_id
     where g.status = 'ACTIVE' and g.started_at is not null and g.lease_expires_at > now()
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

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'wisewolf-wolfie-live-idle') then
      perform cron.unschedule('wisewolf-wolfie-live-idle');
    end if;
    perform cron.schedule('wisewolf-wolfie-live-idle', '15 seconds', 'select private.wolfie_live_close_idle();');
  end if;
end
$cron$;

-- Tela da direção (Relatórios → Financeiro → Custo de IA).
create or replace function public.wolfie_realtime_settings_get(p_tenant text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant);
begin
  return jsonb_build_object('model_mode', 'MINI', 'daily_cap_minutes', 20, 'idle_seconds', 75, 'max_output_tokens', 300)
         || coalesce((select to_jsonb(s) - 'tenant_id' - 'updated_by' from public.wolfie_realtime_settings s where s.tenant_id = v_tenant), '{}'::jsonb);
end $$;

create or replace function public.wolfie_realtime_settings_save(p_settings jsonb, p_tenant text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_tenant text := private.finance_director_tenant(p_tenant); v_old jsonb; v_row public.wolfie_realtime_settings%rowtype;
begin
  select to_jsonb(s) into v_old from public.wolfie_realtime_settings s where s.tenant_id = v_tenant;
  insert into public.wolfie_realtime_settings as s (tenant_id, model_mode, daily_cap_minutes, idle_seconds, max_output_tokens, updated_at, updated_by)
  values (v_tenant,
          coalesce(nullif(p_settings->>'model_mode', ''), 'MINI'),
          coalesce((p_settings->>'daily_cap_minutes')::int, 20),
          coalesce((p_settings->>'idle_seconds')::int, 75),
          coalesce((p_settings->>'max_output_tokens')::int, 300),
          now(), auth.uid())
  on conflict (tenant_id) do update set model_mode = excluded.model_mode, daily_cap_minutes = excluded.daily_cap_minutes,
         idle_seconds = excluded.idle_seconds, max_output_tokens = excluded.max_output_tokens,
         updated_at = now(), updated_by = auth.uid()
  returning * into v_row;
  insert into public.audit_logs (tenant_id, user_id, user_role, action, resource_type, resource_id, old_values, new_values)
  values (v_tenant, auth.uid(), public._my_role(), 'wolfie_realtime_settings_saved', 'wolfie_realtime_settings', v_tenant,
          v_old, to_jsonb(v_row) - 'tenant_id');
  return jsonb_build_object('ok', true);
exception when check_violation then
  raise exception 'Valor fora da faixa permitida' using errcode = '22023';
end $$;

revoke all on function public.wolfie_realtime_settings_get(text) from public, anon;
revoke all on function public.wolfie_realtime_settings_save(jsonb, text) from public, anon;
grant execute on function public.wolfie_realtime_settings_get(text) to authenticated, service_role;
grant execute on function public.wolfie_realtime_settings_save(jsonb, text) to authenticated, service_role;
