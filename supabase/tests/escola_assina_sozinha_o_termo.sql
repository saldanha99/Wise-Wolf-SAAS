\set ON_ERROR_STOP on
-- Escola assina sozinha (27/11/2026, decisão do Vinícius): com a escola em
-- private.student_term_school_auto_sign, a assinatura do professor leva a da
-- escola junto, nenhum link sai para a escola e ela nunca é pendência.
-- Escola sem a linha segue igual (coberto por termo_individual_por_link.sql).
begin;
create or replace function pg_temp.ta_assert(v boolean,m text) returns void language plpgsql as $$begin if not coalesce(v,false) then raise exception 'escola assina sozinha: %',m;end if;end$$;
do $test$
declare tenant text:='term-auto-fixture-'||gen_random_uuid();teacher uuid:=gen_random_uuid();teacher2 uuid:=gen_random_uuid();student uuid:=gen_random_uuid();director uuid:=gen_random_uuid();
 today date:=(now() at time zone 'America/Sao_Paulo')::date;original_eligibility text;r jsonb;v jsonb;term uuid;term2 uuid;t_tok text;s_tok text;t2_tok text;hash text;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into public.tenants(id,name,slug,saas_status,custom_domain,custom_domain_verified,school_info) values(tenant,'Term link fixture',tenant,'active','term-link.example.com',true,jsonb_build_object('legalName','Escola Link Ltda','cnpj','11222333000181','address','Rua Fixture, 1','email','legal@example.invalid','phone','5511999999999','city','Cidade Fixture','state','SP','legalRepresentativeName','Diretor Link','legalRepresentativeSignaturePath',tenant||'/legal-representative-signature/00000000-0000-4000-8000-000000000001.png'));
 insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) select id,id||'@example.invalid','{"provider":"email"}','{"test_fixture":true}' from unnest(array[teacher,teacher2,student,director]) f(id);
 update public.profiles set tenant_id=tenant,full_name=case id when teacher then 'Professora Link' when teacher2 then 'Professor Sem Dados' when director then 'Diretor Link' else 'Aluna Link' end,
  role=case when id in(teacher,teacher2) then 'TEACHER' when id=director then 'SCHOOL_ADMIN' else 'STUDENT' end,is_test_account=true,
  phone=case id when teacher then '11988887771' when teacher2 then '11988887772' when director then '11988887773' else null end,
  status='Ativo',lifecycle_status='active',contract_accepted=true,hourly_rate=8,monthly_fee=777 where id=any(array[teacher,teacher2,student,director]);
 insert into public.tenant_memberships(user_id,tenant_id,role,status,is_primary) select id,tenant_id,role,'ACTIVE',true from public.profiles where tenant_id=tenant on conflict(user_id,tenant_id) do update set role=excluded.role,status='ACTIVE';
 insert into public.tenant_user_contexts(user_id,tenant_id) select id,tenant_id from public.profiles where tenant_id=tenant on conflict(user_id) do update set tenant_id=excluded.tenant_id;
 original_eligibility:=pg_get_functiondef('public.teacher_opportunity_recipient_eligible(text,uuid)'::regprocedure);
 execute $stub$create or replace function public.teacher_opportunity_recipient_eligible(p_tenant text,p_teacher uuid) returns boolean language sql stable security definer set search_path='' as $body$ select exists(select 1 from public.profiles p join public.tenant_memberships m on m.user_id=p.id and m.tenant_id=p.tenant_id and m.status='ACTIVE' and m.role='TEACHER' where p.id=p_teacher and p.tenant_id=p_tenant and p.role='TEACHER' and p.lifecycle_status='active' and p.status='Ativo') $body$ $stub$;
 insert into private.teacher_service_identities(tenant_id,teacher_id,identity) values(tenant,teacher,'{"kind":"INDIVIDUAL","companyName":"Professora Link (pessoa física, autônomo)","cnpj":"não se aplica (pessoa física)","companyAddress":"Rua da Professora, 10","representativeCpf":"52998224725","representativeHasAuthority":true}');
 insert into private.teacher_student_term_policy(tenant_id,enabled,starts_at) values(tenant,true,now()-interval '1 day');


 insert into private.student_term_school_auto_sign(tenant_id,signer_id,note) values(tenant,director,'fixture');

 -- 1. Proposta: só o professor recebe link; a escola não é pendência.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',director,'role','authenticated')::text,true);
 r:=public.teacher_student_terms('prepare',gen_random_uuid(),jsonb_build_object('student_id',student,'teacher_id',teacher,'mode','RECURRING','starts_on',today+3,'slots','[{"day":2,"time":"18:00"}]'::jsonb));term:=(r->>'id')::uuid;
 perform set_config('request.jwt.claims','',true);
 select substring(message_body from 't=([0-9a-f]{64})') into t_tok from public.notification_queue where tenant_id=tenant and idempotency_key=format('student-term-link:%s:teacher:1',term);
 perform pg_temp.ta_assert(t_tok is not null,'link do professor nao saiu');
 perform pg_temp.ta_assert(not exists(select 1 from private.student_term_links where term_id=term and signer='SCHOOL'),'link da escola saiu');
 perform pg_temp.ta_assert(not exists(select 1 from public.notification_queue where tenant_id=tenant and idempotency_key like format('student-term-link:%s:school:%%',term)),'mensagem para a escola enfileirada');
 perform pg_temp.ta_assert(private.student_term_school_pending_count(tenant)=0,'escola contada como pendencia');
 perform pg_temp.ta_assert(public.student_term_link_view(t_tok)->>'ok'='true','link do professor nao abre');
 perform pg_temp.ta_assert(private.student_term_issue_link(term,'SCHOOL')=false,'link da escola emitido a mao');

 -- 2. Professor assina com a família confirmada: a escola assina junto e executa.
 update private.teacher_student_terms set family_confirmed_at=now(),family_confirmation='{"kind":"FIXTURE"}' where id=term;
 hash:=public.student_term_link_view(t_tok)->>'content_hash';
 r:=public.student_term_link_act(t_tok,'sign',jsonb_build_object('typed_name','Professora Link','content_hash',hash,'accepted',true,'has_authority',true));
 perform pg_temp.ta_assert(r->>'ok'='true','professor nao assinou: '||r::text);
 perform pg_temp.ta_assert((select status='EXECUTED' and school_signed_by=director and school_typed_name='Diretor Link' and school_signed_at is not null and teacher_signed_by=teacher from private.teacher_student_terms where id=term),'escola nao assinou junto ou termo nao executou');
 perform pg_temp.ta_assert(exists(select 1 from private.teacher_student_term_events where term_id=term and event='SCHOOL_SIGNED_AUTO' and actor_id=director and content_hash=hash),'evento da assinatura automatica ausente');

 -- 3. Sem a família: escola e professor assinados, falta só a família.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',director,'role','authenticated')::text,true);
 r:=public.teacher_student_terms('prepare',gen_random_uuid(),jsonb_build_object('student_id',student,'teacher_id',teacher,'mode','RECURRING','starts_on',today+5,'slots','[{"day":4,"time":"10:00"}]'::jsonb));term2:=(r->>'id')::uuid;
 perform set_config('request.jwt.claims','',true);
 select substring(message_body from 't=([0-9a-f]{64})') into t2_tok from public.notification_queue where tenant_id=tenant and idempotency_key=format('student-term-link:%s:teacher:1',term2);
 hash:=public.student_term_link_view(t2_tok)->>'content_hash';
 r:=public.student_term_link_act(t2_tok,'sign',jsonb_build_object('typed_name','Professora Link','content_hash',hash,'accepted',true,'has_authority',true));
 perform pg_temp.ta_assert(r->>'ok'='true' and r->>'phase'='FAMILY_PENDING','fase depois do professor: '||r::text);
 perform pg_temp.ta_assert((select status='PROPOSED' and school_signed_at is not null from private.teacher_student_terms where id=term2),'escola nao assinou junto sem a familia');

 execute original_eligibility;
end;$test$;
rollback;
