"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { WelfareLogEntry } from "@/lib/orders/welfare-types";

export type AddWelfareLogResult =
  | { ok: true; entry: WelfareLogEntry }
  | { ok: false; error: string };

/**
 * Records a transport welfare check-in into Postgres. RLS restricts inserts
 * strictly to the seller or assigned transporter on the order.
 */
export async function addTransportWelfareLog(input: {
  orderId: string;
  tempFahrenheit: number;
  hydrated: boolean;
  activity: string;
  locationNote?: string | null;
}): Promise<AddWelfareLogResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const temp = Number(input.tempFahrenheit);
  if (!Number.isFinite(temp) || temp < 32 || temp > 120) {
    return { ok: false, error: "invalid_temperature" };
  }

  const activity = input.activity.trim();
  if (!activity || activity.length > 500) {
    return { ok: false, error: "invalid_activity" };
  }

  const locationNote = input.locationNote?.trim()
    ? input.locationNote.trim().slice(0, 200)
    : null;

  const { data, error } = await supabase
    .from("transport_welfare_logs")
    .insert({
      order_id: input.orderId,
      logged_by: user.id,
      temp_fahrenheit: Number(temp.toFixed(1)),
      hydrated: Boolean(input.hydrated),
      activity,
      location_note: locationNote,
    })
    .select(
      "id,order_id,logged_by,temp_fahrenheit,hydrated,activity,location_note,created_at," +
        "profiles!transport_welfare_logs_logged_by_fkey(username,display_name)",
    )
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? "insert_failed" };
  }

  const row = data as unknown as {
    id: string;
    order_id: string;
    logged_by: string;
    temp_fahrenheit: number;
    hydrated: boolean;
    activity: string;
    location_note: string | null;
    created_at: string;
    profiles:
      | { username: string; display_name: string | null }
      | { username: string; display_name: string | null }[]
      | null;
  };
  const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  const label =
    profile?.display_name || (profile?.username ? `@${profile.username}` : "Authorized Handler");

  revalidatePath(`/orders/${input.orderId}`);
  revalidatePath("/jobs");

  return {
    ok: true,
    entry: {
      id: row.id,
      orderId: row.order_id,
      loggedById: row.logged_by,
      loggedByLabel: label,
      tempFahrenheit: Number(row.temp_fahrenheit),
      hydrated: row.hydrated,
      activity: row.activity,
      locationNote: row.location_note,
      createdAt: row.created_at,
    },
  };
}
