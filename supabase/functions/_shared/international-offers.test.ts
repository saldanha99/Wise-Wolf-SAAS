import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  INTERNATIONAL_OFFERS,
  monthlyOfferLabel,
  resolveLeadMarket,
  sandboxCheckoutParams,
} from "./international-offers.ts";

Deno.test("a confirmação Portugal prevalece sobre DDI brasileiro", () => {
  const decision = resolveLeadMarket("pt", [{
    source: "calling_code",
    country: "BR",
  }]);
  assertEquals(decision.action, "stripe_sandbox");
  if (decision.action === "stripe_sandbox") {
    assertEquals(decision.offer.currency, "eur");
    assertEquals(decision.source, "lead_declared");
  }
});

Deno.test("pistas conflitantes não selecionam oferta sem confirmação", () => {
  assertEquals(
    resolveLeadMarket(null, [
      { source: "landing_page", country: "PT" },
      { source: "ip", country: "US" },
    ]).action,
    "confirm_country",
  );
  assertEquals(resolveLeadMarket(null, []).action, "confirm_country");
});

Deno.test("Brasil preserva Asaas e mercados sem oferta seguem para atendimento", () => {
  assertEquals(resolveLeadMarket("BR", []).action, "asaas");
  assertEquals(resolveLeadMarket("CA", []).action, "human_handoff");
});

Deno.test("preço, moeda e Price ID são amarrados ao mercado", () => {
  for (const market of ["PT", "US"] as const) {
    const offer = INTERNATIONAL_OFFERS[market];
    const params = sandboxCheckoutParams(
      market,
      "offer-123",
      "https://test.invalid/ok",
      "https://test.invalid/back",
    );
    assertEquals(offer.unitAmount, market === "PT" ? 10900 : 11900);
    assertEquals(offer.currency, market === "PT" ? "eur" : "usd");
    assertEquals(
      monthlyOfferLabel(offer).replace(/\s/g, ""),
      market === "PT" ? "€109/mês" : "US$119/mês",
    );
    assertEquals(params.get("mode"), "subscription");
    assertEquals(params.get("line_items[0][price]"), offer.sandboxPriceId);
    assertEquals(params.get("adaptive_pricing[enabled]"), "false");
    assertEquals(params.get("subscription_data[metadata][market]"), market);
  }
});
