const encoder = new TextEncoder();
const MAX_SIGNATURE_AGE_SECONDS = 300;

export type CheckoutNotice = {
  sessionId: string;
  subscriptionId: string;
  country: string;
  currency: string;
  amountMinor: number;
};

export type InvoiceNotice = {
  eventId: string;
  invoiceId: string;
  state: "paid" | "payment_failed";
  subscriptionId: string;
  currency: string;
  amountMinor: number;
  initialInvoice: boolean;
};

// The store must atomically deduplicate event IDs, project by invoice ID,
// and keep paid invoices paid on a late failure. Rejecting makes Stripe retry.
export async function receiveSandboxInvoice(
  payload: string,
  signatureHeader: string,
  endpointSecret: string,
  nowSeconds: number,
  persist: (notice: InvoiceNotice) => Promise<void>,
  bindCheckout?: (notice: CheckoutNotice) => Promise<void>,
): Promise<"accepted" | "ignored" | "rejected"> {
  const fields = signatureHeader.split(",").map((part) =>
    part.trim().split("=")
  );
  const timestamps = fields.filter(([key]) => key === "t");
  const timestamp = timestamps[0]?.[1];
  if (
    !endpointSecret.startsWith("whsec_") || timestamps.length !== 1 ||
    !timestamp || !/^\d{1,12}$/.test(timestamp) ||
    Math.abs(nowSeconds - Number(timestamp)) > MAX_SIGNATURE_AGE_SECONDS
  ) {
    return "rejected";
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(endpointSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signedBytes = encoder.encode(`${timestamp}.${payload}`);
  const candidates = fields.filter(([name, value]) =>
    name === "v1" && /^[0-9a-f]{64}$/i.test(value ?? "")
  );
  const matches = await Promise.all(
    candidates.map(([, hex]) =>
      crypto.subtle.verify(
        "HMAC",
        key,
        Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16)),
        signedBytes,
      )
    ),
  );
  if (!matches.includes(true)) return "rejected";

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return "rejected";
  }
  if (event?.livemode !== false) return "rejected";
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data?.object;
    if (
      session?.object !== "checkout.session" ||
      session.mode !== "subscription" || !bindCheckout
    ) return "ignored";
    const country = session.customer_details?.address?.country;
    if (
      typeof session.id !== "string" || !session.id.startsWith("cs_test_") ||
      typeof session.subscription !== "string" ||
      !session.subscription.startsWith("sub_") ||
      typeof country !== "string" || typeof session.currency !== "string" ||
      !Number.isInteger(session.amount_total)
    ) return "rejected";
    await bindCheckout({
      sessionId: session.id,
      subscriptionId: session.subscription,
      country,
      currency: session.currency,
      amountMinor: session.amount_total,
    });
    return "accepted";
  }

  if (
    event.type !== "invoice.paid" && event.type !== "invoice.payment_failed"
  ) return "ignored";
  const invoice = event.data?.object;
  if (
    typeof event.id !== "string" || !event.id.startsWith("evt_") ||
    invoice?.object !== "invoice" || typeof invoice.id !== "string" ||
    !invoice.id.startsWith("in_") ||
    (event.type === "invoice.paid" && invoice.status !== "paid")
  ) {
    return "rejected";
  }
  const subscriptionId = invoice.parent?.subscription_details?.subscription;
  const amountMinor = event.type === "invoice.paid"
    ? invoice.amount_paid
    : invoice.amount_due;
  if (
    invoice.parent?.type !== "subscription_details" ||
    typeof subscriptionId !== "string" ||
    !/^sub_[A-Za-z0-9_]+$/.test(subscriptionId) ||
    typeof invoice.currency !== "string" ||
    !/^[a-z]{3}$/.test(invoice.currency) ||
    !Number.isInteger(amountMinor) || amountMinor < 0 ||
    amountMinor > 2147483647
  ) return "rejected";
  await persist({
    subscriptionId,
    amountMinor,
    currency: invoice.currency,
    initialInvoice: invoice.billing_reason === "subscription_create",
    eventId: event.id,
    invoiceId: invoice.id,
    state: event.type === "invoice.paid" ? "paid" : "payment_failed",
  });
  return "accepted";
}
