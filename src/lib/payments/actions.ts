"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import {
  resolveCanonicalSiteOrigin,
  sanitizeRelativeReturnPath,
} from "@/lib/security/site-origin";
import {
  createAccountLink,
  createCheckoutSession,
  createConnectAccount,
  createLoginLink,
  createPaymentIntent,
  isStripeConfigured,
} from "./stripe";

export type PayoutStatus = {
  configured: boolean;
  hasAccount: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  requirementsDue: string[];
};

/**
 * What the seller's settings page shows. Distinguishes "never started" from
 * "started and still under review" from "was working and Stripe has since asked
 * for more" — three states a seller needs told apart, because the action for
 * each is different and a single "not enabled" would flatten them.
 */
export async function getPayoutStatus(): Promise<PayoutStatus> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_payout_account");
  const row = (data as
    | {
        stripe_account_id: string;
        payouts_enabled: boolean;
        details_submitted: boolean;
        requirements_due: string[];
      }[]
    | null)?.[0];

  return {
    configured: isStripeConfigured(),
    hasAccount: Boolean(row),
    payoutsEnabled: Boolean(row?.payouts_enabled),
    detailsSubmitted: Boolean(row?.details_submitted),
    requirementsDue: row?.requirements_due ?? [],
  };
}

export type OnboardingResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Start or resume Stripe Express onboarding.
 *
 * The account id is recorded BEFORE the seller is redirected. A seller who
 * abandons onboarding halfway otherwise leaves an orphaned Stripe account behind
 * and gets issued a brand new one on their next attempt — so they accumulate
 * accounts, and none of them is the one the platform is watching.
 *
 * Nothing here writes `payouts_enabled`. That arrives from `account.updated`,
 * because whether a seller can be paid is Stripe's finding and not something
 * this process is entitled to assert on their behalf.
 */
export async function startPayoutOnboarding(returnPath = "/settings/payouts"): Promise<OnboardingResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const base = resolveCanonicalSiteOrigin();
  const safePath = sanitizeRelativeReturnPath(returnPath, "/settings/payouts");

  const { data } = await supabase.rpc("my_payout_account");
  const existing = (data as { stripe_account_id: string }[] | null)?.[0];

  let accountId = existing?.stripe_account_id;
  if (!accountId) {
    const created = await createConnectAccount(user.id, user.email ?? undefined);
    if (!created.ok) return { ok: false, error: created.reason };
    accountId = created.data.id;

    // Recorded through the service-role webhook path is not available here, so
    // the account id is written by the definer with the enabled flags left
    // false — the truthful state until Stripe says otherwise.
    const { error } = await supabase.rpc("record_new_payout_account", {
      account_id: accountId,
    });
    if (error) return { ok: false, error: "could_not_record_account" };
  }

  const link = await createAccountLink(
    accountId,
    `${base}${safePath}?refresh=1`,
    `${base}${safePath}`,
  );
  if (!link.ok) return { ok: false, error: link.reason };

  revalidatePath(safePath);
  return { ok: true, url: link.data.url };
}

export type DashboardLinkResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Generates a one-time Stripe Express Dashboard login link for sellers who have
 * an active connected account, allowing them to view bank transfers and payouts.
 */
export async function openPayoutDashboard(): Promise<DashboardLinkResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const { data } = await supabase.rpc("my_payout_account");
  const accountId = (data as { stripe_account_id: string }[] | null)?.[0]?.stripe_account_id;
  if (!accountId) return { ok: false, error: "no_account" };

  const link = await createLoginLink(accountId);
  if (!link.ok) return { ok: false, error: link.reason };
  return { ok: true, url: link.data.url };
}

export type PaymentStart =
  | { ok: true; clientSecret: string; amountCents: number }
  | { ok: false; error: string };

/**
 * Start a payment on an order.
 *
 * Every number here comes from the database. `order_payment_amount` decides what
 * this payment is for and refuses if there is nothing left to pay; the client
 * says only WHICH payment it is making. A checkout that computed its own total
 * could be told to charge $1 for a $2,000 animal, and record_order_payment would
 * book that underpayment as a perfectly valid capture.
 *
 * The order's own guards still apply first — payments_enabled, the seller's
 * payout account, buyer verification — because create_order enforced them and
 * this cannot be reached without an order.
 */
