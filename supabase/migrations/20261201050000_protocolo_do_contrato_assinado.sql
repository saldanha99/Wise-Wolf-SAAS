-- Protocolo do contrato assinado pelo link do aluno.
-- O selo do PDF mostrava "Protocolo: PENDING" para quem ainda não tem assinatura
-- no Asaas (plano começa depois). O registro congelado da assinatura
-- (tenant_contract_records.id) já identifica o documento: a função passa a
-- devolvê-lo em `record_id`. Só acrescenta um campo; o resto é igual.
begin;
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
    'accepted_at', r.accepted_at, 'accepted_ip', r.accepted_ip, 'record_id', r.id);
end;
$$;
alter function public.get_student_signed_contract(uuid) owner to postgres;
revoke all on function public.get_student_signed_contract(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_student_signed_contract(uuid) to authenticated, service_role;
commit;
