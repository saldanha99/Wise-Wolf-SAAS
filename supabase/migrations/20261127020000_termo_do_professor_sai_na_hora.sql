-- O link do termo por aluno para o PROFESSOR sai na hora, a qualquer hora.
--
-- Decisão do Vinícius (26/11/2026): fechada a matrícula e assinado o contrato,
-- o professor recebe na hora o link para aceitar o termo. Antes o link esperava
-- a janela 8h–21h (`private.student_term_send_at`): quem assinava às 21h04
-- (J. B.) só ia para o professor às 8h do dia seguinte, e a agenda do
-- aluno só nasce depois das assinaturas. O link da ESCOLA e os LEMBRETES
-- continuam na janela 8h–21h.
--
-- Remendo por âncora em `private.student_term_issue_link` (definição viva).
-- Reexecutável: se a âncora já foi trocada, não faz nada.

do $migration$
declare
  v_def text := pg_get_functiondef('private.student_term_issue_link(uuid, text, boolean)'::regprocedure);
  v_anchor constant text := 'private.student_term_send_at(now()),private.student_term_send_at(now())';
  v_new constant text := 'private.student_term_link_send_at(p_signer,p_reminder),private.student_term_link_send_at(p_signer,p_reminder)';
begin
  -- Quando sai o link: professor na hora (sem ser lembrete); o resto na janela.
  execute $f$
    create or replace function private.student_term_link_send_at(p_signer text, p_reminder boolean)
    returns timestamptz
    language sql
    stable
    set search_path = ''
    as $body$
      select case
        when upper(coalesce(p_signer, '')) = 'TEACHER' and not coalesce(p_reminder, false) then now()
        else private.student_term_send_at(now())
      end
    $body$
  $f$;
  alter function private.student_term_link_send_at(text, boolean) owner to postgres;
  revoke all on function private.student_term_link_send_at(text, boolean) from public, anon, authenticated;

  if position(v_new in v_def) > 0 then
    return; -- já remendada
  end if;
  if position(v_anchor in v_def) = 0 then
    raise exception 'student_term_issue_link mudou: âncora do horário não encontrada';
  end if;
  execute replace(v_def, v_anchor, v_new);
end
$migration$;
