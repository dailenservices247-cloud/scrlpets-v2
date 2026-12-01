import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sendNotificationToUser } from "@/lib/support/email";
import { createTransfer, isStripeConfigured } from "./stripe";

/**
 * One handler for every Stripe event this platform cares about, so there is one
 * signature check and one livemode guard rather than a set that drift apart.
 *
 * Two routes call it — `/api/webhooks/stripe` (the one to register) and the
 * original `/api/webhooks/stripe-identity`, which stays alive because its secret
 * is already configured in production and a dead URL is a silently dropped event.
 *
 * The SECRET is not resolved here, though. Stripe signs each endpoint's events
 * with that endpoint's own signing secret, so each route passes its own and this
 * handler never guesses. It used to fall back from `STRIPE_WEBHOOK_SECRET` to
 * `STRIPE_IDENTITY_WEBHOOK_SECRET`, which is correct only while ONE Stripe
 * endpoint serves both URLs — true today, and false the moment a separate
 * payments endpoint is registered. At that point every payment event would fail
 * verification against the identity endpoint's secret, and the fallback is what
 * would hide the reason: the symptom is `bad_signature`, which reads as a forged
 * request rather than as the wrong secret for this endpoint. A missing secret
 * now says `not_configured` instead.
 */

const TOLERANCE_SECONDS = 300;

