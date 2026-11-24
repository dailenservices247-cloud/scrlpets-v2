import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import capacitorConfig from "../../capacitor.config";
import manifest from "../../src/app/manifest";
import packageJson from "../../package.json";
import {
  isNativePlatform,
  nativePlatformName,
  parseDeepLinkPath,
  pickNativePhoto,
  registerNativePush,
  shareNative,
  shouldRouteDigitalUpgradeToWeb,
  triggerHaptic,
} from "../../src/lib/mobile/capacitor-bridge";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Mobile Shell Capacitor Readiness", () => {
  it("has valid Capacitor application and production host configuration", () => {
    expect(capacitorConfig.appId).toBe("com.scrlpets.app");
    expect(capacitorConfig.appName).toBe("Scrlpets");
    expect(capacitorConfig.server?.url).toBe("https://scrlpets.com");
    expect(capacitorConfig.server?.cleartext).toBe(false);
    expect(capacitorConfig.plugins?.SplashScreen?.backgroundColor).toBe("#2a2a2d");
  });

  it("authorizes required navigation domains in allowNavigation", () => {
    const allowNav = capacitorConfig.server?.allowNavigation ?? [];
    expect(allowNav).toContain("scrlpets.com");
    expect(allowNav).toContain("*.scrlpets.com");
    expect(allowNav).toContain("*.supabase.co");
    expect(allowNav).toContain("connect.stripe.com");
  });

  it("has mobile build and sync scripts in package.json", () => {
    const scripts = packageJson.scripts as Record<string, string>;
    expect(scripts["cap:sync"]).toBe("cap sync");
    expect(scripts["cap:build:android"]).toContain("cap sync android");
    expect(scripts["cap:build:ios"]).toContain("cap sync ios");
  });

  it("configures PWA manifest shell colors and .well-known deep-link manifests", () => {
    const pwa = manifest();
    expect(pwa.background_color).toBe("#2a2a2d");
    expect(pwa.theme_color).toBe("#2a2a2d");

    expect(existsSync("public/.well-known/apple-app-site-association")).toBe(true);
    expect(existsSync("public/.well-known/assetlinks.json")).toBe(true);

    const aasa = JSON.parse(
      readFileSync("public/.well-known/apple-app-site-association", "utf8"),
    ) as {
      applinks: {
        details: Array<{ appIDs: string[]; components: Array<Record<string, string>> }>;
      };
    };
    const routes = aasa.applinks.details[0].components.map((c) => c["/"]);
    expect(routes).toEqual(
      expect.arrayContaining([
        "/listing/*",
        "/c/*",
        "/b/*",
        "/watch/*",
        "/orders/*",
        "/messages/*",
      ]),
    );

    const assetLinks = JSON.parse(
      readFileSync("public/.well-known/assetlinks.json", "utf8"),
    ) as Array<{ target: { namespace: string; package_name: string } }>;
    expect(assetLinks[0]?.target.namespace).toBe("android_app");
    expect(assetLinks[0]?.target.package_name).toBe("com.scrlpets.app");
  });
});

