const encoder = new TextEncoder();
const MAX_SIGNATURE_AGE_SECONDS = 300;

export type InvoiceNotice = {
  eventId: string;
  invoiceId: string;
  state: "paid" | "payment_failed";
};

// The store must atomically deduplicate event IDs, project by invoice ID,
// and keep paid invoices paid on a late failure. Rejecting makes Stripe retry.
export async function receiveSandboxInvoice(
  payload: string,
  signatureHeader: string,
  endpointSecret: string,
  nowSeconds: number,
  persist: (notice: InvoiceNotice) => Promise<void>,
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
  await persist({
    eventId: event.id,
    invoiceId: invoice.id,
    state: event.type === "invoice.paid" ? "paid" : "payment_failed",
  });
  return "accepted";
}