export function verifySignature(payload: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const timestamp = parts["t"];
  const signature = parts["v1"];
  if (!timestamp || !signature) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

type StripeEvent = {
  type: string;
  livemode?: boolean;
  data: {
    object: {
      id: string;
      mode?: string;
      status?: string | null;
      payment_status?: string | null;
      amount_received?: number;
      amount_refunded?: number;
      amount?: number;
      total_details?: { amount_tax?: number | null } | null;
      payment_intent?: string | { id?: string } | null;
      subscription?: string | { id?: string } | null;
      client_reference_id?: string | null;
      current_period_end?: number;
      reason?: string | null;
      metadata?: Record<string, string>;
      charges_enabled?: boolean;
      payouts_enabled?: boolean;
      details_submitted?: boolean;
      requirements?: { currently_due?: string[] };
    };
  };
};

export type WebhookOutcome = { status: number; body: Record<string, unknown> };

export async function handleStripeWebhook(
  request: Request,
  /** This endpoint's own signing secret. Required, so a new route cannot silently inherit another's. */
  secret: string | undefined,
): Promise<WebhookOutcome> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !serviceKey) {
    return { status: 503, body: { error: "not_configured" } };
  }

  const payload = await request.text();
  if (!verifySignature(payload, request.headers.get("stripe-signature"), secret)) {
    return { status: 400, body: { error: "bad_signature" } };
  }

  const event = JSON.parse(payload) as StripeEvent;

  /**
   * A valid signature proves the event came from Stripe. It does NOT prove it
   * came from the LIVE Stripe — a test-mode endpoint signs test-mode events with
   * its own perfectly valid secret.
   *
   * This mattered for identity (test-mode Identity accepts synthetic documents,
   * so a test event would hand out a verified badge for a fake ID). It matters
   * MORE here: a test-mode `payment_intent.succeeded` would book real money as
   * captured against a real order, and the animal would ship against a payment
   * that does not exist.
   */
  if (process.env.VERCEL_ENV === "production" && event.livemode !== true) {
    return { status: 400, body: { error: "test_mode_event_in_production" } };
  }

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey);
  const object = event.data.object;

  // ---------------------------------------------------------------- payments
  if (event.type === "payment_intent.succeeded") {
    // Stripe reports what it actually captured. Trusting a metadata amount would
    // let a crafted intent book more than was paid.
    const amount = object.amount_received ?? object.amount;
    const promoId = object.metadata?.promo_id;
    const tipId = object.metadata?.tip_id;

    if (promoId) {
      if (!amount) return { status: 200, body: { received: true, ignored: "missing_metadata" } };
      const { error } = await supabase.rpc("activate_paid_promo_campaign", {
        target_promo: promoId,
        payment_intent_id: object.id,
        paid_cents: amount,
      });
      if (error) return { status: 500, body: { error: "promo_activation_failed" } };
      return { status: 200, body: { received: true } };
    }

    if (tipId) {
      if (!amount) return { status: 200, body: { received: true, ignored: "missing_metadata" } };
      const { error } = await supabase.rpc("record_creator_tip_payment", {
        target_tip: tipId,
        payment_intent_id: object.id,
        paid_cents: amount,
      });
      if (error) return { status: 500, body: { error: "tip_payment_write_failed" } };

      if (typeof supabase.from === "function" && isStripeConfigured()) {
        const { data: tipRow } = await supabase
          .from("creator_tips")
          .select("id,recipient_id,creator_net_cents,currency,status,stripe_transfer_id")
          .eq("id", tipId)
          .maybeSingle();

        const tip = tipRow as {
          id: string;
          recipient_id: string;
          creator_net_cents: number;
          currency: string | null;
          status: string;
          stripe_transfer_id: string | null;
        } | null;

        if (tip && tip.status === "succeeded" && !tip.stripe_transfer_id && tip.creator_net_cents > 0) {
          const { data: payoutRow } = await supabase
            .from("seller_payout_accounts")
            .select("stripe_account_id,payouts_enabled")
            .eq("profile_id", tip.recipient_id)
            .maybeSingle();

          const payout = payoutRow as { stripe_account_id: string; payouts_enabled: boolean } | null;
          if (payout?.payouts_enabled && payout?.stripe_account_id) {
            const xfer = await createTransfer({
              amountCents: tip.creator_net_cents,
              currency: tip.currency ?? "usd",
              destinationAccountId: payout.stripe_account_id,
              orderId: `tip_${tip.id}`,
              payoutId: tip.id,
              leg: "creator_tip",
            });
            if (xfer.ok) {
              await supabase
                .from("creator_tips")
                .update({ status: "transferred", stripe_transfer_id: xfer.data.id })
                .eq("id", tip.id);
            }
          }
        }
      }

      return { status: 200, body: { received: true } };
    }

    const orderId = object.metadata?.order_id;
    const kind = object.metadata?.payment_kind;
    if (!orderId || !kind || !amount) return { status: 200, body: { received: true, ignored: "missing_metadata" } };

    const { error } = await supabase.rpc("record_order_payment", {
      target_order: orderId,
      payment_kind: kind,
      amount,
      payment_intent_id: object.id,
    });
    // record_order_payment is idempotent on the intent id, so a redelivery
    // returns the existing row rather than double-booking.
    if (error) return { status: 500, body: { error: "payment_write_failed" } };
    if (typeof supabase.from === "function") {
      try {
        const { data: ord } = await supabase
          .from("orders")
          .select("buyer_id,seller_id,title_snapshot")
          .eq("id", orderId)
          .maybeSingle();
        if (ord) {
          const o = ord as { buyer_id: string; seller_id: string; title_snapshot?: string };
          void Promise.all([
            sendNotificationToUser(o.buyer_id, {
              subject: "Payment Held Safely — Scrlpets",
              heading: "Payment Confirmed",
              body: `Your payment for "${o.title_snapshot ?? "your order"}" is held under Scrlpets Buyer Protection.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
            sendNotificationToUser(o.seller_id, {
              subject: "New Paid Order Ready to Fulfill",
              heading: "Held Payment Captured",
              body: `Buyer funds for "${o.title_snapshot ?? "your order"}" are held and ready for fulfilment.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
          ]);
        }
      } catch {
        // non-fatal
      }
    }
    return { status: 200, body: { received: true } };
  }

  // ------------------------------------------------------------- chargebacks
  if (event.type === "charge.dispute.created") {
    const orderId = object.metadata?.order_id ?? null;
    const paymentIntentId =
      typeof object.payment_intent === "string"
        ? object.payment_intent
        : (object.payment_intent?.id ?? null);

    if (!orderId && !paymentIntentId) {
      return { status: 200, body: { received: true, ignored: "missing_dispute_target" } };
    }

    const { error } = await supabase.rpc("freeze_order_on_dispute", {
      target_order: orderId,
      payment_intent_id: paymentIntentId,
      dispute_id: object.id,
      dispute_reason: object.reason ?? null,
    });
    if (error) return { status: 500, body: { error: "dispute_freeze_failed" } };
    if (orderId && typeof supabase.from === "function") {
      try {
        const { data: ord } = await supabase
          .from("orders")
          .select("buyer_id,seller_id,title_snapshot")
          .eq("id", orderId)
          .maybeSingle();
        if (ord) {
          const o = ord as { buyer_id: string; seller_id: string; title_snapshot?: string };
          void Promise.all([
            sendNotificationToUser(o.buyer_id, {
              subject: "Order Hold Updated — Chargeback Opened",
              heading: "Payment Dispute Opened",
              body: `A payment dispute was opened on "${o.title_snapshot ?? "your order"}". Funds remain frozen during review.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
            sendNotificationToUser(o.seller_id, {
              subject: "Action Required — Payment Dispute Opened",
              heading: "Payment Dispute Opened",
              body: `A payment dispute was opened on "${o.title_snapshot ?? "your order"}". Payout is frozen during review.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
          ]);
        }
      } catch {
        // non-fatal
      }
    }
    return { status: 200, body: { received: true } };
  }

  if (event.type === "charge.dispute.closed") {
    const orderId = object.metadata?.order_id ?? null;
    const paymentIntentId =
      typeof object.payment_intent === "string"
        ? object.payment_intent
        : (object.payment_intent?.id ?? null);

    if (!orderId && !paymentIntentId) {
      return { status: 200, body: { received: true, ignored: "missing_dispute_target" } };
    }

    const { error } = await supabase.rpc("resolve_order_dispute_webhook", {
      target_order: orderId,
      payment_intent_id: paymentIntentId,
      dispute_id: object.id,
      outcome: object.status === "won" ? "won" : "lost",
    });
    if (error) return { status: 500, body: { error: "dispute_resolution_failed" } };
    if (orderId && typeof supabase.from === "function") {
      try {
        const { data: ord } = await supabase
          .from("orders")
          .select("buyer_id,seller_id,title_snapshot")
          .eq("id", orderId)
          .maybeSingle();
        if (ord) {
          const o = ord as { buyer_id: string; seller_id: string; title_snapshot?: string };
          const outcomeText = object.status === "won" ? "won" : "closed";
          void Promise.all([
            sendNotificationToUser(o.buyer_id, {
              subject: `Dispute ${outcomeText} — Scrlpets`,
              heading: "Payment Dispute Closed",
              body: `The payment dispute on "${o.title_snapshot ?? "your order"}" has been ${outcomeText}.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
            sendNotificationToUser(o.seller_id, {
              subject: `Dispute ${outcomeText} — Scrlpets`,
              heading: "Payment Dispute Closed",
              body: `The payment dispute on "${o.title_snapshot ?? "your order"}" has been ${outcomeText}.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
          ]);
        }
      } catch {
        // non-fatal
      }
    }
    return { status: 200, body: { received: true } };
  }

  if (event.type === "charge.refunded") {
    const orderId = object.metadata?.order_id ?? null;
    const paymentIntentId =
      typeof object.payment_intent === "string"
        ? object.payment_intent
        : (object.payment_intent?.id ?? null);

    if (!orderId && !paymentIntentId) {
      return { status: 200, body: { received: true, ignored: "missing_refund_target" } };
    }

    const { error } = await supabase.rpc("record_external_stripe_refund", {
      target_order: orderId,
      payment_intent_id: paymentIntentId,
      refunded_cents: object.amount_refunded ?? 0,
    });
    if (error) return { status: 500, body: { error: "external_refund_write_failed" } };
    if (orderId && typeof supabase.from === "function") {
      try {
        const { data: ord } = await supabase
          .from("orders")
          .select("buyer_id,seller_id,title_snapshot")
          .eq("id", orderId)
          .maybeSingle();
        if (ord) {
          const o = ord as { buyer_id: string; seller_id: string; title_snapshot?: string };
          void Promise.all([
            sendNotificationToUser(o.buyer_id, {
              subject: "Refund Recorded — Scrlpets",
              heading: "Order Refund Recorded",
              body: `A refund for "${o.title_snapshot ?? "your order"}" has been recorded.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
            sendNotificationToUser(o.seller_id, {
              subject: "Refund Recorded — Scrlpets",
              heading: "Order Refund Recorded",
              body: `A refund for "${o.title_snapshot ?? "your order"}" has been recorded.`,
              actionLabel: "View Order",
              actionPath: `/orders/${orderId}`,
            }, "orders"),
          ]);
        }
      } catch {
        // non-fatal
      }
    }
    return { status: 200, body: { received: true } };
  }

  // ------------------------------------------------------------- connect
  if (event.type === "account.updated") {
    const profileId = object.metadata?.profile_id;
    if (!profileId) return { status: 200, body: { received: true, ignored: "no_profile" } };

    const { error } = await supabase.rpc("upsert_payout_account", {
      target_profile: profileId,
      account_id: object.id,
      charges: Boolean(object.charges_enabled),
      payouts: Boolean(object.payouts_enabled),
      submitted: Boolean(object.details_submitted),
      requirements: object.requirements?.currently_due ?? [],
    });
    if (error) return { status: 500, body: { error: "account_write_failed" } };
    return { status: 200, body: { received: true } };
  }

  // ------------------------------------------------------------ identity
  const identityStatus =
    event.type === "identity.verification_session.verified"
      ? "verified"
      : event.type === "identity.verification_session.requires_input"
        ? "failed"
        : event.type === "identity.verification_session.canceled"
          ? "canceled"
          : null;

  if (identityStatus) {
    const profileId = object.metadata?.profile_id;
    if (!profileId) return { status: 200, body: { received: true, ignored: "no_profile" } };
    const { error } = await supabase.rpc("record_identity_result", {
      target_profile: profileId,
      session_ref: object.id,
      new_status: identityStatus,
    });
    if (error) return { status: 500, body: { error: "write_failed" } };
    return { status: 200, body: { received: true } };
  }

  // ------------------------------------------------------------- subscriptions
  if (event.type === "checkout.session.completed") {
    if (object.payment_status === "unpaid") {
      return { status: 200, body: { received: true, ignored: "unpaid" } };
    }
    const taxAmount = object.total_details?.amount_tax ?? 0;
    if (object.metadata?.order_id && taxAmount > 0) {
      await supabase.rpc("record_order_tax", {
        target_order: object.metadata.order_id,
        amount_tax: taxAmount,
      });
    }
    const subscriptionId =
      typeof object.subscription === "string"
        ? object.subscription
        : (object.subscription?.id ?? null);
    const profileId = object.metadata?.profile_id ?? object.client_reference_id;
    const tierKey = object.metadata?.tier_key;

    if ((object.mode === "subscription" || subscriptionId) && profileId && tierKey && subscriptionId) {
      let periodEnd: string | null = null;
      if (typeof object.current_period_end === "number" && object.current_period_end > 0) {
        periodEnd = new Date(object.current_period_end * 1000).toISOString();
      } else if (object.metadata?.term_months) {
        const parsedMonths = Number(object.metadata.term_months);
        if (Number.isInteger(parsedMonths) && parsedMonths >= 1 && parsedMonths <= 36) {
          const endDate = new Date();
          endDate.setUTCMonth(endDate.getUTCMonth() + parsedMonths);
          periodEnd = endDate.toISOString();
        }
      }
      const { error } = await supabase.rpc("activate_paid_subscription", {
        target_profile: profileId,
        target_tier: tierKey,
        stripe_sub_id: subscriptionId,
        period_end: periodEnd,
      });
      if (error) return { status: 500, body: { error: "subscription_activation_failed" } };
    }
    return { status: 200, body: { received: true } };
  }

  if (event.type === "customer.subscription.updated") {
    const subId = object.id.startsWith("sub_") ? object.id : null;
    if (!subId) {
      return { status: 200, body: { received: true, ignored: "missing_subscription_id" } };
    }
    if (object.status === "canceled" || object.status === "unpaid") {
      const { error } = await supabase.rpc("cancel_stripe_subscription", {
        stripe_sub_id: subId,
      });
      if (error) return { status: 500, body: { error: "subscription_cancel_failed" } };
      return { status: 200, body: { received: true } };
    }
    if (typeof supabase.from === "function") {
      const patch: Record<string, unknown> = {};
      if (object.status === "past_due") patch.status = "past_due";
      else if (object.status === "active") patch.status = "active";
      if (typeof object.current_period_end === "number" && object.current_period_end > 0) {
        patch.current_period_end = new Date(object.current_period_end * 1000).toISOString();
      }
      if (Object.keys(patch).length > 0) {
        await supabase.from("subscriptions").update(patch).eq("stripe_subscription_id", subId);
      }
    }
    return { status: 200, body: { received: true } };
  }

  if (event.type === "invoice.payment_failed") {
    const subscriptionId =
      typeof object.subscription === "string"
        ? object.subscription
        : (object.subscription?.id ?? null);
    if (subscriptionId && typeof supabase.from === "function") {
      await supabase
        .from("subscriptions")
        .update({ status: "past_due" })
        .eq("stripe_subscription_id", subscriptionId)
        .eq("status", "active");
    }
    return { status: 200, body: { received: true } };
  }

  if (event.type === "customer.subscription.deleted") {
    const subscriptionId =
      object.id.startsWith("sub_")
        ? object.id
        : typeof object.subscription === "string"
          ? object.subscription
          : (object.subscription?.id ?? null);
    if (!subscriptionId) {
      return { status: 200, body: { received: true, ignored: "missing_subscription_id" } };
    }
    const { error } = await supabase.rpc("cancel_stripe_subscription", {
      stripe_sub_id: subscriptionId,
    });
    if (error) return { status: 500, body: { error: "subscription_cancel_failed" } };
    return { status: 200, body: { received: true } };
  }

  // An unrecognised event is acknowledged, not failed — returning non-2xx makes
  // Stripe retry something this app will never handle.
  return { status: 200, body: { received: true } };
}
