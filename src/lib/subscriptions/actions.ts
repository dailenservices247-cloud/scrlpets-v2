"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { createCheckoutSession, isStripeConfigured } from "@/lib/payments/stripe";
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
    .select("key,name,monthly_price_cents,description,enabled")
    .eq("key", tierKey)
    .maybeSingle();

  if (tierError || !tierRow) return { ok: false, error: "unknown_tier" };
  const tier = tierRow as {
    key: string;
    name: string;
    monthly_price_cents: number;
    description: string | null;
    enabled: boolean;
  };
  if (!tier.enabled) return { ok: false, error: "tier_not_available" };
  if (!Number.isFinite(tier.monthly_price_cents) || tier.monthly_price_cents <= 0) {
    return { ok: false, error: "free_tier_no_checkout" };
  }

  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const session = await createCheckoutSession({
    mode: "subscription",
    amountCents: tier.monthly_price_cents,
    currency: "usd",
    recurringInterval: "month",
    productName: `Scrlpets ${tier.name}`,
    productDescription: tier.description ?? undefined,
    successUrl: `${base}/settings/subscription?upgraded=1`,
    cancelUrl: `${base}/settings/subscription?cancelled=1`,
    customerEmail: user.email ?? null,
    clientReferenceId: user.id,
    metadata: {
      profile_id: user.id,
      tier_key: tier.key,
    },
  });

  if (!session.ok) return { ok: false, error: session.reason };
  return { ok: true, checkoutUrl: session.data.url, sessionId: session.data.id };
}
