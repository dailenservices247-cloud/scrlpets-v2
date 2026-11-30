/**
 * Stripe Connect, in the same shape as `verification/stripe-identity.ts`: plain
 * fetch against the REST API, form-encoded. No SDK — the identity integration
 * established that pattern, one dependency is one more thing to keep current,
 * and these are four endpoints.
 *
 * Nothing here decides anything. Account state is written by the webhook through
 * `upsert_payout_account`, because payout eligibility is Stripe's assertion and
 * not a claim this process is entitled to make.
 */

import { isStripeKeyUsable, stripeKey } from "@/lib/stripe-key";

const API = "https://api.stripe.com/v1";

export type ConnectResult<T> = { ok: true; data: T } | { ok: false; reason: string };

export function isStripeConfigured(): boolean {
  return isStripeKeyUsable();
}

async function post<T>(
  path: string,
  body: URLSearchParams,
  /**
   * Stripe replays the ORIGINAL response for a repeated key instead of acting
   * twice. For anything that moves money this is not optional: a runner that
   * crashes after Stripe succeeded but before the result was written will retry,
   * and without a key that retry is a second real transfer that cannot be
   * un-sent.
   */
  idempotencyKey?: string,
): Promise<ConnectResult<T>> {
  const k = stripeKey();
  if (!k.ok) return k;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${k.key}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers,
    body,
  });
  const json = (await response.json()) as T & { error?: { code?: string; message?: string } };
  if (!response.ok) return { ok: false, reason: json.error?.code ?? json.error?.message ?? "provider_error" };
  return { ok: true, data: json };
}

export type StripeAccount = {
  id: string;
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
  requirements?: { currently_due?: string[] };
};

/**
 * An Express account: Stripe hosts the onboarding, holds the bank details and
 * owns the identity/KYC obligation. That is the point — Scrlpets should never
 * see a seller's bank account, and Express means it cannot.
 */
export async function createConnectAccount(profileId: string, email?: string) {
  const body = new URLSearchParams({
    type: "express",
    "capabilities[transfers][requested]": "true",
    "metadata[profile_id]": profileId,
    business_type: "individual",
  });
  if (email) body.set("email", email);
  return post<StripeAccount>("/accounts", body);
}

/**
 * A single-use onboarding link. Deliberately short-lived by Stripe's design, so
 * it is generated on demand rather than stored — a persisted link is a link that
 * has expired by the time somebody clicks it.
 */
export async function createAccountLink(accountId: string, refreshUrl: string, returnUrl: string) {
  return post<{ url: string }>(
    "/account_links",
    new URLSearchParams({
      account: accountId,
      type: "account_onboarding",
      refresh_url: refreshUrl,
      return_url: returnUrl,
    }),
  );
}

export async function createLoginLink(accountId: string): Promise<ConnectResult<{ url: string }>> {
  const body = new URLSearchParams();
  return post<{ url: string }>(`/accounts/${accountId}/login_links`, body);
}

export async function fetchAccount(accountId: string): Promise<ConnectResult<StripeAccount>> {
  const k = stripeKey();
  if (!k.ok) return k;
  const response = await fetch(`${API}/accounts/${accountId}`, {
    headers: { Authorization: `Bearer ${k.key}` },
  });
  const json = (await response.json()) as StripeAccount & { error?: { code?: string } };
  if (!response.ok) return { ok: false, reason: json.error?.code ?? "provider_error" };
  return { ok: true, data: json };
}

export type StripePaymentIntent = { id: string; client_secret: string; status: string };

/**
 * Charge the buyer into the PLATFORM account, not the seller's.
 *
 * This is the "separate charges and transfers" half of the architecture, and the
 * absence of `transfer_data` is the whole point: a destination charge would pay
 * the seller the moment the buyer's card cleared, which is precisely the buyer
 * protection this platform sells. The money sits until code + anchor prove the
 * right animal reached the right person, and only then is it transferred.
 *
 * `transfer_group` is the order id, so every later transfer — seller,
 * transporter, reversal — is linked to the charge it came from. Without it the
 * Stripe balance is a pile of unattributable money at reconciliation time.
 *
 * `on_behalf_of` makes the SELLER the merchant of record for the sale. Legacy
 * used it as a liability shield and the intent is worth keeping; it is omitted
 * rather than faked when the seller has no usable connected account.
 *
 * The amount is passed in from `order_payment_amount()` and is never computed
 * here — a client-side figure is a client-controlled figure.
 */
