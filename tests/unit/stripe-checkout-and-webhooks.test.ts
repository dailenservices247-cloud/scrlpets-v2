import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckoutSession } from "@/lib/payments/stripe";

const SECRET = "whsec_wave2_test_secret";

function signedEvent(body: unknown) {
  const payload = JSON.stringify(body);
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", SECRET).update(`${t}.${payload}`).digest("hex");
  return new Request("https://example.com/api/webhooks/stripe", {
    method: "POST",
    body: payload,
    headers: { "stripe-signature": `t=${t},v1=${v1}` },
  });
}

const rpcMock = vi.fn().mockResolvedValue({ error: null });
const fromChainMock = vi.fn();
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: rpcMock,
    from: fromChainMock,
  }),
}));

describe("Wave 2 Stripe Checkout & Webhooks", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    rpcMock.mockClear();
    fromChainMock.mockClear();
    process.env = {
      ...originalEnv,
      STRIPE_SECRET_KEY: "sk_test_fake_123",
      STRIPE_WEBHOOK_SECRET: SECRET,
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      VERCEL_ENV: "preview",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("encodes one-time Hosted Checkout sessions and mirrors metadata onto payment_intent_data", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "cs_test_1", url: "https://checkout.stripe.com/pay/cs_test_1" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await createCheckoutSession({
      mode: "payment",
      amountCents: 25000,
      currency: "usd",
      productName: "Guardian Stage 1 Deposit",
      successUrl: "https://scrlpets.com/orders/123?payment=success",
      cancelUrl: "https://scrlpets.com/orders/123?payment=cancelled",
      transferGroup: "ord-123",
      onBehalfOfAccountId: "acct_seller_1",
      metadata: { order_id: "ord-123", payment_kind: "deposit" },
    });

    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    const encoded = (init.body as URLSearchParams).toString();
    expect(encoded).toContain("mode=payment");
    expect(encoded).toContain("payment_intent_data%5Btransfer_group%5D=ord-123");
    expect(encoded).toContain("payment_intent_data%5Bon_behalf_of%5D=acct_seller_1");
    expect(encoded).toContain("payment_intent_data%5Bmetadata%5D%5Border_id%5D=ord-123");
  });

  it("activates paid promo campaign on payment_intent.succeeded with promo_id", async () => {
    const { POST } = await import("@/app/api/webhooks/stripe/route");
    const res = await POST(
      signedEvent({
        type: "payment_intent.succeeded",
        livemode: false,
        data: {
          object: {
            id: "pi_promo_1",
            amount_received: 2500,
            metadata: { promo_id: "promo-uuid-1" },
          },
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("activate_paid_promo_campaign", {
      target_promo: "promo-uuid-1",
      payment_intent_id: "pi_promo_1",
      paid_cents: 2500,
    });
  });

  it("records creator tip payment and executes Connect transfer when payout account is enabled", async () => {
    const updateEq = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn(() => ({ eq: updateEq }));

    fromChainMock.mockImplementation((table: string) => {
      if (table === "creator_tips") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "tip-uuid-1",
                  recipient_id: "creator-1",
                  creator_net_cents: 950,
                  currency: "usd",
                  status: "succeeded",
                  stripe_transfer_id: null,
                },
              }),
            }),
          }),
          update: updateMock,
        };
      }
      if (table === "seller_payout_accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { stripe_account_id: "acct_creator_1", payouts_enabled: true },
              }),
            }),
          }),
        };
      }
      return {};
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "tr_tip_1", amount: 950, destination: "acct_creator_1" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { POST } = await import("@/app/api/webhooks/stripe/route");
    const res = await POST(
      signedEvent({
        type: "payment_intent.succeeded",
        livemode: false,
        data: {
          object: {
            id: "pi_tip_1",
            amount_received: 1000,
            metadata: { tip_id: "tip-uuid-1" },
          },
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("record_creator_tip_payment", {
      target_tip: "tip-uuid-1",
      payment_intent_id: "pi_tip_1",
      paid_cents: 1000,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.stripe.com/v1/transfers",
      expect.objectContaining({ method: "POST" }),
    );
    expect(updateMock).toHaveBeenCalledWith({
      status: "transferred",
      stripe_transfer_id: "tr_tip_1",
    });
  });

  it("activates and cancels paid Pro subscriptions via checkout.session.completed and subscription.deleted", async () => {
    const { POST } = await import("@/app/api/webhooks/stripe/route");

    const activateRes = await POST(
      signedEvent({
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_sub_1",
            mode: "subscription",
            subscription: "sub_live_999",
            client_reference_id: "prof-1",
            metadata: { profile_id: "prof-1", tier_key: "pro" },
          },
        },
      }),
    );
    expect(activateRes.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("activate_paid_subscription", {
      target_profile: "prof-1",
      target_tier: "pro",
      stripe_sub_id: "sub_live_999",
      period_end: null,
    });

    const cancelRes = await POST(
      signedEvent({
        type: "customer.subscription.deleted",
        livemode: false,
        data: {
          object: {
            id: "sub_live_999",
          },
        },
      }),
    );
    expect(cancelRes.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("cancel_stripe_subscription", {
      stripe_sub_id: "sub_live_999",
    });
  });
});
