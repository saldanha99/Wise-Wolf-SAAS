-- Professora em experiência (acesso temporário de professor, sem remuneração).
-- Aplicado em produção em 29/11/2026 (autorização do Vinícius via Chefe de Gabinete).
-- Conta separada (um papel por perfil): auth user 10a64c49-18db-4480-8a70-a0c2dfe1d710,
-- criada pelo admin do Auth com app_metadata {teacher_trial: true, teacher_trial_until}.
-- A conta de aluna (a908688f-…) e a de afiliada (146bb14c-…) da mesma pessoa não mudam.
--
-- Por que é seguro sem código novo:
--  * status 'Experiência' (≠ 'Ativo') → teacher_opportunity_recipient_eligible = false:
--    não recebe nem aceita oportunidade/experimental;
--  * sem telefone → nenhuma automação de WhatsApp de professor chega a ela;
--  * sem aulas → monthly-teacher-closing ignora (exige total_lessons > 0);
--  * sem hourly_rate → accept_teacher_contract recusa (valor_por_aula_ausente):
--    não assina contrato PJ por engano;
--  * RLS de professor: 0 alunos (só os dela), dre_gerencial 42501, sem pagamentos/fechamentos.
--
-- Perfil (o gatilho sync_profile_primary_tenant_membership cria a membership TEACHER ACTIVE):
-- update public.profiles set role='TEACHER', tenant_id='school-wise-wolf',
--   full_name='<Nome> (experiência)', status='Experiência', lifecycle_status='active',
--   status_financial=null where id='<uuid>';
--
-- Expiração automática (genérica: vale para qualquer professor com teacher_trial no app_metadata):
select cron.schedule('wisewolf-teacher-trial-expiry', '23 * * * *', $job$
update public.profiles p set lifecycle_status='suspended', status='Inativo'
  from auth.users u where u.id=p.id and p.role='TEACHER' and p.lifecycle_status='active'
  and coalesce((u.raw_app_meta_data->>'teacher_trial')::boolean,false)
  and (u.raw_app_meta_data->>'teacher_trial_until')::timestamptz <= now();
update public.tenant_memberships m set status='SUSPENDED'
  from auth.users u where u.id=m.user_id and m.role='TEACHER' and m.status='ACTIVE'
  and coalesce((u.raw_app_meta_data->>'teacher_trial')::boolean,false)
  and (u.raw_app_meta_data->>'teacher_trial_until')::timestamptz <= now();
update auth.users u set banned_until='infinity'
  where coalesce((u.raw_app_meta_data->>'teacher_trial')::boolean,false)
  and (u.raw_app_meta_data->>'teacher_trial_until')::timestamptz <= now()
  and u.banned_until is null;
$job$);
--
-- Prorrogar (antes de vencer): update auth.users set raw_app_meta_data = raw_app_meta_data ||
--   '{"teacher_trial_until":"AAAA-MM-DDT23:59:00-03:00"}' where id='<uuid>';
--   Depois de vencido, além disso: lifecycle_status='active', status='Experiência' no perfil,
--   membership TEACHER → 'ACTIVE' e auth.users.banned_until = null.
-- Efetivar: tirar teacher_trial do app_metadata (raw_app_meta_data - 'teacher_trial' - 'teacher_trial_until'),
--   status='Ativo', telefone, hourly_rate e o aceite do contrato pelo app (aceita autônomo sem CNPJ).
-- Desfazer já: rodar os 3 updates do job para o <uuid> sem a condição de data.
