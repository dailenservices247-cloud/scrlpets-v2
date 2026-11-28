import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeExternalUrl,
  isBlockedIpAddress,
  safeExternalFetch,
} from "@/lib/security/safe-external-fetch";
import { parseSponsoredContent } from "@/lib/promotions/types";
import { dispatchSyndication } from "@/lib/syndication/dispatcher";
import * as capacitorBridge from "@/lib/mobile/capacitor-bridge";

describe("Option A — Security Gate 0/1 & Batch R1 seams", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("blocks hex-normalized IPv4-mapped IPv6, NAT64, and 6to4 SSRF addresses", () => {
    expect(isBlockedIpAddress("::ffff:7f00:1")).toBe(true);
    expect(isBlockedIpAddress("::ffff:a9fe:a9fe")).toBe(true);
    expect(isBlockedIpAddress("0:0:0:0:0:ffff:7f00:1")).toBe(true);
    expect(isBlockedIpAddress("64:ff9b::7f00:1")).toBe(true);
    expect(isBlockedIpAddress("2002:7f00:1::1")).toBe(true);
    expect(isBlockedIpAddress("2606:4700:4700::1111")).toBe(false);

    expect(() => assertSafeExternalUrl("https://[::ffff:127.0.0.1]/admin")).toThrow();
    expect(() =>
      assertSafeExternalUrl("https://[::ffff:169.254.169.254]/latest/meta-data"),
    ).toThrow();
  });

  it("strips sensitive headers across cross-origin 3xx redirects while preserving same-origin", async () => {
    const seenHeaders: Array<{ url: string; headers: Record<string, string> }> = [];
    const resolver = vi.fn().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      seenHeaders.push({ url, headers: { ...hdrs } });
      if (url === "https://origin-a.example/start") {
        return new Response("", {
          status: 302,
          headers: { location: "https://origin-a.example/same-hop" },
        });
      }
      if (url === "https://origin-a.example/same-hop") {
        return new Response("", {
          status: 302,
          headers: { location: "https://origin-b.example/final" },
        });
      }
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const res = await safeExternalFetch("https://origin-a.example/start", {
      headers: {
        Authorization: "Bearer secret",
        Cookie: "sid=123",
        "X-Scrlpets-Signature": "t=1,v1=abc",
        "X-Custom-Header": "keep-me",
      },
      resolver,
      fetchImpl,
    });

    expect(res.ok).toBe(true);
    expect(seenHeaders).toHaveLength(3);
    expect(seenHeaders[1].headers.Authorization).toBe("Bearer secret");
    expect(seenHeaders[2].headers.Authorization).toBeUndefined();
    expect(seenHeaders[2].headers.Cookie).toBeUndefined();
    expect(seenHeaders[2].headers["X-Scrlpets-Signature"]).toBeUndefined();
    expect(seenHeaders[2].headers["X-Custom-Header"]).toBe("keep-me");
  });

  it("sanitizes promo destination URLs against javascript:, data:, and // open redirects", async () => {
    const mod = await import("@/lib/security/safe-destination-url");
    expect(mod.isSafeDestinationUrl("javascript:alert(1)")).toBe(false);
    expect(mod.isSafeDestinationUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(mod.isSafeDestinationUrl("//evil.com/phish")).toBe(false);
    expect(mod.isSafeDestinationUrl("/\\evil.com")).toBe(false);
    expect(mod.isSafeDestinationUrl("https://scrlpets.com/market")).toBe(true);
    expect(mod.isSafeDestinationUrl("/market?tab=supplies")).toBe(true);

    expect(mod.sanitizeDestinationUrl("javascript:alert(1)")).toBe("/market");
    expect(mod.sanitizeDestinationUrl("//evil.com")).toBe("/market");

    const xssPromo = parseSponsoredContent(
      JSON.stringify({ headline: "Bad Ad", destinationUrl: "javascript:alert(1)" }),
      "promo-1",
    );
    expect(xssPromo.destinationUrl).toBe("/market");

    const openRedirectPromo = parseSponsoredContent(
      JSON.stringify({ headline: "Redirect Ad", destinationUrl: "//evil.com" }),
      "promo-2",
    );
    expect(openRedirectPromo.destinationUrl).toBe("/market");
  });

  it("signs syndication webhooks with HMAC-SHA256 instead of leaking SYNDICATION_SECRET", async () => {
    vi.stubEnv("SYNDICATION_SECRET", "top_secret_signing_key");
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", mockFetch);

    const res = await dispatchSyndication({
      postId: "11111111-1111-4111-8111-111111111111",
      authorId: "22222222-2222-4222-8222-222222222222",
      body: "Healthy litter checkup",
      mediaUrl: null,
      contentType: "post",
      webhookUrl: "https://api.zapier.com/hooks/catch/999/test",
    });

    expect(res.dispatched).toBe(true);
    expect(res.webhookSuccess).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const [, reqInit] = mockFetch.mock.calls[0] as [string, RequestInit];
    const hdrs = reqInit.headers as Record<string, string>;
    const sigHeader = hdrs["X-Scrlpets-Signature"];
    expect(sigHeader).toBeDefined();
    expect(sigHeader).not.toBe("top_secret_signing_key");

    const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sigHeader);
    expect(match).not.toBeNull();
    const [, ts, digest] = match!;
    const expected = createHmac("sha256", "top_secret_signing_key")
      .update(`${ts}.${String(reqInit.body)}`)
      .digest("hex");
    expect(digest).toBe(expected);
  });

  it("fails closed with 503 not_configured on /api/webhooks/transport when TRANSPORT_WEBHOOK_SECRET is unset", async () => {
    vi.stubEnv("TRANSPORT_WEBHOOK_SECRET", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "dummy_service_key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    const { POST } = await import("@/app/api/webhooks/transport/route");

    const unconfiguredRes = await POST(
      new Request("http://localhost:3000/api/webhooks/transport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: "00000000-0000-4000-8000-000000000001", event: "arrived" }),
      }),
    );
    expect(unconfiguredRes.status).toBe(503);
    expect(await unconfiguredRes.json()).toEqual({ error: "not_configured" });

    vi.stubEnv("TRANSPORT_WEBHOOK_SECRET", "real_transport_secret");
    const unauthorizedRes = await POST(
      new Request("http://localhost:3000/api/webhooks/transport", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong_secret",
        },
        body: JSON.stringify({ orderId: "00000000-0000-4000-8000-000000000001", event: "arrived" }),
      }),
    );
    expect(unauthorizedRes.status).toBe(401);
  });

  it("routes native iOS/Android digital upgrades to external browser per ADR 0005", () => {
    const openFn = vi.fn();
    const assignFn = vi.fn();
    vi.stubGlobal("window", {
      open: openFn,
      location: { assign: assignFn },
    });

    const fn = (
      capacitorBridge as unknown as {
        openDigitalUpgradeCheckout?: (
          url: string,
          category: capacitorBridge.CommerceBillingCategory,
          platform?: capacitorBridge.NativePlatform,
        ) => "external_browser" | "same_tab";
      }
    ).openDigitalUpgradeCheckout;

    expect(typeof fn).toBe("function");
    expect(fn!("https://checkout.stripe.com/c/pay/sub_1", "digital_subscription", "ios")).toBe(
      "external_browser",
    );
    expect(openFn).toHaveBeenCalledWith(
      "https://checkout.stripe.com/c/pay/sub_1",
      "_blank",
      "noopener,noreferrer",
    );
    expect(fn!("https://checkout.stripe.com/c/pay/boost_1", "post_boost", "android")).toBe(
      "external_browser",
    );
    expect(fn!("https://checkout.stripe.com/c/pay/tip_1", "creator_tip", "web")).toBe("same_tab");
    expect(assignFn).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/tip_1");
  });

  it("configures self-scoped Permissions-Policy and Strict-Transport-Security in next.config", async () => {
    const { default: config } = await import("../../next.config");
    const rules = await config.headers!();
    const headers = rules[0]?.headers ?? [];
    const perm = headers.find((h) => h.key === "Permissions-Policy");
    const hsts = headers.find((h) => h.key === "Strict-Transport-Security");

    expect(perm?.value).toBe("camera=(self), microphone=(self), geolocation=(self)");
    expect(hsts?.value).toContain("max-age=63072000");
  });

  it("binds OAuth CSRF state tokens to userId, platform, and optional brandId", async () => {
    const mod = await import("@/lib/syndication/oauth-state");
    const { stateParam, cookieValue } = mod.createSignedOAuthState({
      userId: "user-111",
      platform: "youtube",
      brandId: "33333333-3333-4333-8333-333333333333",
    });

    const ok = mod.verifySignedOAuthState({
      cookieValue,
      stateParam,
      userId: "user-111",
      platform: "youtube",
    });
    expect(ok).toEqual({
      brandId: "33333333-3333-4333-8333-333333333333",
    });

    const wrongUser = mod.verifySignedOAuthState({
      cookieValue,
      stateParam,
      userId: "user-999",
      platform: "youtube",
    });
    expect(wrongUser).toBeNull();
  });
});
