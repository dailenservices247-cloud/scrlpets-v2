import { Capacitor } from "@capacitor/core";

export type NativePlatform = "ios" | "android" | "web";

export type PushPermissionStatus = "granted" | "denied" | "prompt" | "unsupported";

export type PushRegistrationResult = {
  supported: boolean;
  status: PushPermissionStatus;
  token?: string;
  cleanup?: () => Promise<void>;
  error?: string;
};

export type RegisterPushOptions = {
  onToken?: (token: string, platform: Exclude<NativePlatform, "web">) => void | Promise<void>;
  onError?: (error: string) => void;
  onNotification?: (notification: unknown) => void;
  onNotificationAction?: (action: unknown) => void;
};

export type PickPhotoSource = "prompt" | "camera" | "photos";

export type PickPhotoOptions = {
  source?: PickPhotoSource;
  quality?: number;
  accept?: string;
};

export type PickedPhotoResult = {
  source: "native" | "web";
  file?: File;
  webPath?: string;
  dataUrl?: string;
  format?: string;
};

export type HapticKind =
  | "light"
  | "medium"
  | "heavy"
  | "selection"
  | "success"
  | "warning"
  | "error";

export type SharePayload = {
  title?: string;
  text?: string;
  url?: string;
  dialogTitle?: string;
};

export type ShareResult = {
  ok: boolean;
  method: "capacitor" | "web_share" | "clipboard" | "unsupported";
  cancelled?: boolean;
};

export type CommerceBillingCategory =
  | "live_animal"
  | "physical_supply"
  | "pet_service"
  | "animal_transport"
  | "digital_subscription"
  | "post_boost"
  | "creator_tip"
  | "digital_good";

const DIGITAL_UPGRADE_CATEGORIES = new Set<CommerceBillingCategory>([
  "digital_subscription",
  "post_boost",
  "creator_tip",
  "digital_good",
]);

const PHYSICAL_COMMERCE_CATEGORIES = new Set<CommerceBillingCategory>([
  "live_animal",
  "physical_supply",
  "pet_service",
  "animal_transport",
]);

type ListenerHandle = { remove: () => Promise<void> };

interface PushNotificationsPlugin {
  checkPermissions: () => Promise<{ receive: PushPermissionStatus }>;
  requestPermissions: () => Promise<{ receive: PushPermissionStatus }>;
  register: () => Promise<void>;
  addListener: (
    eventName:
      | "registration"
      | "registrationError"
      | "pushNotificationReceived"
      | "pushNotificationActionPerformed",
    listener: (payload: unknown) => void,
  ) => Promise<ListenerHandle>;
}

interface CameraPlugin {
  getPhoto: (options: {
    quality?: number;
    allowEditing?: boolean;
    resultType: "uri" | "dataUrl" | "base64";
    source: "PROMPT" | "CAMERA" | "PHOTOS";
    correctOrientation?: boolean;
  }) => Promise<{
    webPath?: string;
    path?: string;
    dataUrl?: string;
    format?: string;
  }>;
}

interface HapticsPlugin {
  impact: (options: { style: "HEAVY" | "MEDIUM" | "LIGHT" }) => Promise<void>;
  notification: (options: { type: "SUCCESS" | "WARNING" | "ERROR" }) => Promise<void>;
  selectionChanged?: () => Promise<void>;
}

interface SharePlugin {
  share: (options: SharePayload) => Promise<unknown>;
}

interface AppPlugin {
  addListener: (
    eventName: "appUrlOpen",
    listener: (data: { url: string }) => void,
  ) => Promise<ListenerHandle>;
}

interface CapacitorRuntime {
  getPlatform?: () => string;
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  registerPlugin?: <T>(name: string) => T;
  Plugins?: Record<string, unknown>;
}

const registeredBridgePlugins = new Map<string, unknown>();

function getCapacitorRuntime(): CapacitorRuntime | null {
  if (typeof window === "undefined") return null;
  const winCap = (window as unknown as { Capacitor?: CapacitorRuntime }).Capacitor;
  if (winCap && (typeof winCap.getPlatform === "function" || typeof winCap.isNativePlatform === "function")) {
    return winCap;
  }
  return Capacitor as unknown as CapacitorRuntime;
}

