-- Termo individual pelo link do WhatsApp: avisa ANTES que falta o contrato geral.
--
-- Caso real (30/11/2026): professora efetivada por script, sem o aceite do
-- contrato geral. O link deixava preencher os dados de prestador e só no
-- "Aceitar aluno" devolvia "O contrato geral do professor está pendente…",
-- sem caminho para resolver. A regra da assinatura não muda: o termo continua
-- exigindo o contrato geral aceito (ou a dispensa registrada pela direção).
--
-- Mudança: student_term_link_view devolve general_contract_pending (só para o
-- professor) e portal_url, para a página mostrar o passo do contrato primeiro.
-- Só create or replace da mesma assinatura; nada de esquema muda.

create or replace function public.student_term_link_view(p_token text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare l private.student_term_links;r private.teacher_student_terms;v_name text;v_school text;v_identity jsonb;v_contract_pending boolean:=false;
begin
 l:=private.student_term_link_open(p_token);
 if l.token_hash is null then
  select * into l from private.student_term_links where p_token ~ '^[0-9a-f]{64}$' and token_hash=encode(extensions.digest(p_token,'sha256'),'hex');
  return jsonb_build_object('ok',false,'reason',case when l.token_hash is null then 'invalid' when l.used_at is not null then 'used' when l.revoked_at is not null then 'replaced' else 'expired' end);
 end if;
 select * into r from private.teacher_student_terms where id=l.term_id;
 if r.status<>'PROPOSED' then return jsonb_build_object('ok',false,'reason',lower(r.status));end if;
 if (l.signer='TEACHER' and r.teacher_signed_at is not null) or (l.signer='SCHOOL' and r.school_signed_at is not null)
    or (l.signer='FAMILY' and r.family_confirmed_at is not null) then return jsonb_build_object('ok',false,'reason','used');end if;
 update private.student_term_links set opened_at=coalesce(opened_at,clock_timestamp()) where token_hash=l.token_hash;
 select full_name into v_name from public.profiles where id=l.signer_id;
 v_school:=coalesce(r.school_snapshot->>'legalName',r.school_snapshot->>'name',r.tenant_id);
 if l.signer='FAMILY' then
  -- A família vê só a agenda: o valor do professor e o termo são entre escola e professor.
  return jsonb_build_object('ok',true,'signer','FAMILY','signer_name',v_name,'school_name',v_school,
   'student_name',r.student_name,'teacher_name',r.teacher_name,'agenda',private.student_term_agenda_text(r.slots),
   'starts_on',r.starts_on,'ends_on',r.ends_on,'term_id',r.id,'expires_at',l.expires_at);
 end if;
 if l.signer='TEACHER' then
  select i.identity into v_identity from private.teacher_service_identities i where i.tenant_id=r.tenant_id and i.teacher_id=r.teacher_id;
  -- Mesma condição da assinatura em public.teacher_student_terms('sign').
  v_contract_pending:=not exists(select 1 from public.profiles where id=r.teacher_id and contract_accepted)
   and not private.teacher_general_contract_waived(r.tenant_id,r.teacher_id);
 end if;
 return jsonb_build_object('ok',true,'signer',l.signer,'signer_name',v_name,'school_name',v_school,
  'student_name',r.student_name,'teacher_name',r.teacher_name,'agenda',private.student_term_agenda_text(r.slots),
  'starts_on',r.starts_on,'ends_on',r.ends_on,'unit_rate',r.unit_rate,
  'needs_identity',r.provider_identity is null,'identity_on_file',v_identity is not null,
  'general_contract_pending',v_contract_pending,
  'portal_url',private.lesson_recording_portal_url(r.tenant_id),
  'other_signed',case when l.signer='TEACHER' then r.school_signed_at is not null else r.teacher_signed_at is not null end,
  'body',r.body,'content_hash',r.content_hash,'term_id',r.id,'version',r.version,'expires_at',l.expires_at);
end;$function$;
