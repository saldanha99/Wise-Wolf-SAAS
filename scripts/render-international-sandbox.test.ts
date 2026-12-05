import {
  assert,
  assertFalse,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { renderSandboxOfferPage } from "./render-international-sandbox.ts";

Deno.test("prévia estática traz o preço do mercado no HTML e apenas o idioma existente", () => {
  const pt = renderSandboxOfferPage("PT");
  const us = renderSandboxOfferPage("US");
  assert(pt.replace(/\s/g, "").includes("€109/mês"));
  assert(us.replace(/\s/g, "").includes("US$119/mês"));
  for (const html of [pt, us]) {
    assert(html.includes('lang="pt-BR"'));
    assert(html.includes('content="noindex"'));
    assertFalse(html.includes("hreflang"));
    assertFalse(html.includes("<script"));
  }
});
