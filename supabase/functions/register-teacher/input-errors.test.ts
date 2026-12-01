import {
  assertEquals,
  assertNotEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  GENERIC_INPUT_MESSAGE,
  isKnownRegistrationField,
  registrationInputMessage,
} from "./input-errors.ts";

Deno.test("cada campo validado pela função tem mensagem própria", () => {
  for (
    const field of [
      "payload",
      "email",
      "password",
      "name",
      "phone",
      "pixKey",
      "meetLink",
      "rg",
      "cpf",
      "address",
      "birthDate",
      "contractAccepted",
      "contractPdfBase64",
      "providerIdentity",
    ]
  ) {
    assertEquals(isKnownRegistrationField(field), true, field);
    assertNotEquals(
      registrationInputMessage(field),
      GENERIC_INPUT_MESSAGE,
      field,
    );
  }
});

Deno.test("campo desconhecido cai na mensagem genérica", () => {
  assertEquals(registrationInputMessage("outro"), GENERIC_INPUT_MESSAGE);
  assertEquals(isKnownRegistrationField("constructor"), false);
});

Deno.test("link da sala explica que é opcional e precisa de https", () => {
  const message = registrationInputMessage("meetLink");
  assertEquals(message.includes("opcional"), true);
  assertEquals(message.includes("https://"), true);
});
