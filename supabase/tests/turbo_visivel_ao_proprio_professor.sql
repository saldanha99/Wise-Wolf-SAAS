-- Turbo visível ao próprio professor (migration 20261201200000).
-- Professor lê o próprio status (não "sem_permissao"), não lê o de outro, não chama
-- teacher_turbo_status_at; direção continua lendo todos; potencial com Turbo usa a
-- carteira mínima de 7 na Wise Wolf. Roda dentro da transação; nada sai dela.
begin;

do $test$
declare
  v_tenant text := 'school-wise-wolf';
  v_admin uuid;
  v_teacher uuid;
  v_other uuid;
  v_student uuid;
  v_res jsonb;
  v_proj jsonb;
  v_denied boolean;
  v_can_project boolean;
  v_rows integer;
  r record;
begin
  select p.id into v_admin from public.profiles p
   where p.role = 'SCHOOL_ADMIN' and p.tenant_id = v_tenant
     and private.active_tenant_id(p.id) = v_tenant
     and private.active_tenant_role(p.id) = 'SCHOOL_ADMIN'
   order by p.created_at limit 1;
  select p.id into v_teacher from public.profiles p
   where p.role = 'TEACHER' and p.tenant_id = v_tenant
     and lower(coalesce(p.lifecycle_status, 'active')) = 'active'
     and private.active_tenant_role(p.id) = 'TEACHER'
     and private.active_tenant_id(p.id) = v_tenant
   order by p.created_at limit 1;
  select p.id into v_other from public.profiles p
   where p.role = 'TEACHER' and p.tenant_id = v_tenant and p.id <> v_teacher
     and lower(coalesce(p.lifecycle_status, 'active')) = 'active'
   order by p.created_at limit 1;
  select p.id into v_student from public.profiles p
   where p.role = 'STUDENT' and p.tenant_id = v_tenant
     and private.active_tenant_role(p.id) = 'STUDENT'
   order by p.created_at limit 1;
  if v_admin is null or v_teacher is null or v_other is null then
    raise notice 'turbo_visivel_ao_proprio_professor: sem diretor e dois professores; pulado';
    return;
  end if;

  -- ── Professor ──
  perform set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  v_can_project := private.can_access_teacher_projection(v_teacher, null);
  set local role authenticated;

  v_res := public.teacher_turbo_status(v_teacher);
  if v_res ->> 'status' = 'UNKNOWN' or v_res ->> 'blocked_by' = 'sem_permissao'
     or v_res ->> 'scope' is distinct from 'rolling_30_days' or v_res ->> 'days_clean' is null then
    raise exception 'professor não leu o próprio Turbo: %', v_res;
  end if;

  v_res := public.teacher_turbo_status(v_other);
  if v_res ->> 'blocked_by' is distinct from 'sem_permissao' or v_res ? 'days_clean' then
    raise exception 'professor leu o Turbo de outro professor: %', v_res;
  end if;

  v_denied := false;
  begin
    perform public.teacher_turbo_status_at(v_other, current_date);
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'teacher_turbo_status_at continua aberta para authenticated';
  end if;

  -- Card do professor: teacher_pay_projection traz o Turbo de verdade.
  if v_can_project then
    v_proj := public.teacher_pay_projection(v_teacher);
    if v_proj -> 'turbo' ->> 'status' = 'UNKNOWN' or v_proj -> 'turbo' ->> 'days_clean' is null then
      raise exception 'projeção do professor sem o Turbo: %', v_proj -> 'turbo';
    end if;
  end if;
  reset role;

  -- ── Aluno não lê Turbo de professor ──
  if v_student is not null then
    perform set_config('request.jwt.claims',
      pg_catalog.jsonb_build_object('sub', v_student, 'role', 'authenticated')::text, true);
    set local role authenticated;
    v_res := public.teacher_turbo_status(v_teacher);
    reset role;
    if v_res ->> 'blocked_by' is distinct from 'sem_permissao' then
      raise exception 'aluno leu o Turbo do professor: %', v_res;
    end if;
  end if;

  -- ── Direção continua lendo todos ──
  perform set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.teacher_turbo_status(v_teacher);
  if v_res ->> 'status' = 'UNKNOWN' then
    raise exception 'direção perdeu o Turbo do professor: %', v_res;
  end if;
  v_res := public.teacher_turbo_status(v_other);
  if v_res ->> 'status' = 'UNKNOWN' then
    raise exception 'direção perdeu o Turbo do outro professor: %', v_res;
  end if;
  select count(*) into v_rows from public.list_teacher_turbo_overview() o where o.tenant_id = v_tenant;
  if v_rows < 2 then
    raise exception 'visão geral do Turbo da direção com % professores', v_rows;
  end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- ── Potencial com Turbo: carteira mínima 7 (era 10) ──
  for r in
    select p.id, (select count(*) from public.teacher_carteira(p.id))::int as ativos
      from public.profiles p
     where p.role = 'TEACHER' and p.tenant_id = v_tenant
       and lower(coalesce(p.lifecycle_status, 'active')) = 'active'
  loop
    v_proj := public.teacher_pay_projection_unchecked(r.id, pg_catalog.to_char(current_date, 'YYYY-MM'));
    if (v_proj ->> 'amount_potential_turbo')::numeric < (v_proj ->> 'amount_potential_base')::numeric then
      raise exception 'potencial com Turbo abaixo do base para %: %', r.id, v_proj;
    end if;
    if r.ativos < 7
       and (v_proj ->> 'amount_potential_turbo')::numeric <> (v_proj ->> 'amount_potential_base')::numeric then
      raise exception 'potencial com Turbo para carteira abaixo de 7 (%): %', r.ativos, v_proj;
    end if;
  end loop;
end;
$test$;

rollback;
