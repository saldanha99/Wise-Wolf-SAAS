-- Troca de professor: aplica sozinha depois do termo assinado (30/11/2026,
-- pedido do Vinícius: "tudo no automático depois de assinado o termo").
--
-- Antes: o gatilho zz_student_term_apply_transfer tentava aceitar e aplicar a
-- troca quando o termo executava, mas engolia qualquer erro com um WARNING (e o
-- banco só registra FATAL): a troca da Milena (b056b477) ficou PENDING de 26/11
-- a 30/11 sem ninguém saber. E o aviso "Tudo assinado" ao novo professor saía
-- com a agenda em branco ("📅 , a partir de"), porque passava os horários da
-- troca (day_of_week/time_slot) para a função de agenda do termo (day/time).
--
-- Agora:
--  1. private.teacher_transfer_auto_apply(troca, origem): uma regra só,
--     idempotente. Exige o termo da troca EXECUTED (escola + novo professor; a
--     família só quando o fluxo do termo pede). Aceita e aplica com a mesma
--     public.apply_teacher_transfer da aplicação manual. Data futura: fica
--     ACCEPTED e a rotina diária aplica no dia. Registra em audit_logs
--     (teacher_transfer_auto_applied / _accepted / _apply_failed). Falhou
--     (conflito de agenda, termo que deixou de valer, aluno mudou): nada é
--     aplicado e a gestão recebe UM aviso por motivo no grupo da direção.
--  2. O gatilho do termo chama essa regra; a varredura de hora em hora
--     (wisewolf-teacher-transfer-auto-apply) pega troca PENDING com termo
--     executado que o gatilho não aplicou (ex.: professor aceitou o contrato
--     geral depois).
--  3. private.teacher_transfer_agenda_text: "terças e quintas às 10:00".
--
-- Fora (documentado no CLAUDE.md): mudar a data de início da troca invalida o
-- termo assinado (student_term_source_valid compara cutover_date com
-- starts_on). É de propósito: a data de início está no texto assinado.
--
-- Teste: supabase/tests/troca_de_professor_aplica_apos_termo.sql.

create or replace function private.teacher_transfer_agenda_text(p_slots jsonb)
returns text
language sql
immutable
set search_path to ''
as $function$
  with raw as (
    select s->>'day_of_week' as day_name, left(s->>'time_slot', 5) as hora
      from jsonb_array_elements(
        case when jsonb_typeof(p_slots) = 'array' then p_slots else '[]'::jsonb end
      ) as s
  ), days as (
    select distinct
           case day_name when 'Segunda' then 1 when 'Terça' then 2 when 'Quarta' then 3
             when 'Quinta' then 4 when 'Sexta' then 5 when 'Sábado' then 6 when 'Domingo' then 7 end as ord,
           case day_name when 'Segunda' then 'segundas' when 'Terça' then 'terças' when 'Quarta' then 'quartas'
             when 'Quinta' then 'quintas' when 'Sexta' then 'sextas' when 'Sábado' then 'sábados' when 'Domingo' then 'domingos' end as dia,
           hora
      from raw
  ), grouped as (
    select hora, array_agg(dia order by ord) as dias, min(ord) as first_day
      from days
     where dia is not null and hora ~ '^[0-2][0-9]:[0-5][0-9]$'
     group by hora
  )
  select coalesce(string_agg(
           case when cardinality(dias) = 1 then dias[1]
                else array_to_string(dias[1:cardinality(dias) - 1], ', ') || ' e ' || dias[cardinality(dias)]
           end || ' às ' || hora,
           '; ' order by first_day, hora), '')
    from grouped;
$function$;

