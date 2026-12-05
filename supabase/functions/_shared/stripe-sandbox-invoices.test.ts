import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  type InvoiceNotice,
  receiveSandboxInvoice,
} from "./stripe-sandbox-invoices.ts";

const secret = "whsec_fixture_only";
const now = 1_800_000_000;
const encoder = new TextEncoder();

async function signedInvoice(
  id: string,
  invoice: string,
  paid: boolean,
  livemode = false,
) {
  const body = JSON.stringify({
    id,
    livemode,
    type: paid ? "invoice.paid" : "invoice.payment_failed",
    data: {
      object: {
        id: invoice,
        object: "invoice",
        status: paid ? "paid" : "open",
        currency: "eur",
        amount_paid: 10900,
        amount_due: 10900,
        billing_reason: invoice === "in_first"
          ? "subscription_create"
          : "subscription_cycle",
        parent: {
          type: "subscription_details",
          subscription_details: { subscription: "sub_fixture" },
        },
      },
    },
  });
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`${now}.${body}`)),
  );
  const hash = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return [body, `t=${now},v1=${hash}`] as const;
}

Deno.test("processa primeira fatura e renovação e permite repetição segura na projeção", async () => {
  const events = new Set<string>();
  const invoices = new Map<string, InvoiceNotice["state"]>();
  const persist = (notice: InvoiceNotice) => {
    if (!events.has(notice.eventId)) {
      events.add(notice.eventId);
      if (invoices.get(notice.invoiceId) !== "paid") {
        invoices.set(notice.invoiceId, notice.state);
      }
    }
    return Promise.resolve();
  };
  for (
    const [event, invoice, paid] of [
      ["evt_first", "in_first", true],
      ["evt_first", "in_first", true],
      ["evt_failed", "in_next", false],
      ["evt_retry", "in_next", true],
      ["evt_late", "in_next", false],
    ] as const
  ) {
    assertEquals(
      await receiveSandboxInvoice(
        ...await signedInvoice(event, invoice, paid),
        secret,
        now,
        persist,
      ),
      "accepted",
    );
  }
  assertEquals(events.size, 4);
  assertEquals([...invoices], [["in_first", "paid"], ["in_next", "paid"]]);
});

Deno.test("rejeita adulteração, assinatura vencida e evento live", async () => {
  const [body, sig] = await signedInvoice("evt_ok", "in_ok", true);
  const persist = () => Promise.reject(new Error("should not persist"));
  assertEquals(
    await receiveSandboxInvoice(body + " ", sig, secret, now, persist),
    "rejected",
  );
  assertEquals(
    await receiveSandboxInvoice(body, sig, secret, now + 301, persist),
    "rejected",
  );
  assertEquals(
    await receiveSandboxInvoice(
      ...await signedInvoice("evt_live", "in_live", true, true),
      secret,
      now,
      persist,
    ),
    "rejected",
  );
});

Deno.test("propaga falha transitória para que o chamador responda 5xx", async () => {
  const signed = await signedInvoice("evt_ok", "in_ok", true);
  await assertRejects(() =>
    receiveSandboxInvoice(
      ...signed,
      secret,
      now,
      () => Promise.reject(new Error("database unavailable")),
    )
  );
});