function getCapacitorPlugin<T>(name: string): T | null {
  const runtime = getCapacitorRuntime();
  if (!runtime) return null;

  const existing = runtime.Plugins?.[name];
  if (existing && typeof existing === "object") {
    return existing as T;
  }

  const cached = registeredBridgePlugins.get(name);
  if (cached) return cached as T;

  if (runtime.isPluginAvailable?.(name) && typeof runtime.registerPlugin === "function") {
    try {
      const proxy = runtime.registerPlugin<T>(name);
      registeredBridgePlugins.set(name, proxy);
      return proxy;
    } catch {
      return null;
    }
  }

  return null;
}

function isUserCancellationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybe = err as { name?: string; message?: string };
  if (maybe.name === "AbortError") return true;
  const msg = (maybe.message ?? "").toLowerCase();
  return msg.includes("cancel") || msg.includes("aborted") || msg.includes("dismiss");
}

/**
 * Returns the active Capacitor runtime platform, collapsing SSR and browser
 * environments cleanly to `"web"`.
 */
export function nativePlatformName(): NativePlatform {
  const runtime = getCapacitorRuntime();
  if (!runtime) return "web";
  try {
    const raw = runtime.getPlatform?.()?.toLowerCase?.();
    if (raw === "ios") return "ios";
    if (raw === "android") return "android";
    return "web";
  } catch {
    return "web";
  }
}

/**
 * Returns `true` only when executing inside a native Capacitor iOS or Android shell.
 */
export function isNativePlatform(): boolean {
  const runtime = getCapacitorRuntime();
  if (!runtime) return false;
  try {
    if (typeof runtime.isNativePlatform === "function") {
      return Boolean(runtime.isNativePlatform());
    }
  } catch {
    return false;
  }
  const platform = nativePlatformName();
  return platform === "ios" || platform === "android";
}

/**
 * Requests APNs/FCM notification permission, hooks registration and notification
 * callbacks, and returns an idempotent cleanup handle. No-ops cleanly on SSR/web.
 */
export async function registerNativePush(
  options: RegisterPushOptions = {},
): Promise<PushRegistrationResult> {
  const platform = nativePlatformName();
  if (platform === "web" || !isNativePlatform()) {
    return { supported: false, status: "unsupported" };
  }

  const plugin = getCapacitorPlugin<PushNotificationsPlugin>("PushNotifications");
  if (!plugin) {
    return { supported: false, status: "unsupported" };
  }

  const handles: ListenerHandle[] = [];
  const cleanup = async () => {
    await Promise.all(
      handles.map((handle) => handle.remove().catch(() => undefined)),
    );
  };

  try {
    let permission = await plugin.checkPermissions();
    if (permission.receive !== "granted") {
      permission = await plugin.requestPermissions();
    }
    if (permission.receive !== "granted") {
      return { supported: true, status: permission.receive ?? "denied" };
    }

    let resolvedToken: string | undefined;

    handles.push(
      await plugin.addListener("registration", (payload) => {
        const value =
          payload && typeof payload === "object" && "value" in payload
            ? String((payload as { value: unknown }).value ?? "")
            : "";
        if (!value) return;
        resolvedToken = value;
        void options.onToken?.(value, platform);
      }),
    );

    handles.push(
      await plugin.addListener("registrationError", (payload) => {
        const message =
          payload && typeof payload === "object" && "error" in payload
            ? String((payload as { error: unknown }).error ?? "registration_error")
            : "registration_error";
        options.onError?.(message);
      }),
    );

    if (options.onNotification) {
      handles.push(
        await plugin.addListener("pushNotificationReceived", (notification) => {
          options.onNotification?.(notification);
        }),
      );
    }

    if (options.onNotificationAction) {
      handles.push(
        await plugin.addListener("pushNotificationActionPerformed", (action) => {
          options.onNotificationAction?.(action);
        }),
      );
    }

    await plugin.register();
    await Promise.resolve();

    return {
      supported: true,
      status: "granted",
      ...(resolvedToken ? { token: resolvedToken } : {}),
      cleanup,
    };
  } catch (err) {
    await cleanup();
    return {
      supported: true,
      status: "denied",
      error: err instanceof Error ? err.message : "push_registration_failed",
    };
  }
}

