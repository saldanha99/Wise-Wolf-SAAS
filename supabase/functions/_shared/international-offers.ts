export const INTERNATIONAL_OFFERS = {
  PT: {
    path: "/ingles-para-morar-fora/portugal",
    currency: "eur",
    unitAmount: 10900,
    sandboxPriceId: "price_1UjNJvBkl6797u2ufnfz2Igs",
    zone: "Europe/Lisbon",
  },
  US: {
    path: "/ingles-para-morar-fora/estados-unidos",
    currency: "usd",
    unitAmount: 11900,
    sandboxPriceId: "price_1UjNJwBkl6797u2uNtQN8bKb",
    zone: "America/New_York",
  },
} as const;

type Market = keyof typeof INTERNATIONAL_OFFERS;
export type CountryHint = {
  source: "landing_page" | "ip" | "calling_code";
  country: string;
};

export const PILOT_CLASSES = { durationMinutes: 30, perWeek: 2 } as const;

export function resolveLeadMarket(
  confirmedCountry: string | null,
  hints: readonly CountryHint[],
) {
  const country = confirmedCountry?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(country)) {
    return { action: "confirm_country", hints } as const;
  }
  const context = { country, source: "lead_declared", hints } as const;
  if (country === "BR") return { action: "asaas", ...context } as const;
  if (country === "PT" || country === "US") {
    return {
      action: "stripe_sandbox",
      ...context,
      offer: INTERNATIONAL_OFFERS[country],
    } as const;
  }
  return { action: "human_handoff", ...context } as const;
}

export function monthlyOfferLabel(
  offer: (typeof INTERNATIONAL_OFFERS)[Market],
) {
  const amount = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: offer.currency.toUpperCase(),
    maximumFractionDigits: 0,
  }).format(offer.unitAmount / 100);
  return `${amount}/mês`;
}

// Invoke only after verifying the signed enrollment offer and the confirmed
// market server-side. Return URLs are fixed by the sandbox caller.
export function sandboxCheckoutParams(
  country: Market,
  enrollmentOfferId: string,
  successUrl: string,
  cancelUrl: string,
) {
  return new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": INTERNATIONAL_OFFERS[country].sandboxPriceId,
    "line_items[0][quantity]": "1",
    "adaptive_pricing[enabled]": "false",
    billing_address_collection: "required",
    client_reference_id: enrollmentOfferId,
    "subscription_data[metadata][enrollment_offer_id]": enrollmentOfferId,
    "subscription_data[metadata][market]": country,
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
}
