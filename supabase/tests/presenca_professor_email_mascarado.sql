-- Presença do professor com e-mail mascarado (migration 20261201210000).
-- O casamento mascarado aceita a conta certa e recusa tamanho, começo ou domínio
-- diferentes; com duas linhas candidatas ninguém vira professor; e-mail completo
-- continua valendo. Roda dentro da transação; nada sai dela.
begin;

do $test$
declare
  v_rows jsonb := jsonb_build_array(
    jsonb_build_object('name', 'Aluno', 'email', null, 'maskedEmail', 'bian************@***.com', 'durationSeconds', 1800),
    jsonb_build_object('name', 'Prof', 'email', null, 'maskedEmail', 'fern**************@***.com', 'durationSeconds', 1800));
  v_twin jsonb := jsonb_build_array(
    jsonb_build_object('name', 'Prof', 'email', null, 'maskedEmail', 'fern**************@***.com'),
    jsonb_build_object('name', 'Outro', 'email', null, 'maskedEmail', 'fern**************@***.com'));
  v_teacher text[] := array['fernandesdebora240@gmail.com'];
begin
  assert private.meet_masked_email_matches('fern**************@***.com', 'fernandesdebora240@gmail.com'), 'conta certa casa';
  assert not private.meet_masked_email_matches('fern*************@***.com', 'fernandesdebora240@gmail.com'), 'tamanho diferente não casa';
  assert not private.meet_masked_email_matches('ferx**************@***.com', 'fernandesdebora240@gmail.com'), 'começo diferente não casa';
  assert not private.meet_masked_email_matches('fern**************@***.com.br', 'fernandesdebora240@gmail.com'), 'domínio diferente não casa';
  assert not private.meet_masked_email_matches('fernandesdebora240@gmail.com', 'fernandesdebora240@gmail.com'), 'e-mail completo não é mascarado';
  assert not private.meet_masked_email_matches(null, 'fernandesdebora240@gmail.com'), 'nulo não casa';

  assert private.meet_masked_teacher_row(v_rows, v_rows -> 1, v_teacher), 'linha do professor reconhecida';
  assert not private.meet_masked_teacher_row(v_rows, v_rows -> 0, v_teacher), 'aluno não vira professor';
  assert not private.meet_masked_teacher_row(v_twin, v_twin -> 0, v_teacher), 'duas candidatas: ninguém';
  assert not private.meet_masked_teacher_row(v_rows, v_rows -> 1, '{}'::text[]), 'sem conta: ninguém';
  assert not private.meet_masked_teacher_row(
    jsonb_build_array(jsonb_build_object('email', 'x@y.com', 'maskedEmail', 'fern**************@***.com')),
    jsonb_build_object('email', 'x@y.com', 'maskedEmail', 'fern**************@***.com'), v_teacher),
    'linha com e-mail completo decide pelo e-mail';
end;
$test$;

rollback;