async function pickPhotoViaWebInput(options: PickPhotoOptions): Promise<PickedPhotoResult | null> {
  if (typeof document === "undefined") return null;

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = options.accept ?? "image/*";
    if (options.source === "camera") {
      input.setAttribute("capture", "environment");
    }
    input.style.display = "none";

    let settled = false;
    const finish = (result: PickedPhotoResult | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(result);
    };

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      const ext = file.name.split(".").pop()?.toLowerCase();
      finish({
        source: "web",
        file,
        format: ext,
      });
    });

    input.addEventListener("cancel", () => finish(null));

    document.body?.appendChild(input);
    input.click();
  });
}

/**
 * Picks an image using the native Capacitor Camera/Photo Library bridge when
 * available, falling back seamlessly to a browser file input on web.
 */
export async function pickNativePhoto(
  options: PickPhotoOptions = {},
): Promise<PickedPhotoResult | null> {
  if (typeof window === "undefined") return null;

  if (isNativePlatform()) {
    const camera = getCapacitorPlugin<CameraPlugin>("Camera");
    if (camera) {
      const sourceMap: Record<PickPhotoSource, "PROMPT" | "CAMERA" | "PHOTOS"> = {
        prompt: "PROMPT",
        camera: "CAMERA",
        photos: "PHOTOS",
      };
      try {
        const photo = await camera.getPhoto({
          quality: options.quality ?? 90,
          allowEditing: false,
          resultType: "uri",
          source: sourceMap[options.source ?? "prompt"],
          correctOrientation: true,
        });

        let file: File | undefined;
        if (photo.webPath && typeof fetch === "function") {
          try {
            const response = await fetch(photo.webPath);
            if (response.ok) {
              const blob = await response.blob();
              const ext = photo.format || "jpeg";
              file = new File([blob], `capture.${ext}`, {
                type: blob.type || `image/${ext}`,
              });
            }
          } catch {
            // Leave `file` undefined when WebView URL cannot be fetched in isolation.
          }
        }

        return {
          source: "native",
          ...(file ? { file } : {}),
          ...(photo.webPath ? { webPath: photo.webPath } : {}),
          ...(photo.dataUrl ? { dataUrl: photo.dataUrl } : {}),
          ...(photo.format ? { format: photo.format } : {}),
        };
      } catch (err) {
        if (isUserCancellationError(err)) return null;
        // Fall back to web file input if native camera plugin fails unexpectedly.
      }
    }
  }

  return pickPhotoViaWebInput(options);
}

/**
 * Fires native tactile feedback via Capacitor Haptics on iOS/Android, with a
 * subtle `navigator.vibrate` fallback on compatible mobile browsers.
 */
export async function triggerHaptic(kind: HapticKind = "light"): Promise<boolean> {
  if (typeof window === "undefined") return false;

  if (isNativePlatform()) {
    const haptics = getCapacitorPlugin<HapticsPlugin>("Haptics");
    if (haptics) {
      try {
        if (kind === "success" || kind === "warning" || kind === "error") {
          await haptics.notification({
            type: kind.toUpperCase() as "SUCCESS" | "WARNING" | "ERROR",
          });
          return true;
        }
        if (kind === "selection") {
          if (typeof haptics.selectionChanged === "function") {
            await haptics.selectionChanged();
          } else {
            await haptics.impact({ style: "LIGHT" });
          }
          return true;
        }
        await haptics.impact({
          style: kind.toUpperCase() as "LIGHT" | "MEDIUM" | "HEAVY",
        });
        return true;
      } catch {
        return false;
      }
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    const duration =
      kind === "heavy" || kind === "error" ? 25 : kind === "medium" || kind === "success" ? 15 : 8;
    return Boolean(navigator.vibrate(duration));
  }

  return false;
}

/**
 * Shares a listing, creature, or video via Capacitor Share -> Web Share API ->
 * clipboard fallback without throwing on unsupported browsers.
 */
export async function shareNative(payload: SharePayload): Promise<ShareResult> {
  if (typeof window === "undefined") {
    return { ok: false, method: "unsupported" };
  }

  if (isNativePlatform()) {
    const sharePlugin = getCapacitorPlugin<SharePlugin>("Share");
    if (sharePlugin) {
      try {
        await sharePlugin.share(payload);
        return { ok: true, method: "capacitor" };
      } catch (err) {
        if (isUserCancellationError(err)) {
          return { ok: false, method: "capacitor", cancelled: true };
        }
      }
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return { ok: true, method: "web_share" };
    } catch (err) {
      if (isUserCancellationError(err)) {
        return { ok: false, method: "web_share", cancelled: true };
      }
    }
  }

  const copyTarget = payload.url ?? payload.text ?? payload.title ?? "";
  if (
    copyTarget &&
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(copyTarget);
      return { ok: true, method: "clipboard" };
    } catch {
      return { ok: false, method: "unsupported" };
    }
  }

  return { ok: false, method: "unsupported" };
}

