-- 27/11/2026 — Decisão do Vinícius: "Não precisa da escola assinar o termo. Eu
-- já estou de acordo. Se aluno e professor assinaram, já é matrícula fechada."
--
-- Motivo imediato: o celular cadastrado para a escola assinar era o número da
-- motofix-master (instância da MotoFix no mesmo servidor de WhatsApp). Os links
-- "Termo do aluno… para a escola assinar" caíam na atendente da MotoFix.
--
-- O que muda (só para escola com linha em private.student_term_school_auto_sign):
-- 1) quando o professor assina, a escola assina no MESMO instante, em nome do
--    diretor registrado aqui (evento SCHOOL_SIGNED_AUTO na trilha). Com a
--    família já confirmada (ou dispensada), o termo vira EXECUTED na hora;
-- 2) nenhum link de assinatura sai para a escola, nem lembrete;
-- 3) a escola não aparece como pendência (Central, sino, aviso de termo parado).
-- O texto, o hash e a assinatura do professor não mudam. Termo já assinado não
-- é tocado. Reexecutável.

create table if not exists private.student_term_school_auto_sign (
  tenant_id text primary key references public.tenants(id) on delete restrict,
  signer_id uuid not null references public.profiles(id) on delete restrict,
  decided_at timestamptz not null default pg_catalog.now(),
  note text not null
);
revoke all on private.student_term_school_auto_sign from public, anon, authenticated, service_role;

insert into private.student_term_school_auto_sign (tenant_id, signer_id, note)
select 'school-wise-wolf', p.id,
       'Vinícius (direção) em 27/11/2026: a escola está sempre de acordo; aluno e professor assinaram = matrícula fechada'
  from public.profiles p
 where p.id = '46cf4a8b-6d08-45f5-a533-fe0591a4ff58'::uuid
   and p.role = 'SCHOOL_ADMIN' and p.tenant_id = 'school-wise-wolf'
on conflict (tenant_id) do nothing;

create or replace function private.student_term_school_auto_signer(p_tenant text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select a.signer_id
    from private.student_term_school_auto_sign a
    join public.profiles p on p.id = a.signer_id
   where a.tenant_id = p_tenant
     and p.tenant_id = p_tenant
     and lower(coalesce(p.lifecycle_status, 'active')) = 'active';
$function$;
alter function private.student_term_school_auto_signer(text) owner to postgres;
revoke all on function private.student_term_school_auto_signer(text) from public, anon, authenticated, service_role;

-- Fase: com assinatura automática, a escola nunca é a etapa pendente.
create or replace function private.student_term_phase(p private.teacher_student_terms)
returns text
language sql
stable
set search_path = ''
as $function$
 select case when p.status<>'PROPOSED' then p.status
             when p.provider_identity is null then 'IDENTITY_PENDING'
             when p.school_signed_at is null and private.student_term_school_auto_signer(p.tenant_id) is null then 'SCHOOL_PENDING'
             when p.teacher_signed_at is null then 'TEACHER_PENDING'
             when p.family_confirmed_at is null then 'FAMILY_PENDING'
             else 'EXECUTED' end;
$function$;

create or replace function private.student_term_school_pending_count(p_tenant text)
returns integer
language sql
stable
security definer
set search_path = ''
as $function$
 select count(*)::integer from private.teacher_student_terms t
  where t.tenant_id=p_tenant and t.status='PROPOSED' and t.retired_at is null
    and t.school_signed_at is null and t.provider_identity is not null
    and private.student_term_school_auto_signer(p_tenant) is null;
$function$;

-- Remendos por âncora (as funções vivas têm outros remendos; não recriar inteiras).
do $patch$
declare s text; a text; b text;
begin
  -- 1) teacher_student_terms: a assinatura do professor leva a da escola junto.
  s := pg_get_functiondef('public.teacher_student_terms(text,uuid,jsonb)'::regprocedure);
  if strpos(s, 'school_auto_signer') = 0 then
    a := 'declare uid uuid:=auth.uid();';
    if strpos(s, a) = 0 then raise exception 'term_declare_anchor_changed'; end if;
    s := replace(s, a, 'declare v_auto uuid;uid uuid:=auth.uid();');
    a := 'update private.teacher_student_terms set teacher_signed_by=uid,teacher_signed_at=clock_timestamp(),teacher_typed_name=name,status=case when school_signed_at is not null and family_confirmed_at is not null then ''EXECUTED'' else status end,updated_at=now() where id=r.id;';
    if strpos(s, a) = 0 then raise exception 'term_teacher_sign_anchor_changed'; end if;
    b := 'v_auto:=case when r.school_signed_at is null then private.student_term_school_auto_signer(r.tenant_id) end;'
      || 'update private.teacher_student_terms set teacher_signed_by=uid,teacher_signed_at=clock_timestamp(),teacher_typed_name=name,'
      || 'school_signed_by=coalesce(school_signed_by,v_auto),'
      || 'school_signed_at=case when school_signed_at is null and v_auto is not null then clock_timestamp() else school_signed_at end,'
      || 'school_typed_name=case when school_signed_at is null and v_auto is not null then (select btrim(ap.full_name) from public.profiles ap where ap.id=v_auto) else school_typed_name end,'
      || 'status=case when (school_signed_at is not null or v_auto is not null) and family_confirmed_at is not null then ''EXECUTED'' else status end,updated_at=now() where id=r.id;'
      || 'if v_auto is not null then insert into private.teacher_student_term_events(term_id,actor_id,event,content_hash) values(r.id,v_auto,''SCHOOL_SIGNED_AUTO'',r.content_hash);end if;';
    s := replace(s, a, b);
    execute s;
  end if;

  -- 2) Nenhum link de assinatura para a escola.
  s := pg_get_functiondef('private.student_term_issue_link(uuid,text,boolean)'::regprocedure);
  if strpos(s, 'school_auto_signer') = 0 then
    a := 'if r.school_signed_at is not null or r.provider_identity is null then return false;end if;';
    if strpos(s, a) = 0 then raise exception 'term_school_link_anchor_changed'; end if;
    s := replace(s, a, 'if r.school_signed_at is not null or r.provider_identity is null or private.student_term_school_auto_signer(r.tenant_id) is not null then return false;end if;');
    execute s;
  end if;

  -- 3) O aviso de termo parado não cobra a escola.
  s := pg_get_functiondef('private.student_term_link_reminders()'::regprocedure);
  if strpos(s, 'school_auto_signer') = 0 then
    a := 'case when l.school_signed_at is null then ''assinatura da escola'' end';
    if strpos(s, a) = 0 then raise exception 'term_stale_anchor_changed'; end if;
    s := replace(s, a, 'case when l.school_signed_at is null and private.student_term_school_auto_signer(l.tenant_id) is null then ''assinatura da escola'' end');
    execute s;
  end if;
