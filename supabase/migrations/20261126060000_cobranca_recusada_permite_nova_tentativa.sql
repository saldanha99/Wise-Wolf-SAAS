-- Cobrança recusada pelo Asaas permite nova tentativa.
--
-- Caso K. (26/11/2026): o cartão foi recusado (HTTP 400, nada criado no
-- Asaas) e a tentativa ficou FAILED para sempre. A reserva durável só aceita
-- um envio por linha, então a matrícula nunca mais conseguia cobrar.
--
-- Esta função reabre SÓ a recusa definitiva: status FAILED, sem id no Asaas e
-- HTTP 4xx (validação/recusa; timeout, 409 e 429 continuam UNKNOWN e vão para
-- conciliação). A linha recusada é arquivada, nunca some sem rastro, e a trava
-- do período de cobrança da mesma chave, também FAILED e sem id, vai junto.
-- Só a chave de serviço chama.
--
-- Reexecutável: roda de novo em todo ensaio do release.

create table if not exists private.asaas_rejected_creation_archive (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  operation text not null,
  logical_key text not null,
  attempt jsonb not null,
  billing_period_claims jsonb not null default '[]'::jsonb,
  reopened_at timestamptz not null default now()
);

-- A função abaixo é do postgres: a tabela também, senão o insert é recusado.
alter table private.asaas_rejected_creation_archive owner to postgres;
revoke all on private.asaas_rejected_creation_archive from public, anon, authenticated;

create or replace function public.reopen_rejected_asaas_creation(
  p_tenant_id text,
  p_operation text,
  p_logical_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_row public.asaas_provider_creation_attempts%rowtype;
  claims jsonb;
begin
  select attempt.* into attempt_row
    from public.asaas_provider_creation_attempts as attempt
   where attempt.tenant_id = p_tenant_id
     and attempt.operation = upper(trim(coalesce(p_operation, '')))
     and attempt.logical_key = p_logical_key
   for update;

  if not found then
    return jsonb_build_object('ok', true, 'reopened', false, 'reason', 'sem_tentativa');
  end if;

  if attempt_row.status <> 'FAILED'
     or nullif(trim(coalesce(attempt_row.provider_entity_id, '')), '') is not null
     or attempt_row.last_http_status is null
     or attempt_row.last_http_status < 400
     or attempt_row.last_http_status > 499
     or attempt_row.last_http_status in (408, 409, 425, 429)
  then
    return jsonb_build_object('ok', true, 'reopened', false, 'reason', 'nao_e_recusa_definitiva');
  end if;

  -- Trava do período de cobrança da mesma chave: só a recusada e sem id.
  if exists (
    select 1
      from public.asaas_student_billing_period_claims as claim
     where claim.tenant_id = attempt_row.tenant_id
       and claim.source_key = attempt_row.logical_key
       and (claim.status <> 'FAILED' or nullif(trim(coalesce(claim.provider_entity_id, '')), '') is not null)
  ) then
    return jsonb_build_object('ok', false, 'reopened', false, 'reason', 'periodo_de_cobranca_em_uso');
  end if;

  select coalesce(jsonb_agg(to_jsonb(claim)), '[]'::jsonb) into claims
    from public.asaas_student_billing_period_claims as claim
   where claim.tenant_id = attempt_row.tenant_id
     and claim.source_key = attempt_row.logical_key;

  insert into private.asaas_rejected_creation_archive (tenant_id, operation, logical_key, attempt, billing_period_claims)
  values (attempt_row.tenant_id, attempt_row.operation, attempt_row.logical_key, to_jsonb(attempt_row), claims);

  delete from public.asaas_student_billing_period_claims as claim
   where claim.tenant_id = attempt_row.tenant_id
     and claim.source_key = attempt_row.logical_key
     and claim.status = 'FAILED';

  delete from public.asaas_provider_creation_attempts as attempt
   where attempt.id = attempt_row.id;

  -- O alerta da recusa fica resolvido com o motivo.
  update public.asaas_reconciliation_issues as issue
     set resolved_at = now(),
         resolution_note = 'Recusa definitiva do Asaas (HTTP ' || attempt_row.last_http_status
           || ', nada criado). Nova tentativa liberada; tentativa arquivada.'
   where issue.tenant_id = attempt_row.tenant_id
     and issue.resolved_at is null
     and issue.details ->> 'logicalKey' = attempt_row.logical_key;

  return jsonb_build_object('ok', true, 'reopened', true, 'attempt_id', attempt_row.id);
end;
$$;

alter function public.reopen_rejected_asaas_creation(text, text, text) owner to postgres;
revoke all on function public.reopen_rejected_asaas_creation(text, text, text) from public, anon, authenticated;
grant execute on function public.reopen_rejected_asaas_creation(text, text, text) to service_role;
