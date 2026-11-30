-- Troca de professor com o aluno em suspensão financeira, por decisão da direção.
--
-- Caso (30/11/2026): a Teacher Bruna saiu e o aluno Theo Levi estava com o financeiro
-- suspenso. O Vinícius decidiu trocar mesmo assim (Bruna → Gabriela, mesmos horários).
-- `apply_teacher_transfer` recusa aluno não notificável ("teacher_transfer_student_changed"),
-- então a rotina das 6h e a aplicação automática depois do termo nunca aplicariam.
--
-- Agora: uma linha em `private.teacher_transfer_overrides` (só por SQL da direção/serviço,
-- com motivo e quem decidiu) libera ESSA troca. Nada muda no financeiro do aluno, e a
-- suspensão continua valendo para todo o resto (avisos ao aluno/família continuam suprimidos).
-- Remendo por âncora, reexecutável: quem recriar `apply_teacher_transfer` mantém o EXISTS.

create table if not exists private.teacher_transfer_overrides (
  transfer_id uuid primary key references public.teacher_transfers(id) on delete cascade,
  allow_suspended_student boolean not null default false,
  reason text not null check (length(btrim(reason)) between 8 and 1000),
  decided_by text not null check (length(btrim(decided_by)) between 3 and 200),
  created_at timestamptz not null default now()
);
revoke all on table private.teacher_transfer_overrides from public, anon, authenticated;

do $mig$
declare
  d text;
  anchor constant text := 'IF NOT public.is_student_notifiable(transfer_row.student_id) OR NOT EXISTS (';
  patched constant text := 'IF NOT (public.is_student_notifiable(transfer_row.student_id) OR EXISTS (SELECT 1 FROM private.teacher_transfer_overrides o WHERE o.transfer_id=transfer_row.id AND o.allow_suspended_student)) OR NOT EXISTS (';
begin
  d := pg_get_functiondef('public.apply_teacher_transfer'::regproc);
  if position('private.teacher_transfer_overrides' in d) > 0 then
    return;
  end if;
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'apply_teacher_transfer: âncora da checagem do aluno não encontrada (ou repetida)';
  end if;
  execute replace(d, anchor, patched);
end
$mig$;
