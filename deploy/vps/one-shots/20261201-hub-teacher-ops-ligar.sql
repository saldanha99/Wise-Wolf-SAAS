-- Liga a instalação guiada/alunos/cobranças Pix (servidor) só na conta demo e
-- na do professor parceiro. Uso:
--   psql -v partner_email=email@dominio -f 20261201-hub-teacher-ops-ligar.sql
-- (sem partner_email: liga só a demo). Idempotente.
\set ON_ERROR_STOP on
\if :{?partner_email}
\else
\set partner_email ''
\endif
begin;
update public.hub_accounts a
   set metadata = coalesce(a.metadata, '{}'::jsonb) || '{"teacher_ops": true}'::jsonb, updated_at = now()
  from auth.users u
 where a.owner_user_id = u.id and a.account_type = 'PERSONAL' and a.status = 'ACTIVE'
   and (lower(u.email) = 'professor.demo@hub-demo.wisewolflanguage.com.br'
        or lower(u.email) = lower(coalesce(nullif(:'partner_email', ''), '-')));

-- 3 alunos fictícios na demo (sem dado real), só se ela ainda não tem alunos.
insert into public.hub_teacher_students (id, account_id, name, whatsapp, email, is_minor, guardian_name, guardian_whatsapp, level, objective, monthly_fee, due_day, schedule)
select gen_random_uuid(), a.id, v.name, v.whatsapp, v.email, v.is_minor, v.guardian_name, v.guardian_whatsapp, v.level, v.objective, v.fee, v.due_day, v.schedule
  from public.hub_accounts a
  join auth.users u on u.id = a.owner_user_id
  cross join (values
    ('Ana Demo', '(11) 90000-0001', 'ana.demo@example.invalid', false, '', '', 'A1', 'Inglês para o trabalho', 320::numeric, 5, 'Seg e Qua, 19h'),
    ('Bruno Demo', '(11) 90000-0002', 'bruno.demo@example.invalid', false, '', '', 'B1', 'Prova de proficiência', 400::numeric, 10, 'Ter e Qui, 7h30'),
    ('Lia Demo', '', '', true, 'Marta Demo', '(11) 90000-0003', 'A2', 'Reforço escolar', 280::numeric, 15, 'Sáb, 10h')
  ) as v(name, whatsapp, email, is_minor, guardian_name, guardian_whatsapp, level, objective, fee, due_day, schedule)
 where lower(u.email) = 'professor.demo@hub-demo.wisewolflanguage.com.br'
   and a.account_type = 'PERSONAL'
   and not exists (select 1 from public.hub_teacher_students s where s.account_id = a.id);

select u.email, a.id, a.metadata ->> 'teacher_ops' teacher_ops,
       (select count(*) from public.hub_teacher_students s where s.account_id = a.id) alunos
  from public.hub_accounts a join auth.users u on u.id = a.owner_user_id
 where coalesce(a.metadata ->> 'teacher_ops', 'false') = 'true';
commit;
