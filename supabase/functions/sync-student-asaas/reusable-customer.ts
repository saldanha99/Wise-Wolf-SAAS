// Cliente do Asaas já criado por esta mesma chave lógica.
//
// A reserva durável (`claim_asaas_provider_creation`) compara o pacote inteiro
// enviado ao Asaas — nome, CPF, e-mail, telefone, CEP e endereço. Quando o
// aluno corrige o telefone ou o CEP entre duas tentativas, o pacote muda e a
// reserva responde "revisar", travando a matrícula, embora nada vá ser criado:
// o cliente já existe. Aqui, se a tentativa anterior criou EXATAMENTE este
// cliente (mesmo id e mesma referência externa), ela é reaproveitada sem nova
// reserva. A identidade (id, referência e CPF) já foi conferida no Asaas por
// quem chama, antes deste ponto.

import type { AsaasCreationClaim } from "../_shared/asaas-creation-guard.ts";
import type { PaymentAdminClient } from "../_shared/payment-auth.ts";

export interface CustomerAttemptRow {
  id?: unknown;
  status?: unknown;
  provider_entity_id?: unknown;
  external_reference?: unknown;
}

const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** Decide, sem banco, se a tentativa anterior pode ser reaproveitada. */
export function reusableCustomerClaim(
  row: CustomerAttemptRow | null | undefined,
  expected: { externalReference: string; customerId: string },
): AsaasCreationClaim | null {
  if (!row) return null;
  const attemptId = clean(row.id);
  const customerId = clean(row.provider_entity_id);
  if (
    !attemptId ||
    clean(row.status) !== "SUCCEEDED" ||
    !customerId ||
    customerId !== expected.customerId.trim() ||
    clean(row.external_reference) !== expected.externalReference.trim()
  ) {
    return null;
  }
  return {
    ok: true,
    action: "ALREADY_SUCCEEDED",
    attempt_id: attemptId,
    provider_entity_id: customerId,
    status: "SUCCEEDED",
  };
}

export async function loadReusableCustomerAttempt(
  admin: PaymentAdminClient,
  input: {
    tenantId: string;
    logicalKey: string;
    externalReference: string;
    customerId: string;
  },
): Promise<AsaasCreationClaim | null> {
  const { data, error } = await admin
    .from("asaas_provider_creation_attempts")
    .select("id,status,provider_entity_id,external_reference")
    .eq("tenant_id", input.tenantId)
    .eq("operation", "CUSTOMER_CREATE")
    .eq("logical_key", input.logicalKey)
    .maybeSingle();
  // Falha na leitura não libera nada: segue a reserva de sempre.
  if (error) return null;
  return reusableCustomerClaim(data as CustomerAttemptRow | null, input);
}
