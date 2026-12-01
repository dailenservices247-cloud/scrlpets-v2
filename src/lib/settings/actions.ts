"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

import {
  PREFERENCES_COOKIE,
  NOTIFICATIONS_COOKIE,
  parsePreferencesCookie,
  resolveThemeMode,
  type ThemeMode,
} from "./constants";

export async function savePreferences(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const store = await cookies();
  const existing = parsePreferencesCookie(store.get(PREFERENCES_COOKIE)?.value);

  const units = formData.get("units") === "metric" ? "metric" : "imperial";
  const timeFormat = formData.get("timeFormat") === "24h" ? "24h" : "12h";
  const rawAutoplay = String(formData.get("autoplayMedia") ?? existing.autoplayMedia);
  const autoplayMedia =
    rawAutoplay === "wifi" || rawAutoplay === "never" ? rawAutoplay : "always";

  const readBoolField = (key: keyof typeof existing): boolean => {
    const raw = formData.get(key);
    if (raw === null) return Boolean(existing[key]);
    return raw === "true" || raw === "on" || raw === "1";
  };

  const rawTheme = formData.get("themeMode");
  const themeMode = rawTheme === null ? existing.themeMode : resolveThemeMode(rawTheme);

  const prefs = {
    units,
    timeFormat,
    autoplayMedia,
    reduceMotion: readBoolField("reduceMotion"),
    highContrast: readBoolField("highContrast"),
    largeText: readBoolField("largeText"),
    themeMode,
  };

  store.set(PREFERENCES_COOKIE, JSON.stringify(prefs), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
  });

  // Update species interests whenever the form submitted them (allowing empty array to clear)
  if (user) {
    const rawSpecies = formData.getAll("speciesInterests").map(String);
    const submitted = formData.get("speciesSubmitted") === "1";
    if (submitted || rawSpecies.length > 0) {
      await supabase
        .from("profiles")
        .update({ species_interests: rawSpecies })
        .eq("id", user.id);
    }
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  revalidatePath("/settings/preferences");
  revalidatePath("/menu");
  return { ok: true };
}

export async function setThemeMode(mode: ThemeMode): Promise<{ ok: boolean; themeMode: ThemeMode }> {
  const store = await cookies();
  const existing = parsePreferencesCookie(store.get(PREFERENCES_COOKIE)?.value);
  const themeMode = resolveThemeMode(mode);

  const nextPrefs = {
    ...existing,
    themeMode,
  };

  store.set(PREFERENCES_COOKIE, JSON.stringify(nextPrefs), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
  });

  revalidatePath("/", "layout");
  revalidatePath("/menu");
  revalidatePath("/settings");
  revalidatePath("/settings/preferences");
  return { ok: true, themeMode };
}

export async function saveNotificationSettings(formData: FormData): Promise<{ ok: boolean }> {
  const messages = formData.get("messages") === "on";
  const milestones = formData.get("milestones") === "on";
  const packActivity = formData.get("packActivity") === "on";
  const sounds = formData.get("sounds") === "on";

  const notifs = {
    messages,
    orders: true, // Always on for held-payment and transactional safety
    milestones,
    packActivity,
    sounds,
  };

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase.from("notification_preferences").upsert(
        {
          profile_id: user.id,
          messages,
          orders: true,
          milestones,
          pack_activity: packActivity,
          sounds,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "profile_id" },
      );
    }
  } catch {
    // Keep cookie dual-write intact even if DB call fails transiently.
  }

  const store = await cookies();
  store.set(NOTIFICATIONS_COOKIE, JSON.stringify(notifs), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
  });

  revalidatePath("/settings");
  revalidatePath("/settings/notifications");
  return { ok: true };
}
