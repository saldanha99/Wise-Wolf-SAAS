// Run with Deno and a temporary installation of @electric-sql/pglite.
// WW_PGLITE_MODULE is the absolute path to its dist/index.js.
import assert from "node:assert/strict";
import {
  monthlyOfferLabel,
  resolveLeadMarket,
} from "../supabase/functions/_shared/international-offers.ts";
import { receiveSandboxInvoice } from "../supabase/functions/_shared/stripe-sandbox-invoices.ts";

const { PGlite } = await import(Deno.env.get("WW_PGLITE_MODULE"));
const migration = new URL(
  "../supabase/migrations/20261206010000_stripe_sandbox_enrollment.sql",
  import.meta.url,
);
const encoder = new TextEncoder();
const secret = "whsec_local_fixture";
const timestamp = 1_800_000_000;

Deno.test("assinatura, CRM, baixa transacional, vagas e LEI 10 de teste", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create schema private;
      create schema auth;
      create role anon;
      create role authenticated;
      create role service_role;
      create function auth.jwt() returns jsonb language sql
        as 'select current_setting(''request.jwt.claims'')::jsonb';
      set request.jwt.claims = '{"role":"service_role"}';
      create table public.offers(id uuid primary key, opportunity_id uuid, tenant_id text, processing_by uuid, kind text, revoked_at timestamptz, consumed_at timestamptz, expires_at timestamptz default now()+interval '1 hour', payload jsonb default '{"classesPerWeek":2}');
      create table public.opportunities(id uuid primary key, tenant_id text, is_test_fixture boolean);
      create table public.profiles(id uuid primary key, tenant_id text, is_test_account boolean);
      create table public.crm_leads(id uuid primary key, phone text, tenant_id text);
      create table public.whatsapp_conversations(id uuid primary key, phone text, tenant_id text);
      create table private.enrollment_offer_schedule_slots(offer_id uuid, reserved_by uuid, status text, reservation_expires_at timestamptz);
      create table public.sandbox_booking(offer_id uuid, slot integer, primary key (offer_id, slot));
      create function public.desk_actor_can_work(uuid,text,uuid) returns boolean language sql
        as 'select $2 = ''fixture-school'' and $1 = ''11111111-1111-4111-8111-111111111111''::uuid';
      create function private.desk_lead_for_phone(text,text) returns public.crm_leads language sql
        as 'select c from public.crm_leads c where tenant_id = $1 and phone = $2';
      create function public.materialize_enrollment_offer_schedule(uuid,uuid) returns jsonb language plpgsql as $$
      begin
        insert into public.sandbox_booking values ($1, 1);
        if $1 = '44444444-4444-4444-8444-444444444444'::uuid then
          return '{"success":false,"error":"SCHEDULE_UNAVAILABLE"}';
        end if;
        insert into public.sandbox_booking values ($1, 2);
        return '{"success":true}';
      end; $$;
      insert into public.opportunities values ('22222222-2222-4222-8222-222222222222', 'fixture-school', true);
      insert into public.profiles values ('11111111-1111-4111-8111-111111111111', 'fixture-school', true);
      insert into public.offers(id,opportunity_id,tenant_id,processing_by,kind) values
        ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','fixture-school','11111111-1111-4111-8111-111111111111','ENROLLMENT'),
        ('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222','fixture-school','11111111-1111-4111-8111-111111111111','ENROLLMENT');
      insert into private.enrollment_offer_schedule_slots
      select o.id, o.processing_by, 'RESERVED', now()+interval '10 minutes'
      from public.offers o cross join generate_series(1,2);
      insert into public.crm_leads values ('55555555-5555-4555-8555-555555555555', '+5500000000000', 'fixture-school');
      insert into public.whatsapp_conversations values ('66666666-6666-4666-8666-666666666666', '+5500000000000', 'fixture-school');
    `);
    await db.exec(await Deno.readTextFile(migration));
    const actor = "11111111-1111-4111-8111-111111111111";
    const conversation = "66666666-6666-4666-8666-666666666666";
    const result = await db.query(
      "select public.stripe_sandbox_desk_market($1, $2, $3, $4) as country",
      [actor, "fixture-school", conversation, "PT"],
    );
    const market = resolveLeadMarket(result.rows[0].country, [{
      source: "calling_code",
      country: "BR",
    }]);
    assert.equal(market.action, "stripe_sandbox");
    assert.equal(
      monthlyOfferLabel(market.offer).replace(/\s/g, ""),
      "€109/mês",
    );
    await assert.rejects(db.query(
      "select public.stripe_sandbox_desk_market($1, $2, $3, $4)",
      [actor, "other-school", conversation, "US"],
    ));

    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    async function signature(body) {
      const digest = await crypto.subtle.sign(
        "HMAC",
        key,
        encoder.encode(`${timestamp}.${body}`),
      );
      const hex = [...new Uint8Array(digest)].map((byte) =>
        byte.toString(16).padStart(2, "0")
      ).join("");
      return `t=${timestamp},v1=${hex}`;
    }
    for (
      const [subscription, offerId] of [
        ["sub_fixture", "33333333-3333-4333-8333-333333333333"],
        ["sub_conflict", "44444444-4444-4444-8444-444444444444"],
      ]
    ) {
      const session = `cs_test_${subscription}`;
      await db.query(
        "select public.prepare_stripe_sandbox_checkout($1,$2,$3,$4,$5,$6)",
        [
          offerId,
          actor,
          market.country,
          market.offer.currency,
          market.offer.unitAmount,
          session,
        ],
      );
      const body = JSON.stringify({
        livemode: false,
        type: "checkout.session.completed",
        data: {
          object: {
            id: session,
            object: "checkout.session",
            mode: "subscription",
            subscription,
            currency: market.offer.currency,
            amount_total: market.offer.unitAmount,
            customer_details: { address: { country: market.country } },
          },
        },
      });
      assert.equal(
        await receiveSandboxInvoice(
          body,
          await signature(body),
          secret,
          timestamp,
          () => {
            throw new Error("checkout session is not a paid invoice");
          },
          async (notice) => {
            await db.query(
              "select public.bind_stripe_sandbox_checkout($1,$2,$3,$4,$5)",
              [
                notice.sessionId,
                notice.subscriptionId,
                notice.country,
                notice.currency,
                notice.amountMinor,
              ],
            );
          },
        ),
        "accepted",
      );
    }
    async function invoice(
      event,
      invoiceId,
      subscriptionId,
      paid,
      initialInvoice = true,
    ) {
      const body = JSON.stringify({
        id: event,
        livemode: false,
        type: paid ? "invoice.paid" : "invoice.payment_failed",
        data: {
          object: {
            object: "invoice",
            id: invoiceId,
            status: paid ? "paid" : "open",
            currency: market.offer.currency,
            amount_paid: paid ? market.offer.unitAmount : 0,
            amount_due: market.offer.unitAmount,
            billing_reason: initialInvoice
              ? "subscription_create"
              : "subscription_cycle",
            parent: {
              type: "subscription_details",
              subscription_details: { subscription: subscriptionId },
            },
          },
        },
      });
      let outcome;
      assert.equal(
        await receiveSandboxInvoice(
          body,
          await signature(body),
          secret,
          timestamp,
          async (notice) => {
            const { rows } = await db.query(
              "select public.apply_stripe_sandbox_invoice($1,$2,$3,$4,$5,$6,$7) as outcome",
              [
                notice.eventId,
                notice.invoiceId,
                notice.subscriptionId,
                notice.state,
                notice.amountMinor,
                notice.currency,
                notice.initialInvoice,
              ],
            );
            outcome = rows[0].outcome;
          },
        ),
        "accepted",
      );
      return outcome;
    }
    assert.equal(
      await invoice("evt_fail", "in_first", "sub_fixture", false),
      "payment_failed",
    );
    assert.equal(
      (await db.query("select * from public.sandbox_booking")).rows.length,
      0,
    );
    assert.equal(
      await invoice("evt_paid", "in_first", "sub_fixture", true),
      "booked",
    );
    assert.equal(
      await invoice("evt_paid", "in_first", "sub_fixture", true),
      "duplicate",
    );
    assert.equal(
      await invoice("evt_paid2", "in_first", "sub_fixture", true),
      "duplicate_invoice",
    );
    assert.equal(
      await invoice("evt_late", "in_first", "sub_fixture", false),
      "duplicate_invoice",
    );
    assert.equal(
      await invoice("evt_renewal", "in_next", "sub_fixture", true, false),
      "paid",
    );
    assert.equal(
      await invoice("evt_conflict", "in_conflict", "sub_conflict", true),
      "schedule_review",
    );
    assert.equal(
      (await db.query("select * from public.sandbox_booking")).rows.length,
      2,
    );
    assert.deepEqual(
      (await db.query(
        "select state,purchase_event_id from private.stripe_sandbox_enrollment order by state",
      )).rows,
      [
        {
          state: "booked",
          purchase_event_id:
            "stripe_sandbox:33333333-3333-4333-8333-333333333333",
        },
        { state: "schedule_review", purchase_event_id: null },
      ],
    );
    // Verify that a conflict retains payment evidence for human follow-up.
    assert.deepEqual(
      (await db.query(
        "select state from private.stripe_sandbox_invoice where invoice_id='in_conflict'",
      )).rows,
      [{ state: "paid" }],
    );
  } finally {
    await db.close();
  }
});
