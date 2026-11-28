"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import {
  createBillingPortalSession,
  createCheckoutSession,
  fetchStripeSubscription,
  isStripeConfigured,
} from "@/lib/payments/stripe";
import { isSubscriptionsEnabled } from "./queries";

export type SubscriptionResult =
  | { ok: true; subscriptionId?: string }
  | { ok: false; error: string };

export type SubscriptionCheckoutResult =
  | { ok: true; checkoutUrl: string; sessionId: string }
  | { ok: false; error: string };

/**
 * Calls a definer that raises `subscriptions_disabled` while the DB flag is
 * off, so this file is complete but inert until A3 clears. Do not add a
 * client-side flag check as the gate — the DB is the gate; the check in the UI
 * exists only to avoid showing a button that cannot work.
 */
export async function subscribeToTier(tierKey: string): Promise<SubscriptionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("subscribe_to_tier", { tier: tierKey });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/subscription");
  return { ok: true, subscriptionId: data as string };
}

/**
 * Pause a plan without losing it.
 *
 * The definer refuses SEVEN different ways and each means something different
 * to someone paying — `plan_does_not_allow_pausing` and `order_in_flight` lead
 * to opposite next actions. The raw reason is returned rather than flattened,
 * and the panel maps it to a sentence.
 *
 * The month check is duplicated here only so the answer arrives without a round
 * trip. The database check is the one that counts.
 */
export async function pauseSubscription(months: number): Promise<SubscriptionResult> {
  if (!Number.isInteger(months) || months < 1) {
    return { ok: false, error: "months_must_be_positive" };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("pause_subscription", { months });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/subscription");
  return { ok: true };
}

/** Resume a paused plan. Refuses `not_paused`, which the panel says plainly. */
export async function resumeSubscription(): Promise<SubscriptionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("resume_subscription");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/subscription");
  return { ok: true };
}

/**
 * Start a Stripe Checkout Session for a paid subscription tier.
 * Webhook `checkout.session.completed` calls `activate_paid_subscription`.
 */
export async function startSubscriptionCheckout(
  tierKey: string,
): Promise<SubscriptionCheckoutResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!(await isSubscriptionsEnabled())) return { ok: false, error: "subscriptions_disabled" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const { data: tierRow, error: tierError } = await supabase
    .from("subscription_tiers")
    .select("key,name,monthly_price_cents,description,enabled,term_months")
    .eq("key", tierKey)
    .maybeSingle();

  if (tierError || !tierRow) return { ok: false, error: "unknown_tier" };
  const tier = tierRow as {
    key: string;
    name: string;
    monthly_price_cents: number;
    description: string | null;
    enabled: boolean;
    term_months: number | null;
  };
  if (!tier.enabled) return { ok: false, error: "tier_not_available" };
  if (!Number.isFinite(tier.monthly_price_cents) || tier.monthly_price_cents <= 0) {
    return { ok: false, error: "free_tier_no_checkout" };
  }

  const termMonths = tier.term_months && tier.term_months > 0 ? tier.term_months : 1;
  const recurringInterval: "month" | "year" = termMonths === 12 ? "year" : "month";
  const recurringIntervalCount = termMonths === 6 ? 6 : 1;

  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const session = await createCheckoutSession({
    mode: "subscription",
    amountCents: tier.monthly_price_cents,
    currency: "usd",
    recurringInterval,
    recurringIntervalCount,
    productName: `Scrlpets ${tier.name}`,
    productDescription: tier.description ?? undefined,
    successUrl: `${base}/settings/subscription?upgraded=1`,
    cancelUrl: `${base}/settings/subscription?cancelled=1`,
    customerEmail: user.email ?? null,
    clientReferenceId: user.id,
    metadata: {
      profile_id: user.id,
      tier_key: tier.key,
      term_months: String(termMonths),
    },
  });

  if (!session.ok) return { ok: false, error: session.reason };
  return { ok: true, checkoutUrl: session.data.url, sessionId: session.data.id };
}

/**
 * Creates a self-serve Stripe Billing Portal session for an active Stripe subscriber
 * so they can update cards, inspect invoices, or cancel directly.
 */
export async function openSubscriptionBillingPortal(): Promise<
  { ok: true; portalUrl: string } | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!(await isSubscriptionsEnabled())) return { ok: false, error: "subscriptions_disabled" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("subscriptions")
    .select("stripe_subscription_id")
    .eq("profile_id", user.id)
    .not("stripe_subscription_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const stripeSubId = (row as { stripe_subscription_id?: string | null } | null)
    ?.stripe_subscription_id;
  if (!stripeSubId) return { ok: false, error: "no_stripe_subscription" };

  const sub = await fetchStripeSubscription(stripeSubId);
  if (!sub.ok) return { ok: false, error: sub.reason };

  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const portal = await createBillingPortalSession(
    sub.data.customer,
    `${base}/settings/subscription`,
  );
  if (!portal.ok) return { ok: false, error: portal.reason };

  return { ok: true, portalUrl: portal.data.url };
}
