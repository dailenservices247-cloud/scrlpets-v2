import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { availableActions } from "@/lib/orders/available-actions";

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: rpcMock }),
}));

describe("Batch R2 & Security Gate 2 — RED -> GREEN verification", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    rpcMock.mockClear();
    rpcMock.mockResolvedValue({ data: null, error: null });
  });

  it("computes ruled 3% buyer protection fee capped at $150 and all-in buyer total", async () => {
    const mod = await import("@/lib/payments/fee-preview");
    expect(mod.computeBuyerProtectionPreview(200_000)).toEqual({
      baseCents: 200_000,
      feeCents: 6_000,
      allInCents: 206_000,
      capped: false,
    });
    expect(mod.computeBuyerProtectionPreview(600_000)).toEqual({
      baseCents: 600_000,
      feeCents: 15_000,
      allInCents: 615_000,
      capped: true,
    });
    expect(mod.computeBuyerProtectionPreview(0)).toEqual({
      baseCents: 0,
      feeCents: 0,
      allInCents: 0,
      capped: false,
    });
  });

  it("encrypts and decrypts OAuth tokens using AES-256-GCM and rejects tampering", async () => {
    vi.stubEnv("OAUTH_TOKEN_ENCRYPTION_KEY", "test_master_secret_for_oauth_token_encryption_32b");
    const mod = await import("@/lib/security/oauth-token-crypto");

    const ct1 = mod.encryptOAuthToken("ya29.secret_access_token_123");
    const ct2 = mod.encryptOAuthToken("ya29.secret_access_token_123");
    expect(ct1).toMatch(/^enc:v1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(ct1).not.toBe(ct2);
    expect(mod.decryptOAuthToken(ct1)).toBe("ya29.secret_access_token_123");
    expect(mod.decryptOAuthToken(null)).toBeNull();

    const parts = ct1!.split(":");
    const corrupted = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:tamperedPayload`;
    expect(() => mod.decryptOAuthToken(corrupted)).toThrow();
  });

  it("neutralizes CSV formula injection payloads cleanly", async () => {
    const mod = await import("@/lib/security/csv-safe");
    expect(mod.sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(mod.sanitizeCsvCell("+SUM(A1:A2)")).toBe(`"'+SUM(A1:A2)"`);
    expect(mod.sanitizeCsvCell("-100+200")).toBe(`"'-100+200"`);
    expect(mod.sanitizeCsvCell("@IMPORTXML()")).toBe(`"'@IMPORTXML()"`);
    expect(mod.sanitizeCsvCell('Puppy "Rex", OH')).toBe(`"Puppy ""Rex"", OH"`);
  });

  it("pins canonical site origin and sanitizes Connect / Identity redirect return paths", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://scrlpets.com");
    const mod = await import("@/lib/security/site-origin");

    expect(
      mod.resolveCanonicalSiteOrigin({
        forwardedHost: "evil.attacker.example",
        host: "evil.attacker.example",
        forwardedProto: "https",
        isProduction: true,
      }),
    ).toBe("https://scrlpets.com");

    expect(mod.sanitizeRelativeReturnPath("@evil.com", "/settings/payouts")).toBe(
      "/settings/payouts",
    );
    expect(mod.sanitizeRelativeReturnPath("//evil.com/phish", "/settings/payouts")).toBe(
      "/settings/payouts",
    );
    expect(mod.sanitizeRelativeReturnPath("/settings/payouts?step=1", "/settings/payouts")).toBe(
      "/settings/payouts?step=1",
    );

    expect(
      mod.sanitizeSameOriginReturnUrl("https://evil.example/steal", "/settings/verification"),
    ).toBe("https://scrlpets.com/settings/verification");
    expect(
      mod.sanitizeSameOriginReturnUrl("https://scrlpets.com/settings/verification", "/"),
    ).toBe("https://scrlpets.com/settings/verification");
  });

  it("derives dynamic 24h-canonical inspection headings without hardcoded 72h drift", async () => {
    const mod = await import("@/lib/orders/inspection");
    expect(mod.DEFAULT_INSPECTION_HOURS).toBe(24);
    expect(mod.formatInspectionWindowHeading(24, "buyer")).toContain("24-Hour");
    expect(mod.formatInspectionWindowHeading(24, "buyer")).not.toContain("72-Hour");
    expect(mod.formatInspectionWindowHeading(48, "seller")).toContain("48-Hour");
    expect(mod.requiresAnimalHandoverVerification({ fulfilment: "service", hasAnimal: false })).toBe(
      false,
    );
    expect(requiresAnimalCheck(mod, "in_person", true)).toBe(true);
  });

  it("exposes service & supply order actions cleanly without live-animal handover traps", () => {
    const serviceActions = availableActions(
      {
        status: "inspection",
        fulfilment: "service",
        buyerId: "buyer-1",
        sellerId: "seller-1",
        transporterId: null,
        pickedUpAt: null,
        animalReturnedAt: null,
        hasAnimal: false,
      },
      "buyer-1",
    );
    expect(serviceActions).toContain("accept_delivery");
    expect(serviceActions).not.toContain("show_handover_code");

    const supplyDispatched = availableActions(
      {
        status: "dispatched",
        fulfilment: "shipped",
        buyerId: "buyer-1",
        sellerId: "seller-1",
        transporterId: null,
        pickedUpAt: null,
        animalReturnedAt: null,
        hasAnimal: false,
      },
      "buyer-1",
    );
    expect(supplyDispatched).toContain("confirm_supply_delivery");

    const supplyInspection = availableActions(
      {
        status: "inspection",
        fulfilment: "shipped",
        buyerId: "buyer-1",
        sellerId: "seller-1",
        transporterId: null,
        pickedUpAt: null,
        animalReturnedAt: null,
        hasAnimal: false,
      },
      "buyer-1",
    );
    expect(supplyInspection).toContain("request_supply_return");
  });

  it("fails closed on /api/webhooks/carrier and verifies HMAC signatures on delivery", async () => {
    vi.stubEnv("CARRIER_WEBHOOK_SECRET", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv_test_key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    const { POST } = await import("@/app/api/webhooks/carrier/route");

    const unconfigured = await POST(
      new Request("https://scrlpets.com/api/webhooks/carrier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: "00000000-0000-4000-8000-000000000001",
          status: "delivered",
        }),
      }),
    );
    expect(unconfigured.status).toBe(503);

    const secret = "carrier_hmac_secret";
    vi.stubEnv("CARRIER_WEBHOOK_SECRET", secret);
    const body = JSON.stringify({
      orderId: "00000000-0000-4000-8000-000000000001",
      status: "delivered",
      carrier: "UPS",
    });

    const badSig = await POST(
      new Request("https://scrlpets.com/api/webhooks/carrier", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scrlpets-Carrier-Signature": "t=123,v1=deadbeef",
        },
        body,
      }),
    );
    expect(badSig.status).toBe(401);

    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    const validRes = await POST(
      new Request("https://scrlpets.com/api/webhooks/carrier", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scrlpets-Carrier-Signature": `t=${ts},v1=${sig}`,
        },
        body,
      }),
    );
    expect(validRes.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith(
      "confirm_shipment_delivered",
      expect.objectContaining({
        target_order: "00000000-0000-4000-8000-000000000001",
      }),
    );
  });

  it("handles charge.dispute.closed and charge.refunded in Stripe webhook handler", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_batch_r2");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "srv_test_key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VERCEL_ENV", "preview");

    const { POST } = await import("@/app/api/webhooks/stripe/route");

    const disputeClosedPayload = JSON.stringify({
      type: "charge.dispute.closed",
      livemode: false,
      data: {
        object: {
          id: "dp_1",
          status: "won",
          payment_intent: "pi_1",
          metadata: { order_id: "00000000-0000-4000-8000-000000000009" },
        },
      },
    });
    const t1 = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", "whsec_batch_r2")
      .update(`${t1}.${disputeClosedPayload}`)
      .digest("hex");

    const res1 = await POST(
      new Request("https://scrlpets.com/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": `t=${t1},v1=${v1}` },
        body: disputeClosedPayload,
      }),
    );
    expect(res1.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("resolve_order_dispute_webhook", {
      target_order: "00000000-0000-4000-8000-000000000009",
      payment_intent_id: "pi_1",
      dispute_id: "dp_1",
      outcome: "won",
    });

    rpcMock.mockClear();
    const refundedPayload = JSON.stringify({
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_1",
          payment_intent: "pi_refund_1",
          amount_refunded: 5000,
          metadata: { order_id: "00000000-0000-4000-8000-000000000010" },
        },
      },
    });
    const t2 = Math.floor(Date.now() / 1000);
    const v2 = createHmac("sha256", "whsec_batch_r2")
      .update(`${t2}.${refundedPayload}`)
      .digest("hex");

    const res2 = await POST(
      new Request("https://scrlpets.com/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": `t=${t2},v1=${v2}` },
        body: refundedPayload,
      }),
    );
    expect(res2.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("record_external_stripe_refund", {
      target_order: "00000000-0000-4000-8000-000000000010",
      payment_intent_id: "pi_refund_1",
      refunded_cents: 5000,
    });
  });
});

function requiresAnimalCheck(
  mod: { requiresAnimalHandoverVerification: (o: { fulfilment: string; hasAnimal: boolean }) => boolean },
  fulfilment: string,
  hasAnimal: boolean,
) {
  return mod.requiresAnimalHandoverVerification({ fulfilment, hasAnimal });
}
