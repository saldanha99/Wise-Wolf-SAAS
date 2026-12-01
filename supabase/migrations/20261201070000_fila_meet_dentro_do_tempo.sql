-- Fila do Meet dentro do tempo (01/12/2026). get_pending_google_meet_sync_sessions
-- passou de 8 s (8,6 s medido) e o PostgREST (statement_timeout 8 s do
-- authenticator) a cancelava: a edge google-meet respondia
-- google_meet_storage_unavailable a cada 5 min (desde pelo menos 03:35 de 01/12)
-- e nenhuma sala nova era criada (amanhã: 1 de 32).
--
-- Culpado: o ramo ENABLE/DISABLE_ARTIFACTS calculava o aceite efetivo
-- (lesson_session_documentation_blocked) de TODAS as salas da história (760,
-- 3,6 s) e só depois filtrava. O filtro de fora só aceita aula que terminou há
-- menos de 7 dias (desligar) ou que ainda vai começar (ligar), então o mesmo
-- recorte de data dentro da subconsulta dá o mesmo resultado, sem calcular o
-- resto. Remendo por âncora (contagem exata).
begin;

create or replace function pg_temp.patch_function(p_fn regprocedure, p_old text, p_new text, p_expected integer)
returns void
language plpgsql
as $$
declare v_def text; v_count integer;
begin
  v_def := pg_catalog.pg_get_functiondef(p_fn);
  v_count := (pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, p_old, '')))
    / pg_catalog.length(p_old);
  if v_count <> p_expected then
    raise exception 'fila_meet: âncora em % apareceu % vez(es), esperado %', p_fn, v_count, p_expected;
  end if;
  execute pg_catalog.replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.patch_function('public.get_pending_google_meet_sync_sessions()'::regprocedure,
$old$        where c.status='CONNECTED' and r.space_name is not null and r.state in ('READY','COHOST_PENDING')
          and coalesce(r.artifacts_next_attempt_at,'-infinity'::timestamptz)<=now()$old$,
$new$        where c.status='CONNECTED' and r.space_name is not null and r.state in ('READY','COHOST_PENDING')
          and coalesce(r.artifacts_next_attempt_at,'-infinity'::timestamptz)<=now()
          -- Mesmo recorte do filtro de fora, antes do cálculo caro do aceite.
          and s.scheduled_end_at>now()-interval '7 days'$new$, 1);

commit;