create or replace function private.teacher_transfer_failure_text(p_error text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case
    when p_error ilike '%schedule_conflict%' then 'o novo professor já tem aula ou compromisso em um dos horários'
    when p_error ilike '%student_changed%' then 'o professor do aluno mudou ou o aluno não está ativo'
    when p_error ilike '%frequency_changed%' then 'a quantidade de aulas fixas do aluno mudou'
    when p_error ilike '%tenant_mismatch%' or p_error ilike '%primary_tenant_required%' then 'aluno ou professor inativo nesta escola'
    when p_error ilike '%active_teacher_transfer_exists%' then 'já existe outra troca em andamento para este aluno'
    when p_error ilike '%Termo individual%' then 'o termo assinado não vale mais para esta troca (horários, data ou cadastro do professor mudaram)'
    when p_error ilike '%invalid_teacher_transfer_slots%' then 'os horários da troca são inválidos'
    else left(coalesce(p_error, 'erro desconhecido'), 200)
  end;
$function$;

create or replace function private.teacher_transfer_auto_apply(p_transfer uuid, p_origin text default 'manual')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  t public.teacher_transfers%rowtype;
  v_err text;
  v_status text;
  v_state text;
  v_action text;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_student text;
  v_from text;
  v_to text;
  v_first_failure boolean := false;
begin
  select * into t from public.teacher_transfers where id = p_transfer for update;
  if not found then
    return jsonb_build_object('ok', false, 'state', 'not_found');
  end if;
  if t.status = 'APPLIED' then
    return jsonb_build_object('ok', true, 'state', 'already_applied');
  end if;
  if t.status not in ('PENDING', 'ACCEPTED') then
    return jsonb_build_object('ok', false, 'state', 'not_active', 'status', t.status);
  end if;
  -- A saída de professor tem fluxo próprio (departure_apply_on_term_executed).
  if exists (select 1 from public.teacher_departure_offers o where o.transfer_id = t.id) then
    return jsonb_build_object('ok', false, 'state', 'departure_flow');
  end if;
  if private.student_term_required(t.tenant_id, null)
     and not exists (
       select 1 from private.teacher_student_terms tt
        where tt.source_kind = 'TRANSFER' and tt.source_id = t.id
          and tt.teacher_id = t.to_teacher_id and tt.tenant_id = t.tenant_id
          and tt.status = 'EXECUTED' and tt.retired_at is null)
  then
    return jsonb_build_object('ok', false, 'state', 'term_pending');
  end if;

  -- Age como o sistema (sem a identidade de quem assinou por último).
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    update public.teacher_transfers
       set status = 'ACCEPTED', decided_at = coalesce(decided_at, now())
     where id = t.id and status = 'PENDING';
    perform public.apply_teacher_transfer(t.id);
  exception when others then
    v_err := sqlerrm;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);

  select status into v_status from public.teacher_transfers where id = t.id;

  if v_err is null then
    v_state := case when v_status = 'APPLIED' then 'applied' else 'accepted' end;
    v_action := case when v_status = 'APPLIED' then 'teacher_transfer_auto_applied' else 'teacher_transfer_auto_accepted' end;
    if not exists (select 1 from public.audit_logs where action = v_action and resource_id = t.id::text) then
      insert into public.audit_logs(tenant_id, user_role, action, resource_type, resource_id, new_values)
      values (t.tenant_id, 'SYSTEM', v_action, 'teacher_transfers', t.id::text,
              jsonb_build_object('origin', p_origin, 'status', v_status, 'student_id', t.student_id,
                                 'from_teacher_id', t.from_teacher_id, 'to_teacher_id', t.to_teacher_id,
                                 'cutover_date', t.cutover_date));
    end if;
    return jsonb_build_object('ok', true, 'state', v_state, 'status', v_status);
  end if;

  -- Falhou: nada foi aplicado (o bloco acima desfez tudo). Um registro e um
  -- aviso à gestão por motivo; a varredura tenta de novo sem repetir o aviso.
  if not exists (
    select 1 from public.audit_logs
     where action = 'teacher_transfer_auto_apply_failed' and resource_id = t.id::text
       and new_values->>'error' = v_err)
  then
    v_first_failure := true;
    insert into public.audit_logs(tenant_id, user_role, action, resource_type, resource_id, new_values)
    values (t.tenant_id, 'SYSTEM', 'teacher_transfer_auto_apply_failed', 'teacher_transfers', t.id::text,
            jsonb_build_object('origin', p_origin, 'error', v_err, 'status', v_status));
  end if;

  if v_first_failure then
    begin
      select full_name into v_student from public.profiles where id = t.student_id;
      select full_name into v_from from public.profiles where id = t.from_teacher_id;
      select full_name into v_to from public.profiles where id = t.to_teacher_id;
      perform private.notify_management_group(
        t.tenant_id, t.student_id, t.to_teacher_id, t.id,
        format('teacher-transfer:%s:auto-apply-failed:%s', t.id, left(md5(v_err), 12)),
        format(E'⚠️ Troca de professor assinada, mas NÃO aplicada: *%s* (%s → %s, a partir de %s).\nMotivo: %s.\nConfira a agenda do novo professor e aplique pela ficha do aluno.',
               coalesce(btrim(v_student), 'aluno'), coalesce(split_part(btrim(v_from), ' ', 1), '—'),
               coalesce(split_part(btrim(v_to), ' ', 1), '—'), to_char(t.cutover_date, 'DD/MM'),
               private.teacher_transfer_failure_text(v_err)));
    exception when others then
      raise warning '[troca de professor] aviso à gestão falhou para %: %', t.id, sqlerrm;
    end;
  end if;

  return jsonb_build_object('ok', false, 'state', 'failed', 'status', v_status, 'error', v_err);