describe("Capacitor Runtime Bridge (SSR, Web & Native)", () => {
  it("resolves safely to web during SSR when window is undefined", async () => {
    expect(isNativePlatform()).toBe(false);
    expect(nativePlatformName()).toBe("web");
    expect(await registerNativePush()).toEqual({ supported: false, status: "unsupported" });
    expect(await pickNativePhoto()).toBeNull();
    expect(await triggerHaptic("light")).toBe(false);
    expect(await shareNative({ url: "https://scrlpets.com/c/max-c1" })).toEqual({
      ok: false,
      method: "unsupported",
    });
  });

  it("detects native iOS/Android platforms and registers APNs/FCM push tokens", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const register = vi.fn().mockResolvedValue(undefined);
    const addListener = vi.fn().mockImplementation(async (eventName, cb) => {
      if (eventName === "registration") {
        cb({ value: "apns-token-xyz" });
      }
      return { remove };
    });

    vi.stubGlobal("window", {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
        Plugins: {
          PushNotifications: {
            checkPermissions: vi.fn().mockResolvedValue({ receive: "prompt" }),
            requestPermissions: vi.fn().mockResolvedValue({ receive: "granted" }),
            register,
            addListener,
          },
        },
      },
    });

    expect(isNativePlatform()).toBe(true);
    expect(nativePlatformName()).toBe("ios");

    const onToken = vi.fn();
    const res = await registerNativePush({ onToken });
    expect(res.supported).toBe(true);
    expect(res.status).toBe("granted");
    expect(res.token).toBe("apns-token-xyz");
    expect(register).toHaveBeenCalledTimes(1);
    expect(onToken).toHaveBeenCalledWith("apns-token-xyz", "ios");

    await res.cleanup?.();
    expect(remove).toHaveBeenCalled();
  });

  it("returns denied cleanly when native push permission is refused", async () => {
    vi.stubGlobal("window", {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "android",
        Plugins: {
          PushNotifications: {
            checkPermissions: vi.fn().mockResolvedValue({ receive: "prompt" }),
            requestPermissions: vi.fn().mockResolvedValue({ receive: "denied" }),
            register: vi.fn(),
            addListener: vi.fn(),
          },
        },
      },
    });

    const res = await registerNativePush();
    expect(res).toEqual({ supported: true, status: "denied" });
  });

  it("uses native Camera when available and falls back to web file input", async () => {
    const getPhoto = vi.fn().mockResolvedValue({
      webPath: "capacitor://localhost/_capacitor_file_/photo.jpg",
      format: "jpeg",
    });

    vi.stubGlobal("window", {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
        Plugins: {
          Camera: { getPhoto },
        },
      },
    });

    const nativeResult = await pickNativePhoto({ source: "camera", quality: 85 });
    expect(getPhoto).toHaveBeenCalledWith(
      expect.objectContaining({ source: "CAMERA", quality: 85, resultType: "uri" }),
    );
    expect(nativeResult).toMatchObject({
      source: "native",
      webPath: "capacitor://localhost/_capacitor_file_/photo.jpg",
      format: "jpeg",
    });

    // Browser fallback when running on web
    const fakeFile = { name: "pup.heic" } as File;
    const listeners = new Map<string, () => void>();
    const fakeInput = {
      type: "",
      accept: "",
      style: { display: "" },
      files: [fakeFile],
      setAttribute: vi.fn(),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        listeners.set(event, cb);
      }),
      click: vi.fn(() => {
        listeners.get("change")?.();
      }),
      remove: vi.fn(),
    };
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {
      createElement: vi.fn(() => fakeInput),
      body: { appendChild: vi.fn() },
    });

    const webResult = await pickNativePhoto({ source: "photos" });
    expect(webResult).toEqual({ source: "web", file: fakeFile, format: "heic" });
  });

  it("triggers native haptics and falls back to navigator.vibrate on mobile web", async () => {
    const impact = vi.fn().mockResolvedValue(undefined);
    const notification = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal("window", {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
        Plugins: {
          Haptics: { impact, notification },
        },
      },
    });

    expect(await triggerHaptic("medium")).toBe(true);
    expect(impact).toHaveBeenCalledWith({ style: "MEDIUM" });
    expect(await triggerHaptic("success")).toBe(true);
    expect(notification).toHaveBeenCalledWith({ type: "SUCCESS" });

    const vibrate = vi.fn().mockReturnValue(true);
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { vibrate });
    expect(await triggerHaptic("light")).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(8);
  });

  it("executes shareNative fallback chain: Capacitor Share -> navigator.share -> clipboard", async () => {
    const capShare = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "android",
        Plugins: { Share: { share: capShare } },
      },
    });
    expect(
      await shareNative({ title: "Max", url: "https://scrlpets.com/c/max-c1" }),
    ).toEqual({ ok: true, method: "capacitor" });

    const webShare = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { share: webShare });
    expect(
      await shareNative({ title: "Max", url: "https://scrlpets.com/c/max-c1" }),
    ).toEqual({ ok: true, method: "web_share" });

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await shareNative({ url: "https://scrlpets.com/c/max-c1" })).toEqual({
      ok: true,
      method: "clipboard",
    });
    expect(writeText).toHaveBeenCalledWith("https://scrlpets.com/c/max-c1");
  });

  it("enforces ADR 0005 billing boundaries (Apple 3.1.1 vs 3.1.3(e))", () => {
    // Digital upgrades on native shells must route out to web to avoid Apple 3.1.1 IAP conflict
    expect(shouldRouteDigitalUpgradeToWeb("digital_subscription", "ios")).toBe(true);
    expect(shouldRouteDigitalUpgradeToWeb("post_boost", "ios")).toBe(true);
    expect(shouldRouteDigitalUpgradeToWeb("creator_tip", "android")).toBe(true);
    expect(shouldRouteDigitalUpgradeToWeb("digital_good", "android")).toBe(true);

    // Already on web browser -> false
    expect(shouldRouteDigitalUpgradeToWeb("digital_subscription", "web")).toBe(false);

    // Physical animals, supplies, services, and transport stay on Stripe across all platforms (3.1.3(e))
    for (const physical of [
      "live_animal",
      "physical_supply",
      "pet_service",
      "animal_transport",
    ] as const) {
      expect(shouldRouteDigitalUpgradeToWeb(physical, "ios")).toBe(false);
      expect(shouldRouteDigitalUpgradeToWeb(physical, "android")).toBe(false);
      expect(shouldRouteDigitalUpgradeToWeb(physical, "web")).toBe(false);
    }
  });

  it("parses valid Scrlpets deep links and rejects untrusted origins", () => {
    expect(parseDeepLinkPath("https://scrlpets.com/listing/abc?tab=details")).toBe(
      "/listing/abc?tab=details",
    );
    expect(parseDeepLinkPath("scrlpets://orders/ord-123")).toBe("/orders/ord-123");
    expect(parseDeepLinkPath("/messages/conv-1")).toBe("/messages/conv-1");
    expect(parseDeepLinkPath("https://evil.example/phish")).toBeNull();
    expect(parseDeepLinkPath("//evil.example/phish")).toBeNull();
    expect(parseDeepLinkPath("javascript:alert(1)")).toBeNull();
  });
});
