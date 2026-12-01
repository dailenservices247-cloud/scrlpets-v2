"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  isNativePlatform,
  nativePlatformName,
  registerMobileDeepLinks,
  registerNativePush,
} from "@/lib/mobile/capacitor-bridge";
import { saveNativePushToken } from "@/lib/notifications/actions";

/**
 * Progressive Capacitor native enhancement: attaches Universal/App Link handlers
 * and registers APNs/FCM tokens into Postgres push_tokens inside native shells.
 * Completely inert on web browsers (and uses zero Web Storage).
 */
export function MobileBridgeBootstrap({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!isNativePlatform()) return;
    const stopLinks = registerMobileDeepLinks((path) => {
      router.push(path);
    });
    return () => {
      stopLinks();
    };
  }, [router]);

  useEffect(() => {
    if (!signedIn || !isNativePlatform()) return;
    let disposed = false;
    let cleanupPush: (() => void | Promise<void>) | undefined;
    const platform = nativePlatformName();
    const pushPlatform = platform === "ios" || platform === "android" ? platform : "web";

    void registerNativePush({
      onToken: async (token) => {
        if (!disposed) {
          await saveNativePushToken(token, pushPlatform);
        }
      },
      onNotificationAction: (action: unknown) => {
        const record = action as {
          notification?: { data?: { url?: unknown } };
          data?: { url?: unknown };
          url?: unknown;
        } | null;
        const url =
          record?.notification?.data?.url ?? record?.data?.url ?? record?.url;
        if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) {
          router.push(url);
        }
      },
    }).then((res) => {
      if (disposed) {
        void res.cleanup?.();
      } else {
        cleanupPush = res.cleanup;
      }
    });

    return () => {
      disposed = true;
      void cleanupPush?.();
    };
  }, [signedIn, router]);

  return null;
}
