/**
 * Mensagem de cada campo recusado no cadastro do professor. Antes a função
 * devolvia sempre "Revise os dados obrigatorios do cadastro." e a página nem
 * mostrava isso (caso Márcia, 01/12/2026: "Edge Function returned a non-2xx
 * status code", sem saber qual campo corrigir). O nome do campo não é dado
 * pessoal e vai junto para a tela e para o log.
 */
const FIELD_MESSAGES: Record<string, string> = {
  payload:
    "Os dados do cadastro não chegaram completos. Recarregue a página e tente novamente.",
  email: "Confira o e-mail de acesso.",
  password: "A senha precisa ter de 8 a 128 caracteres.",
  name: "Confira o seu nome completo.",
  phone: "Confira o WhatsApp com DDD (só números, de 10 a 15 dígitos).",
  pixKey: "A chave Pix pode ter no máximo 160 caracteres.",
  meetLink:
    "O link da sala (Meet/Zoom) é opcional. Deixe em branco ou cole o link completo, começando com https://.",
  rg: "Confira o RG.",
  cpf: "Confira o CPF: os 11 números não formam um CPF válido.",
  address: "Confira o endereço completo.",
  birthDate: "Confira a data de nascimento.",
  contractAccepted: "Marque o aceite do contrato antes de finalizar.",
  contractPdfBase64:
    "Não foi possível anexar o PDF do contrato. Tente de novo em um computador, pelo Chrome.",
  providerIdentity:
    "Confira os dados da empresa (MEI): razão social, CNPJ válido, endereço da empresa, o CPF do responsável igual ao seu CPF e a declaração de poderes de representação.",
};

export const GENERIC_INPUT_MESSAGE =
  "Revise os dados obrigatorios do cadastro.";

export function registrationInputMessage(field: string): string {
  return isKnownRegistrationField(field)
    ? FIELD_MESSAGES[field]
    : GENERIC_INPUT_MESSAGE;
}

export function isKnownRegistrationField(field: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIELD_MESSAGES, field);
}