export async function startOrderPayment(
  orderId: string,
  kind: "deposit" | "balance" | "full",
): Promise<PaymentStart> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();

  // Refuses for a non-buyer, a closed order, or a fully paid one.
  const { data: amount, error: amountError } = await supabase.rpc("order_payment_amount", {
    target_order: orderId,
    payment_kind: kind,
  });
  if (amountError) return { ok: false, error: amountError.message };
  const amountCents = Number(amount);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return { ok: false, error: "nothing_left_to_pay" };
  }

  const { data: currencyRow } = await supabase
    .from("orders")
    .select("currency")
    .eq("id", orderId)
    .maybeSingle();
  const currency = (currencyRow as { currency: string } | null)?.currency ?? "usd";

  const { data: sellerAccount } = await supabase.rpc("order_seller_stripe_account", {
    target_order: orderId,
  });

  const intent = await createPaymentIntent({
    amountCents,
    currency,
    orderId,
    paymentKind: kind,
    sellerStripeAccountId: (sellerAccount as string | null) ?? null,
  });
  if (!intent.ok) return { ok: false, error: intent.reason };

  // Deliberately NOT recorded here. The order moves to funds_held only when
  // STRIPE says the money was captured, through the webhook — a client that
  // could book its own payment is the hole the whole state machine exists to
  // close.
  return { ok: true, clientSecret: intent.data.client_secret, amountCents };
}

export type CheckoutStartResult =
  | { ok: true; checkoutUrl: string; sessionId: string; amountCents: number }
  | { ok: false; error: string };

/**
 * Start a Stripe Hosted Checkout Session for an order deposit, balance, or full
 * Held Payment. All totals and seller Connect eligibility come from Postgres.
 */
export async function startOrderCheckoutSession(
  orderId: string,
  kind: "deposit" | "balance" | "full",
): Promise<CheckoutStartResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const base = resolveCanonicalSiteOrigin();

  const { data: amount, error: amountError } = await supabase.rpc("order_payment_amount", {
    target_order: orderId,
    payment_kind: kind,
  });
  if (amountError) return { ok: false, error: amountError.message };

  const amountCents = Number(amount);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return { ok: false, error: "nothing_left_to_pay" };
  }

  const [{ data: orderRow }, { data: sellerAccount }] = await Promise.all([
    supabase
      .from("orders")
      .select("title_snapshot,currency,fulfilment,delivery_address")
      .eq("id", orderId)
      .maybeSingle(),
    supabase.rpc("order_seller_stripe_account", {
      target_order: orderId,
    }),
  ]);

  const orderMeta = orderRow as {
    title_snapshot: string | null;
    currency: string | null;
    fulfilment: string | null;
    delivery_address: string | null;
  } | null;
  const currency = orderMeta?.currency ?? "usd";
  const productName = orderMeta?.title_snapshot ?? "Scrlpets Held-Payment Order";
  const productDescription =
    kind === "deposit"
      ? "Stage 1 Held Deposit (Buyer Protection)"
      : kind === "balance"
        ? "Stage 2 Remaining Balance (Buyer Protection)"
        : "Held Payment (Buyer Protection)";

  const session = await createCheckoutSession({
    mode: "payment",
    amountCents,
    currency,
    productName,
    productDescription,
    successUrl: `${base}/orders/${orderId}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${base}/orders/${orderId}?payment=cancelled`,
    transferGroup: orderId,
    onBehalfOfAccountId: (sellerAccount as string | null) ?? null,
    customerEmail: user.email ?? null,
    clientReferenceId: orderId,
    automaticTax: process.env.STRIPE_TAX_ENABLED === "true",
    collectShippingAddress:
      orderMeta?.fulfilment === "shipped" && !orderMeta?.delivery_address,
    idempotencyKey: `ord-chk-${orderId}-${kind}-${amountCents}`,
    metadata: {
      order_id: orderId,
      payment_kind: kind,
      buyer_id: user.id,
    },
  });
  if (!session.ok) return { ok: false, error: session.reason };

  return {
    ok: true,
    checkoutUrl: session.data.url,
    sessionId: session.data.id,
    amountCents,
  };
}
