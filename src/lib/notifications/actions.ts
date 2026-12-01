"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type PushPlatform = "ios" | "android" | "web";

export async function saveNativePushToken(
  token: string,
  platform: PushPlatform,
): Promise<{ ok: boolean; error?: string }> {
  const clean = token.trim();
  if (clean.length < 8 || clean.length > 512) {
    return { ok: false, error: "invalid_push_token" };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { error } = await supabase.rpc("upsert_push_token", {
    device_token: clean,
    device_platform: platform,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function removeNativePushToken(token: string): Promise<{ ok: boolean }> {
  const clean = token.trim();
  if (!clean) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_push_token", { device_token: clean });
  return { ok: !error };
}

export async function markNotificationRead(id: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/notifications");
}

/** R12: mark everything read (owner-only per RLS). */
export async function markAllNotificationsRead(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) return { ok: false };
  revalidatePath("/notifications");
  return { ok: true };
}

/** Empty the notification centre. Owner-only DELETE policy already exists. */
export async function clearAllNotifications(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };
  const { error } = await supabase
    .from("notifications")
    .delete()
    .eq("recipient_id", user.id);
  if (error) return { ok: false };
  revalidatePath("/notifications");
  return { ok: true };
}

/**
 * Unread count for the live-region announcer.
 *
 * The announcer polls this instead of subscribing over Realtime because
 * `public.notifications` is not in the supabase_realtime publication (only
 * `public.messages` is) — a subscription would sit silent forever.
 */
export async function unreadNotificationCount(): Promise<number> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 0;
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  return count ?? 0;
}
