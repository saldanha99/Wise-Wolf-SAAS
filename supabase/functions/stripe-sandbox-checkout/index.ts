import { createClient } from "https://esm.sh/@supabase/supabase-js@2.93.3";
import {
  resolveLeadMarket,
  sandboxCheckoutParams,
} from "../_shared/international-offers.ts";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  if (Deno.env.get("INTERNATIONAL_CHECKOUT_SANDBOX") !== "1") {
    return new Response(null, { status: 404 });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const stripeKey = Deno.env.get("STRIPE_SANDBOX_API_KEY") ?? "";
  const returnUrl = Deno.env.get("STRIPE_SANDBOX_RETURN_URL");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const roleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (
    !/^(rk|sk)_test_/.test(stripeKey) || !returnUrl || !supabaseUrl || !roleKey
  ) {
    return new Response(null, { status: 503 });
  }
  const bearer = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)
    ?.[1];
  if (!bearer) return new Response(null, { status: 401 });
  const client = createClient(supabaseUrl, roleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const { data: auth } = await client.auth.getUser(bearer);
    if (!auth.user) return new Response(null, { status: 401 });
    const body = await request.json().catch(() => null);
    if (
      typeof body?.offerId !== "string" || !uuid.test(body.offerId) ||
      typeof body.confirmedBillingCountry !== "string"
    ) {
      return new Response(null, { status: 400 });
    }
    const decision = resolveLeadMarket(body.confirmedBillingCountry, []);
    if (
      decision.action !== "stripe_sandbox" ||
      (decision.country !== "PT" && decision.country !== "US") ||
      body.confirmedAmountMinor !== decision.offer.unitAmount ||
      body.confirmedCurrency !== decision.offer.currency
    ) {
      return new Response(null, { status: 409 });
    }
    const args = {
      p_offer_id: body.offerId,
      p_user_id: auth.user.id,
      p_market: decision.country,
      p_currency: decision.offer.currency,
      p_amount_minor: decision.offer.unitAmount,
    };
    const prepared = await client.rpc("prepare_stripe_sandbox_checkout", args);
    if (prepared.error) {
      return new Response(null, {
        status: prepared.error.code === "42501" ? 403 : 409,
      });
    }
    const completed = new URL(returnUrl);
    const cancelled = new URL(returnUrl);
    completed.searchParams.set("checkout", "returned");
    cancelled.searchParams.set("checkout", "cancelled");
    const params = sandboxCheckoutParams(
      decision.country,
      body.offerId,
      completed.href,
      cancelled.href,
    );
    params.set("integration_identifier", "wise-wolf-sandbox-kqzjvmdr");
    const checkout = await fetch(
      "https://api.stripe.com/v1/checkout/sessions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Stripe-Version": "2026-11-18.endive",
          "Idempotency-Key": `wise-wolf:stripe-sandbox:${body.offerId}`,
        },
        body: params,
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!checkout.ok) return new Response(null, { status: 503 });
    const session = await checkout.json();
    if (
      session?.livemode !== false || typeof session.id !== "string" ||
      !session.id.startsWith("cs_test_") || typeof session.url !== "string" ||
      new URL(session.url).origin !== "https://checkout.stripe.com"
    ) {
      return new Response(null, { status: 503 });
    }
    const registered = await client.rpc("prepare_stripe_sandbox_checkout", {
      ...args,
      p_session_id: session.id,
    });
    if (registered.error) return new Response(null, { status: 409 });
    return Response.json({ url: session.url });
  } catch {
    return new Response(null, { status: 503 });
  }
});