export async function createPaymentIntent(input: {
  amountCents: number;
  currency: string;
  orderId: string;
  paymentKind: "deposit" | "balance" | "full";
  sellerStripeAccountId?: string | null;
}): Promise<ConnectResult<StripePaymentIntent>> {
  const body = new URLSearchParams({
    amount: String(input.amountCents),
    currency: input.currency,
    "automatic_payment_methods[enabled]": "true",
    transfer_group: input.orderId,
    "metadata[order_id]": input.orderId,
    "metadata[payment_kind]": input.paymentKind,
  });
  if (input.sellerStripeAccountId) body.set("on_behalf_of", input.sellerStripeAccountId);
  return post<StripePaymentIntent>("/payment_intents", body);
}

export type StripeTransfer = { id: string; amount: number; destination: string };

/**
 * Move held money to a connected account.
 *
 * The counterpart to charging into the platform: the buyer paid us, the animal
 * arrived and was verified, and only now does the seller get paid. `transfer_group`
 * ties this back to the charge it came from so the two sides reconcile.
 *
 * The payout row's own id is the idempotency key — stable across retries and
 * unique per obligation, which is exactly the property needed.
 */
export async function createTransfer(input: {
  amountCents: number;
  currency: string;
  destinationAccountId: string;
  orderId: string;
  payoutId: string;
  leg: string;
}): Promise<ConnectResult<StripeTransfer>> {
  const body = new URLSearchParams({
    amount: String(input.amountCents),
    currency: input.currency,
    destination: input.destinationAccountId,
    transfer_group: input.orderId,
    "metadata[order_id]": input.orderId,
    "metadata[payout_id]": input.payoutId,
    "metadata[leg]": input.leg,
  });
  return post<StripeTransfer>("/transfers", body, `payout_${input.payoutId}`);
}

export type StripeCheckoutSession = {
  id: string;
  url: string;
  payment_intent?: string | null;
  subscription?: string | null;
};

/**
 * Create a Stripe Hosted Checkout Session (one-time payment or subscription).
 *
 * Amounts always originate from Postgres (`order_payment_amount`, promo tiers,
 * `creator_tips`, or `subscription_tiers`) — never from client form inputs.
 * Metadata is forwarded onto `payment_intent_data` or `subscription_data` so
 * subsequent Stripe webhook events (`payment_intent.succeeded`,
 * `customer.subscription.deleted`, etc.) carry canonical attribution.
 */
