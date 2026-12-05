import { createClient } from "https://esm.sh/@supabase/supabase-js@2.93.3";
import { receiveSandboxInvoice } from "../_shared/stripe-sandbox-invoices.ts";

Deno.serve(async (request) => {
  if (Deno.env.get("INTERNATIONAL_CHECKOUT_SANDBOX") !== "1") {
    return new Response(null, { status: 404 });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("STRIPE_SANDBOX_WEBHOOK_SECRET") ?? "";
  const url = Deno.env.get("SUPABASE_URL");
  const roleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret.startsWith("whsec_") || !url || !roleKey) {
    return new Response(null, { status: 503 });
  }
  try {
    const client = createClient(url, roleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const result = await receiveSandboxInvoice(
      await request.text(),
      request.headers.get("Stripe-Signature") ?? "",
      secret,
      Math.floor(Date.now() / 1000),
      async (notice) => {
        const { error } = await client.rpc("apply_stripe_sandbox_invoice", {
          p_event_id: notice.eventId,
          p_invoice_id: notice.invoiceId,
          p_subscription_id: notice.subscriptionId,
          p_state: notice.state,
          p_amount_minor: notice.amountMinor,
          p_currency: notice.currency,
          p_initial_invoice: notice.initialInvoice,
        });
        if (error) throw new Error("stripe_sandbox_projection_failed");
      },
      async (notice) => {
        const { error } = await client.rpc("bind_stripe_sandbox_checkout", {
          p_session_id: notice.sessionId,
          p_subscription_id: notice.subscriptionId,
          p_country: notice.country,
          p_currency: notice.currency,
          p_amount_minor: notice.amountMinor,
        });
        if (error) throw new Error("stripe_sandbox_checkout_binding_failed");
      },
    );
    return new Response(null, { status: result === "rejected" ? 400 : 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
});
