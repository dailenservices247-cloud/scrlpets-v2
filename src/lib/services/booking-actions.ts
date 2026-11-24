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
