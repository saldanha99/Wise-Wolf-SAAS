-- Baixa manual de aulas: tipo TREINAMENTO (30/11/2026).
--
-- Por quê: o treinamento que o Teacher Mateus deu ao Teacher Daniel (convite de
-- 25/11 nunca aceito pelo link) foi lançado pela direção como "Lançamento manual
-- no repasse" (closing_adjustments). O ajuste entra na prévia e no fechamento,
-- mas não é aula: não aparece na agenda nem no histórico de aulas do professor.
-- O lançamento de aula que a direção já usa (create_manual_lesson_entry) não
-- tinha o tipo treinamento.
--
-- Agora: kind 'TREINAMENTO' grava class_log subtype 'TREINAMENTO' (o mesmo do
-- treinamento pelo convite). v_payable_class_logs já paga R$ 16,00 a quem é
-- is_trainer; quem não é recebe a própria tarifa, salvo rate_override.
-- Treinamento exige o nome de quem foi treinado (guest_name), não aluno.
--
-- Aditiva: só amplia a lista de tipos. Remendo por âncora na RPC para não
-- regredir nada que tenha mudado nela desde 10/11; falha se a âncora sumir.

alter table public.manual_lesson_entries drop constraint if exists manual_lesson_entries_kind_check;
alter table public.manual_lesson_entries add constraint manual_lesson_entries_kind_check
  check (kind = any (array['EXPERIMENTAL', 'TESTE_ORAL', 'REPOSICAO', 'OUTRO', 'TREINAMENTO']));

create or replace function private.manual_lesson_subtype(p_kind text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case p_kind
    when 'EXPERIMENTAL' then 'AULA EXPERIMENTAL'
    when 'TESTE_ORAL' then 'Teste Oral'
    when 'REPOSICAO' then 'REPOSIÇÃO MANUAL'
    when 'TREINAMENTO' then 'TREINAMENTO'
    else 'BAIXA MANUAL'
  end;
$function$;

create or replace function private.manual_lesson_kind_label(p_kind text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case p_kind
    when 'EXPERIMENTAL' then 'aula experimental'
    when 'TESTE_ORAL' then 'teste oral'
    when 'REPOSICAO' then 'reposição'
    when 'TREINAMENTO' then 'treinamento'
    else 'outra aula'
  end;
$function$;

revoke all on function private.manual_lesson_subtype(text) from public, anon, authenticated;
revoke all on function private.manual_lesson_kind_label(text) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.create_manual_lesson_entry(uuid,text,date,time,integer,uuid,text,text,numeric)'::regprocedure);
  v_old_kinds text := $a$p_kind not in ('EXPERIMENTAL', 'TESTE_ORAL', 'REPOSICAO', 'OUTRO')$a$;
  v_new_kinds text := $a$p_kind not in ('EXPERIMENTAL', 'TESTE_ORAL', 'REPOSICAO', 'OUTRO', 'TREINAMENTO')$a$;
  v_anchor text := $a$  if v_guest is not null and pg_catalog.length(v_guest) > 120 then$a$;
  v_guard text := $a$  if p_kind = 'TREINAMENTO' and p_student_id is not null then
    raise exception using errcode = '22023', message = 'treinamento_sem_nome';
  end if;
$a$;
begin
  if position(v_new_kinds in v_def) > 0 then
    return; -- já aplicada
  end if;
  if position(v_old_kinds in v_def) = 0 or position(v_anchor in v_def) = 0 then
    raise exception 'baixa manual treinamento: âncora não encontrada em create_manual_lesson_entry';
  end if;
  v_def := replace(v_def, v_old_kinds, v_new_kinds);
  v_def := replace(v_def, v_anchor, v_guard || v_anchor);
  execute v_def;
end
$patch$;

revoke all on function public.create_manual_lesson_entry(uuid, text, date, time, integer, uuid, text, text, numeric) from public, anon, service_role;
grant execute on function public.create_manual_lesson_entry(uuid, text, date, time, integer, uuid, text, text, numeric) to authenticated;
