-- Troca de professor com data futura aparece na agenda do novo professor já (03/12/2026).
--
-- Caso André (troca Daniel → Márcia, termo assinado 02/12, início 04/12): a troca ficava ACCEPTED até a rotina
-- das 6h do dia do início. Até lá a agenda da Márcia mostrava "0 aulas" e a do Daniel ainda tinha o aluno.
-- Regra nova: se o professor de origem NÃO tem mais nenhuma aula fixa com o aluno entre hoje (inclusive, a
-- qualquer hora) e a véspera do início, aplicar agora não tira aula de ninguém: aplica já. As aulas novas
-- nascem com start_date = início da troca (como antes). Com aula do professor de origem no meio, nada muda:
-- espera o dia, como antes.
-- Remendo por âncora em public.apply_teacher_transfer, public.apply_due_teacher_transfers e
-- public.protect_booking_source_coverage (a guarda das aulas antigas aceita o cancelamento antecipado nas mesmas
-- condições do dia do início: cobertura antiga já dada não trava; cobertura viva do início em diante trava; Revisor
-- 03/12). Idempotente; recusa se a âncora sumir. Quem recriar essas funções mantém a chamada a
-- private.teacher_transfer_old_lessons_before_cutover.

create or replace function private.teacher_transfer_old_lessons_before_cutover(p_transfer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.teacher_transfers t
      join public.bookings b
        on b.tenant_id = t.tenant_id
       and b.student_id = t.student_id
       and b.teacher_id = t.from_teacher_id
       and b.day_of_week is not null
       and b.date is null
       and coalesce(b.status, 'SCHEDULED') = 'SCHEDULED'
      cross join lateral generate_series(
        (now() at time zone 'America/Sao_Paulo')::date,
        t.cutover_date - 1,
        interval '1 day') as d(day)
     where t.id = p_transfer
       and t.from_teacher_id is not null
       and extract(dow from d.day)::int = public.dow_name_to_int(b.day_of_week)
       and d.day::date >= coalesce(b.start_date, d.day::date)
  );
$$;

alter function private.teacher_transfer_old_lessons_before_cutover(uuid) owner to postgres;
revoke all on function private.teacher_transfer_old_lessons_before_cutover(uuid) from public, anon, authenticated, service_role;

do $patch$
declare
  v_def text;
  v_new text;
  v_old_anchor constant text := 'OR transfer_row.cutover_date > (now() at time zone ''America/Sao_Paulo'')::date';
  v_new_text constant text := 'OR (transfer_row.cutover_date > (now() at time zone ''America/Sao_Paulo'')::date AND private.teacher_transfer_old_lessons_before_cutover(transfer_row.id))';
  v_due_anchor constant text := 'cutover_date<=(now() at time zone ''America/Sao_Paulo'')::date order by';
  v_due_text constant text := '(cutover_date<=(now() at time zone ''America/Sao_Paulo'')::date or not private.teacher_transfer_old_lessons_before_cutover(id)) order by';
  v_guard_anchor constant text := 't.status=''ACCEPTED'' and t.cutover_date<=(now() at time zone ''America/Sao_Paulo'')::date';
  v_guard_text constant text := 't.status=''ACCEPTED'' and (t.cutover_date<=(now() at time zone ''America/Sao_Paulo'')::date or not private.teacher_transfer_old_lessons_before_cutover(t.id))';
begin
  v_def := pg_get_functiondef('public.apply_teacher_transfer(uuid)'::regprocedure);
  if position('teacher_transfer_old_lessons_before_cutover' in v_def) = 0 then
    if position(v_old_anchor in v_def) = 0 then
      raise exception 'apply_teacher_transfer: âncora da data de início não encontrada';
    end if;
    v_new := replace(v_def, v_old_anchor, v_new_text);
    execute v_new;
  end if;

  v_def := pg_get_functiondef('public.apply_due_teacher_transfers()'::regprocedure);
  if position('teacher_transfer_old_lessons_before_cutover' in v_def) = 0 then
    if position(v_due_anchor in v_def) = 0 then
      raise exception 'apply_due_teacher_transfers: âncora da seleção não encontrada';
    end if;
    v_new := replace(v_def, v_due_anchor, v_due_text);
    execute v_new;
  end if;

  v_def := pg_get_functiondef('public.protect_booking_source_coverage()'::regprocedure);
  if position('teacher_transfer_old_lessons_before_cutover' in v_def) = 0 then
    if position(v_guard_anchor in v_def) = 0 then
      raise exception 'protect_booking_source_coverage: âncora da troca aceita não encontrada';
    end if;
    v_new := replace(v_def, v_guard_anchor, v_guard_text);
    execute v_new;
  end if;
end
$patch$;