end;
$patch$;

-- Links de escola ainda abertos não valem mais.
update private.student_term_links k
   set revoked_at = pg_catalog.clock_timestamp()
  from private.teacher_student_terms t
 where t.id = k.term_id and k.signer = 'SCHOOL' and k.used_at is null and k.revoked_at is null
   and private.student_term_school_auto_signer(t.tenant_id) is not null;

-- ─────────────────────────────────────────────────────────────────────────────
-- Número de OUTRA instância do servidor de WhatsApp não recebe mensagem nossa.
-- O helper de envio (_shared/evolution-send.ts) recusa o destino que é o número
-- de outra instância (MotoFix e oficinas). Exceção explícita, por decisão da
-- direção: o número abaixo é ao mesmo tempo a instância motofix-demo e o
-- contato do responsável pelo aluno Theo Levi (confirmado em 27/11/2026).
-- Chave = DDD + últimos 8 dígitos (casa com e sem o 9º dígito).
create table if not exists private.whatsapp_cross_instance_allowlist (
  phone_key text primary key check (phone_key ~ '^[0-9]{10}$'),
  note text not null,
  created_at timestamptz not null default pg_catalog.now()
);
revoke all on private.whatsapp_cross_instance_allowlist from public, anon, authenticated, service_role;

insert into private.whatsapp_cross_instance_allowlist (phone_key, note)
values ('1281145599', 'Responsável do aluno Theo Levi; mesmo número da instância motofix-demo. Direção autorizou em 27/11/2026.')
on conflict (phone_key) do nothing;

create or replace function public.whatsapp_cross_instance_allowed(p_phone_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (select 1 from private.whatsapp_cross_instance_allowlist a where a.phone_key = p_phone_key);
$function$;
alter function public.whatsapp_cross_instance_allowed(text) owner to postgres;
revoke all on function public.whatsapp_cross_instance_allowed(text) from public, anon, authenticated;
grant execute on function public.whatsapp_cross_instance_allowed(text) to service_role;
