"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type BookingTransitionResult =
  | { ok: true; bookingId: string }
  | { ok: false; error: string };

export async function transitionServiceBooking(input: {
  bookingId: string;
  status: "accepted" | "declined" | "completed" | "cancelled";
  quotedPriceCents?: number | null;
  note?: string | null;
}): Promise<BookingTransitionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  if (
    input.quotedPriceCents !== undefined &&
    input.quotedPriceCents !== null &&
    (!Number.isFinite(input.quotedPriceCents) || input.quotedPriceCents < 0)
  ) {
    return { ok: false, error: "invalid_quote" };
  }

  const { data, error } = await supabase.rpc("transition_service_booking", {
    target_booking: input.bookingId,
    new_status: input.status,
    quoted_cents:
      input.quotedPriceCents !== undefined && input.quotedPriceCents !== null
        ? Math.round(input.quotedPriceCents)
        : null,
    note: input.note?.trim() || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/calendar");
  revalidatePath("/brand-os");
  revalidatePath("/orders");

  return { ok: true, bookingId: (data as string) ?? input.bookingId };
}

export type BookingOrderStartResult =
  | { ok: true; orderId: string }
  | { ok: false; error: string };

/**
 * Create (or reuse) the Held Payment order for an accepted service booking so
 * the buyer can fund it through standard order checkout and payout protection.
 */
export async function startServiceBookingOrder(
  bookingId: string,
): Promise<BookingOrderStartResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { data, error } = await supabase.rpc("create_service_booking_order", {
    target_booking: bookingId,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? "unable_to_create_booking_order" };
  }

  revalidatePath("/calendar");
  revalidatePath("/brand-os");
  revalidatePath("/orders");

  return { ok: true, orderId: data as string };
}
