-- Simulação somente leitura do incidente Wise Wolf de 1 a 3/12/2026.
-- Retorna contagens e teto de estimativa da reserva. Não executa recuperação.
begin read only;

with historical_failure as (
  select distinct g.lesson_session_id
  from private.google_meet_summary_generations g
  where g.tenant_id = 'school-wise-wolf'
    and g.status = 'FAILED'
    and g.error_code = 'google_summary_provider_rejected'
    and g.created_at >= timestamptz '2026-12-01 00:00:00+00'
    and g.created_at < timestamptz '2026-12-03 14:43:31+00'
), pending as (
  select s.*
  from historical_failure h
  join public.lesson_sessions s on s.id = h.lesson_session_id
  where s.tenant_id = 'school-wise-wolf'
    and exists (
      select 1 from private.google_meet_artifact_imports a
      where a.lesson_session_id = s.id and a.tenant_id = s.tenant_id
        and a.kind = 'TRANSCRIPT' and a.status = 'IMPORTED'
    )
    and not exists (
      select 1 from private.google_meet_summary_generations g
      where g.lesson_session_id = s.id and g.status = 'SUCCEEDED'
    )
    and not exists (
      select 1 from private.lesson_summary_versions v
      where v.lesson_session_id = s.id
        and (v.origin = 'GEMINI_API' or v.status = 'VERIFIED')
    )
), classified as (
  select case
    when s.status = 'SUPERSEDED' or s.scheduled_end_at is null or s.scheduled_end_at > now()
      then 'session_unavailable'
    when exists (
      select 1 from private.google_meet_original_sessions o
      where o.lesson_session_id = s.id
        and (o.erasure_requested_at is not null or o.records_erased_at is not null)
    ) then 'erasure'
    when s.documentation_consent is not true
      or private.lesson_session_documentation_blocked(s.id) is not false
      or private.meet_summary_ai_consented(s.id) is not true
      then 'consent'
    when exists (
      select 1 from private.lesson_summary_versions v
      where v.lesson_session_id = s.id and v.status = 'REJECTED'
    ) then 'rejected_by_reviewer'
    when exists (
      select 1 from private.google_meet_summary_generations g
      where g.lesson_session_id = s.id
        and g.status = 'RUNNING' and g.lease_expires_at > now()
    ) then 'in_progress'
    when not exists (
      select 1 from private.meeting_artifact_revisions r
      where r.lesson_session_id = s.id and r.tenant_id = s.tenant_id
        and r.kind = 'TRANSCRIPT' and r.expires_at > now()
    ) then 'transcript_unavailable'
    else 'eligible'
  end as result
  from pending s
)
select (select count(*) from historical_failure) as incident_sessions,
       count(*) as pending_with_import,
       count(*) filter (where result = 'eligible') as eligible,
       -- SUMMARY_MAX_ESTIMATE_USD, para uma tentativa por aula. Não é preço faturado.
       count(*) filter (where result = 'eligible') * 1.00 as max_reserved_estimate_usd,
       coalesce((
         select jsonb_object_agg(result, sessions) from (
           select result, count(*) as sessions from classified group by result
         ) counts
       ), '{}'::jsonb) as breakdown
from classified;

rollback;
