import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  collapseSpaces,
  cpfDigits,
  isoBirthDate,
  normalizeMeetingLink,
} from "./normalize.ts";

Deno.test("link da sala: conserta o que dá e ignora o que não é link", () => {
  assertEquals(normalizeMeetingLink(undefined), null);
  assertEquals(normalizeMeetingLink("  "), null);
  assertEquals(
    normalizeMeetingLink("meet.google.com/abc-defg-hij"),
    "https://meet.google.com/abc-defg-hij",
  );
  assertEquals(
    normalizeMeetingLink(" https://meet.google.com/abc-defg-hij "),
    "https://meet.google.com/abc-defg-hij",
  );
  assertEquals(
    normalizeMeetingLink("http://zoom.us/j/123"),
    "https://zoom.us/j/123",
  );
  assertEquals(normalizeMeetingLink("nenhum"), null);
  assertEquals(normalizeMeetingLink("não tenho"), null);
  assertEquals(normalizeMeetingLink("-"), null);
  // Nunca barra o cadastro: o que não é link https vira campo em branco.
  assertEquals(normalizeMeetingLink("javascript:alert(1)"), null);
  assertEquals(normalizeMeetingLink("mailto:a@b.com"), null);
  assertEquals(normalizeMeetingLink("https://user:pw@x.com"), null);
  assertEquals(normalizeMeetingLink(42), null);
  assertEquals(normalizeMeetingLink("https://localhost/sala"), null);
  assertEquals(normalizeMeetingLink("x".repeat(3000)), null);
});

Deno.test("link da sala colado junto de texto (caso Márcia, 02/12)", () => {
  assertEquals(
    normalizeMeetingLink("Link: https://meet.google.com/abc-defg-hij"),
    "https://meet.google.com/abc-defg-hij",
  );
  assertEquals(
    normalizeMeetingLink(
      "Participar com o Google Meet: https://meet.google.com/abc-defg-hij.",
    ),
    "https://meet.google.com/abc-defg-hij",
  );
  assertEquals(
    normalizeMeetingLink("https://meet.google.com/abc-defg-hij (minha sala)"),
    "https://meet.google.com/abc-defg-hij",
  );
  assertEquals(
    normalizeMeetingLink("meu zoom http://zoom.us/j/123?pwd=x"),
    "https://zoom.us/j/123?pwd=x",
  );
  assertEquals(normalizeMeetingLink("https:// meet.google.com/abc"), null);
});

Deno.test("CPF com pontuação vira só dígitos; tamanho errado é recusa", () => {
  assertEquals(cpfDigits("529.982.247-25"), "52998224725");
  assertEquals(cpfDigits(" 529 982 247 25 "), "52998224725");
  assertEquals(cpfDigits("529.982.247/25"), "52998224725");
  assertEquals(cpfDigits("5299822472"), null);
  assertEquals(cpfDigits("529A98224725"), null);
  assertEquals(cpfDigits(null), null);
});

Deno.test("data de nascimento em AAAA-MM-DD ou DD/MM/AAAA", () => {
  assertEquals(isoBirthDate("1990-05-31"), "1990-05-31");
  assertEquals(isoBirthDate("31/05/1990"), "1990-05-31");
  assertEquals(isoBirthDate("1/5/1990"), "1990-05-01");
  assertEquals(isoBirthDate("31-05-1990"), "1990-05-31");
  assertEquals(isoBirthDate("31/02/1990"), null);
  assertEquals(isoBirthDate("2999-01-01"), null);
  assertEquals(isoBirthDate("1850-01-01"), null);
  assertEquals(isoBirthDate("ontem"), null);
});

Deno.test("espaços repetidos", () => {
  assertEquals(collapseSpaces("  Márcia   de  Araújo "), "Márcia de Araújo");
});
