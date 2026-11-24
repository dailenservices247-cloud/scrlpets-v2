import { createClient } from "@/lib/supabase/server";
import type { WelfareLogEntry } from "@/lib/orders/welfare-types";

type WelfareRow = {
  id: string;
  order_id: string;
  logged_by: string;
  temp_fahrenheit: number;
  hydrated: boolean;
  activity: string;
  location_note: string | null;
  created_at: string;
  profiles: { username: string; display_name: string | null } | { username: string; display_name: string | null }[] | null;
};

/**
 * Loads database-persisted USDA transport welfare check-ins for an order.
 * Gated by RLS (buyer, seller, assigned transporter, or platform admin).
 */
export async function getTransportWelfareLogs(orderId: string): Promise<WelfareLogEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transport_welfare_logs")
    .select(
      "id,order_id,logged_by,temp_fahrenheit,hydrated,activity,location_note,created_at," +
        "profiles!transport_welfare_logs_logged_by_fkey(username,display_name)",
    )
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error || !data) return [];

  return (data as unknown as WelfareRow[]).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const label = profile?.display_name || (profile?.username ? `@${profile.username}` : "Authorized Handler");
    return {
      id: row.id,
      orderId: row.order_id,
      loggedById: row.logged_by,
      loggedByLabel: label,
      tempFahrenheit: Number(row.temp_fahrenheit),
      hydrated: row.hydrated,
      activity: row.activity,
      locationNote: row.location_note,
      createdAt: row.created_at,
    };
  });
}
