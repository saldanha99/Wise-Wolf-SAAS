-- Roda dentro de begin/rollback (nada fica gravado). Pré-condição: migration 20261130160000 aplicada.
-- Caso Gabriela (30/11): professora salva no contrato o CPF que já está na conta de aluna dela.
begin;
select set_config('t.cpf', (select cpf from public.profiles where id = 'a908688f-b0cb-42cc-ad01-72fd3711bc0f'), true) is not null as tem_cpf_aluna;
-- 1) Professora salva (mesma pessoa, outro papel).
select set_config('request.jwt.claims', json_build_object('sub','10a64c49-18db-4480-8a70-a0c2dfe1d710','role','authenticated')::text, true) is not null;
set local role authenticated;
select public.save_my_teacher_contract_identity(current_setting('t.cpf'), 'TESTE123', date '1995-01-01', 'Rua Teste, 1 - Teste') ->> 'ok' as professora_salvou;
reset role;
-- 2) Dois perfis de ALUNO com o mesmo CPF continuam proibidos.
do $$ begin
  begin
    update public.profiles set cpf = current_setting('t.cpf')
     where id = (select id from public.profiles where role = 'STUDENT' and tenant_id = 'school-wise-wolf'
                  and id <> 'a908688f-b0cb-42cc-ad01-72fd3711bc0f' limit 1);
    raise exception 'FALHOU: dois alunos com o mesmo CPF foram aceitos';
  exception when unique_violation then raise notice 'ok: dois alunos com o mesmo CPF continuam bloqueados';
  end;
end $$;
-- 3) Busca da direção devolve a aluna, não a professora.
select set_config('request.jwt.claims', json_build_object('sub',(select id from public.profiles where role='SCHOOL_ADMIN' and tenant_id='school-wise-wolf' limit 1),'role','authenticated')::text, true) is not null;
set local role authenticated;
select public.find_authorized_profile_by_cpf('school-wise-wolf', current_setting('t.cpf')) = 'a908688f-b0cb-42cc-ad01-72fd3711bc0f' as busca_devolve_aluna;
reset role;
rollback;