export async function createCheckoutSession(input: {
  mode: "payment" | "subscription";
  amountCents?: number;
  currency?: string;
  productName: string;
  productDescription?: string;
  priceId?: string | null;
  recurringInterval?: "month" | "year";
  recurringIntervalCount?: number;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  transferGroup?: string | null;
  onBehalfOfAccountId?: string | null;
  customerEmail?: string | null;
  clientReferenceId?: string | null;
  automaticTax?: boolean;
  collectShippingAddress?: boolean;
  idempotencyKey?: string;
}): Promise<ConnectResult<StripeCheckoutSession>> {
  const body = new URLSearchParams({
    mode: input.mode,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    "line_items[0][quantity]": "1",
  });

  if (input.priceId) {
    body.set("line_items[0][price]", input.priceId);
  } else {
    body.set("line_items[0][price_data][currency]", (input.currency ?? "usd").toLowerCase());
    body.set("line_items[0][price_data][unit_amount]", String(Math.round(input.amountCents ?? 0)));
    body.set("line_items[0][price_data][product_data][name]", input.productName);
    if (input.productDescription) {
      body.set("line_items[0][price_data][product_data][description]", input.productDescription);
    }
    if (input.mode === "subscription") {
      body.set("line_items[0][price_data][recurring][interval]", input.recurringInterval ?? "month");
      if (input.recurringIntervalCount && input.recurringIntervalCount > 1) {
        body.set(
          "line_items[0][price_data][recurring][interval_count]",
          String(input.recurringIntervalCount),
        );
      }
    }
  }

  for (const [key, value] of Object.entries(input.metadata)) {
    body.set(`metadata[${key}]`, value);
    if (input.mode === "payment") {
      body.set(`payment_intent_data[metadata][${key}]`, value);
    } else {
      body.set(`subscription_data[metadata][${key}]`, value);
    }
  }

  if (input.mode === "payment") {
    if (input.transferGroup) {
      body.set("payment_intent_data[transfer_group]", input.transferGroup);
    }
    if (input.onBehalfOfAccountId) {
      body.set("payment_intent_data[on_behalf_of]", input.onBehalfOfAccountId);
    }
    if (input.automaticTax) {
      body.set("automatic_tax[enabled]", "true");
    }
    if (input.collectShippingAddress) {
      body.set("shipping_address_collection[allowed_countries][0]", "US");
    }
  }

  if (input.customerEmail) body.set("customer_email", input.customerEmail);
  if (input.clientReferenceId) body.set("client_reference_id", input.clientReferenceId);

  return post<StripeCheckoutSession>("/checkout/sessions", body, input.idempotencyKey);
}

export type StripeRefund = { id: string; amount: number; status: string };

/**
 * Send the buyer's money back.
 *
 * Note what Stripe does NOT return: its own processing fee. Every refunded order
 * costs the platform roughly 2.9% + 30c of the original charge regardless of who
 * was at fault. That is a real cost of offering buyer protection, not an
 * accounting error, and no code here can recover it.
 *
 * `reverse_transfer` is deliberately absent. Transfers on this platform happen
 * only at release, and the refund queue refuses to run while any transfer is
 * still unreversed — so a refund never races a payout. Asking Stripe to reverse
 * one here would hide that ordering rather than enforce it.
 */
export async function createRefund(input: {
  paymentIntentId: string;
  amountCents: number;
  refundId: string;
  orderId: string;
  reason?: string;
}): Promise<ConnectResult<StripeRefund>> {
  const body = new URLSearchParams({
    payment_intent: input.paymentIntentId,
    amount: String(input.amountCents),
    "metadata[order_id]": input.orderId,
    "metadata[refund_id]": input.refundId,
  });
  if (input.reason) body.set("metadata[branch]", input.reason);
  // Same reasoning as transfers: a retry after a crash must not refund twice.
  return post<StripeRefund>("/refunds", body, `refund_${input.refundId}`);
}

export async function fetchStripeSubscription(subscriptionId: string): Promise<
  ConnectResult<{ id: string; customer: string; status: string; current_period_end?: number }>
> {
  const k = stripeKey();
  if (!k.ok) return k;
  const response = await fetch(`${API}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    headers: { Authorization: `Bearer ${k.key}` },
  });
  const json = (await response.json()) as {
    id: string;
    customer: string | { id: string };
    status: string;
    current_period_end?: number;
    error?: { code?: string; message?: string };
  };
  if (!response.ok) {
    return { ok: false, reason: json.error?.code ?? json.error?.message ?? "provider_error" };
  }
  const customerId = typeof json.customer === "string" ? json.customer : json.customer?.id;
  if (!customerId) return { ok: false, reason: "missing_customer" };
  return {
    ok: true,
    data: {
      id: json.id,
      customer: customerId,
      status: json.status,
      current_period_end: json.current_period_end,
    },
  };
}

export async function createBillingPortalSession(
  customerId: string,
  returnUrl: string,
): Promise<ConnectResult<{ url: string }>> {
  return post<{ url: string }>(
    "/billing_portal/sessions",
    new URLSearchParams({
      customer: customerId,
      return_url: returnUrl,
    }),
  );
}