end;
$function$;

create or replace function private.student_term_apply_transfer_on_executed()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare r jsonb;
begin
  if new.status is distinct from 'EXECUTED' or old.status is not distinct from 'EXECUTED'
     or new.source_kind <> 'TRANSFER' then
    return null;
  end if;
  begin
    r := private.teacher_transfer_auto_apply(new.source_id, 'term_executed');
    if r->>'state' in ('applied', 'accepted') then
      insert into private.teacher_student_term_events(term_id, actor_id, event, content_hash, details)
      values (new.id, null, 'TRANSFER_APPLIED_AUTOMATICALLY', new.content_hash,
              jsonb_build_object('transfer_id', new.source_id, 'state', r->>'state'));
    end if;
  exception when others then
    -- A assinatura nunca cai por causa da aplicação; a varredura tenta de novo.
    raise warning '[termo individual] troca % não aplicada após o termo: %', new.source_id, sqlerrm;
  end;
  return null;
end;
$function$;

create or replace function private.teacher_transfer_auto_apply_sweep()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare r record; n integer := 0; res jsonb;
begin
  for r in
    select t.id
      from public.teacher_transfers t
     where t.status = 'PENDING'
       and exists (
         select 1 from private.teacher_student_terms tt
          where tt.source_kind = 'TRANSFER' and tt.source_id = t.id
            and tt.teacher_id = t.to_teacher_id and tt.tenant_id = t.tenant_id
            and tt.status = 'EXECUTED' and tt.retired_at is null)
     order by t.created_at, t.id
  loop
    begin
      res := private.teacher_transfer_auto_apply(r.id, 'sweep');
      if res->>'state' in ('applied', 'accepted') then n := n + 1; end if;
    exception when others then
      raise warning '[troca de professor] varredura falhou para %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$function$;

-- O aviso "Tudo assinado" ao novo professor: agenda legível (remendo por âncora).
do $patch$
declare
  d text := pg_get_functiondef('private.teacher_transfer_applied_notify_teachers()'::regprocedure);
  a text := 'private.student_term_agenda_text(new.proposed_slots)';
begin
  if position('private.teacher_transfer_agenda_text' in d) > 0 then
    return;
  end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then
    raise exception 'âncora da agenda não encontrada em teacher_transfer_applied_notify_teachers';
  end if;
  execute replace(d, a,
    'coalesce(nullif(private.teacher_transfer_agenda_text(new.proposed_slots),''''),''mesmos dias e horários'')');
end
$patch$;

do $permissions$
declare f text;
begin
  foreach f in array array[
    'private.teacher_transfer_agenda_text(jsonb)',
    'private.teacher_transfer_failure_text(text)',
    'private.teacher_transfer_auto_apply(uuid,text)',
    'private.student_term_apply_transfer_on_executed()',
    'private.teacher_transfer_auto_apply_sweep()'
  ] loop
    execute format('alter function %s owner to postgres', f);
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end
$permissions$;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wisewolf-teacher-transfer-auto-apply', '41 * * * *',
      'select private.teacher_transfer_auto_apply_sweep();');
  end if;
end
$cron$;
