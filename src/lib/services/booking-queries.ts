import { createClient } from "@/lib/supabase/server";

export type ServiceBookingStatus =
  | "requested"
  | "accepted"
  | "declined"
  | "funds_held"
  | "completed"
  | "cancelled";

export type ServiceBookingRecord = {
  id: string;
  serviceId: string;
  serviceName: string;
  serviceCategory: string | null;
  currency: string;
  providerId: string;
  providerUsername: string | null;
  providerDisplayName: string | null;
  buyerId: string;
  buyerUsername: string | null;
  buyerDisplayName: string | null;
  orderId: string | null;
  conversationId: string | null;
  tierName: string | null;
  quotedPriceCents: number | null;
  depositCents: number;
  scheduledDate: string;
  timeWindow: string | null;
  creatureName: string | null;
  intakeMetadata: Record<string, unknown>;
  status: ServiceBookingStatus;
  createdAt: string;
  updatedAt: string;
};

type BookingRow = {
  id: string;
  service_id: string;
  provider_id: string;
  buyer_id: string;
  order_id: string | null;
  conversation_id: string | null;
  tier_name: string | null;
  quoted_price_cents: number | null;
  deposit_cents: number;
  scheduled_date: string;
  time_window: string | null;
  creature_name: string | null;
  intake_metadata: Record<string, unknown> | null;
  status: ServiceBookingStatus;
  created_at: string;
  updated_at: string;
  services:
    | { name: string; category: string | null; currency: string }
    | { name: string; category: string | null; currency: string }[]
    | null;
  provider:
    | { username: string; display_name: string | null }
    | { username: string; display_name: string | null }[]
    | null;
  buyer:
    | { username: string; display_name: string | null }
    | { username: string; display_name: string | null }[]
    | null;
};

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

/**
 * Loads structured `service_bookings` rows where the viewer is either the
 * service provider or the requesting buyer. Enforces RLS on `service_bookings`.
 */
export async function listMyServiceBookings(userId: string): Promise<ServiceBookingRecord[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_bookings")
    .select(
      "id,service_id,provider_id,buyer_id,order_id,conversation_id,tier_name,quoted_price_cents,deposit_cents,scheduled_date,time_window,creature_name,intake_metadata,status,created_at,updated_at," +
        "services(name,category,currency)," +
        "provider:profiles!service_bookings_provider_id_fkey(username,display_name)," +
        "buyer:profiles!service_bookings_buyer_id_fkey(username,display_name)",
    )
    .or(`provider_id.eq.${userId},buyer_id.eq.${userId}`)
    .order("scheduled_date", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(100);

  if (error || !data) return [];

  return (data as unknown as BookingRow[]).map((r) => {
    const svc = unwrap(r.services);
    const provider = unwrap(r.provider);
    const buyer = unwrap(r.buyer);

    return {
      id: r.id,
      serviceId: r.service_id,
      serviceName: svc?.name ?? "Service Appointment",
      serviceCategory: svc?.category ?? null,
      currency: svc?.currency ?? "usd",
      providerId: r.provider_id,
      providerUsername: provider?.username ?? null,
      providerDisplayName: provider?.display_name ?? null,
      buyerId: r.buyer_id,
      buyerUsername: buyer?.username ?? null,
      buyerDisplayName: buyer?.display_name ?? null,
      orderId: r.order_id,
      conversationId: r.conversation_id,
      tierName: r.tier_name,
      quotedPriceCents: r.quoted_price_cents,
      depositCents: r.deposit_cents ?? 0,
      scheduledDate: r.scheduled_date,
      timeWindow: r.time_window,
      creatureName: r.creature_name,
      intakeMetadata: r.intake_metadata ?? {},
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}
