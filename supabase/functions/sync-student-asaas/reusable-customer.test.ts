/// <reference lib="deno.ns" />
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { reusableCustomerClaim } from "./reusable-customer.ts";

const expected = {
  externalReference: "tenant:school-wise-wolf:enrollment:abc:payer",
  customerId: "cus_123",
};

Deno.test("reaproveita o cliente criado por esta chave, mesmo com telefone/CEP diferentes", () => {
  const claim = reusableCustomerClaim({
    id: "attempt-1",
    status: "SUCCEEDED",
    provider_entity_id: "cus_123",
    external_reference: expected.externalReference,
  }, expected);
  assertEquals(claim?.action, "ALREADY_SUCCEEDED");
  assertEquals(claim?.attempt_id, "attempt-1");
  assertEquals(claim?.provider_entity_id, "cus_123");
});

Deno.test("não reaproveita cliente de outro id, outra referência ou tentativa não concluída", () => {
  const base = {
    id: "attempt-1",
    status: "SUCCEEDED",
    provider_entity_id: "cus_123",
    external_reference: expected.externalReference,
  };
  assertEquals(
    reusableCustomerClaim({ ...base, provider_entity_id: "cus_999" }, expected),
    null,
  );
  assertEquals(
    reusableCustomerClaim({ ...base, external_reference: "outra" }, expected),
    null,
  );
  assertEquals(
    reusableCustomerClaim({ ...base, status: "UNKNOWN" }, expected),
    null,
  );
  assertEquals(
    reusableCustomerClaim({ ...base, status: "FAILED" }, expected),
    null,
  );
  assertEquals(reusableCustomerClaim({ ...base, id: "" }, expected), null);
  assertEquals(reusableCustomerClaim(null, expected), null);
});