/**
 * Returns true when `category` represents a physical good or real-world service
 * eligible for Stripe Connect under Apple App Store Guideline 3.1.3(e).
 */
export function isPhysicalCommerceCategory(category: CommerceBillingCategory): boolean {
  return PHYSICAL_COMMERCE_CATEGORIES.has(category);
}

/**
 * Returns true when `category` represents a digital upgrade, subscription, tip,
 * or promotional boost subject to Apple Guideline 3.1.1 IAP boundaries.
 */
export function isDigitalUpgradeCategory(category: CommerceBillingCategory): boolean {
  return DIGITAL_UPGRADE_CATEGORIES.has(category);
}

/**
 * Enforces ADR 0005 billing boundaries:
 * - Physical animals, supplies/merch, pet services, and transport stay on in-app
 *   Stripe Connect across all platforms (`false`, exempt under Guideline 3.1.3(e)).
 * - Digital subscriptions, boosts, and tips inside native iOS/Android shells route
 *   to external web flows (`true`) so native binaries avoid Guideline 3.1.1 IAP conflict.
 */
export function shouldRouteDigitalUpgradeToWeb(
  category: CommerceBillingCategory,
  platform: NativePlatform = nativePlatformName(),
): boolean {
  if (!isDigitalUpgradeCategory(category)) {
    return false;
  }
  return platform === "ios" || platform === "android";
}

/**
 * Opens a digital-upgrade checkout/portal URL in the external system browser
 * when running inside a native iOS/Android Capacitor shell (Apple 3.1.1), and
 * navigates in the current tab on web or for physical commerce (3.1.3(e)).
 */
export function openDigitalUpgradeCheckout(
  url: string,
  category: CommerceBillingCategory,
  platform: NativePlatform = nativePlatformName(),
): "external_browser" | "same_tab" {
  if (typeof window === "undefined") {
    return "same_tab";
  }
  if (shouldRouteDigitalUpgradeToWeb(category, platform)) {
    window.open(url, "_blank", "noopener,noreferrer");
    return "external_browser";
  }
  window.location.assign(url);
  return "same_tab";
}

/**
 * Extracts a safe internal app route from Universal Links, Android App Links,
 * or `scrlpets://` custom scheme URLs, rejecting foreign origins or script schemes.
 */
export function parseDeepLinkPath(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  if (trimmed.toLowerCase().startsWith("scrlpets://")) {
    const rest = trimmed.slice("scrlpets://".length);
    if (!rest || rest.startsWith("//")) return null;
    return rest.startsWith("/") ? rest : `/${rest}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost =
      host === "scrlpets.com" ||
      host.endsWith(".scrlpets.com") ||
      host === "localhost" ||
      host === "127.0.0.1";
    if (!isAllowedHost) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/**
 * Registers a native `appUrlOpen` listener for Universal Links / Android App Links
 * and returns a cleanup callback. Safe no-op on SSR and desktop web browsers.
 */
export function registerMobileDeepLinks(onNavigate: (path: string) => void): () => void {
  if (!isNativePlatform()) return () => {};
  const appPlugin = getCapacitorPlugin<AppPlugin>("App");
  if (!appPlugin) return () => {};

  const listenerPromise = appPlugin.addListener("appUrlOpen", (data) => {
    const path = parseDeepLinkPath(data?.url);
    if (path) onNavigate(path);
  });

  return () => {
    void listenerPromise.then((handle) => handle?.remove?.()).catch(() => undefined);
  };
}
