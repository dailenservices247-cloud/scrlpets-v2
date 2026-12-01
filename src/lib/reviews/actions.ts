"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ReviewResult = { ok: true } | { ok: false; error: string };

/**
 * Each party confirms their own side of the handover. Both confirmations are
 * what unlocks a review — the definer refuses to let either side confirm for
 * the other.
 */
export async function confirmHandover(applicationId: string): Promise<ReviewResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_handover", {
    target_application: applicationId,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  return { ok: true };
}

export type ReviewTargetInput =
  | string
  | {
      applicationId?: string | null;
      orderId?: string | null;
      serviceBookingId?: string | null;
    };

export async function submitReview(
  target: ReviewTargetInput,
  subjectId: string,
  input: {
    rating: number;
    accuracy?: number | null;
    communication?: number | null;
    health?: number | null;
    title?: string;
    body?: string;
  },
): Promise<ReviewResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const anchor =
    typeof target === "string"
      ? { application_id: target }
      : target.orderId
        ? { order_id: target.orderId }
        : target.serviceBookingId
          ? { service_booking_id: target.serviceBookingId }
          : { application_id: target.applicationId ?? null };

  const { error } = await supabase.from("reviews").insert({
    ...anchor,
    reviewer_id: user.id,
    subject_id: subjectId,
    rating: input.rating,
    accuracy_rating: input.accuracy ?? null,
    communication_rating: input.communication ?? null,
    health_rating: input.health ?? null,
    title: input.title?.trim() || null,
    body: input.body?.trim() || null,
  });
  if (error) {
    return {
      ok: false,
      error: error.message.toLowerCase().includes("duplicate")
        ? "already_reviewed"
        : error.message,
    };
  }
  revalidatePath("/applications");
  revalidatePath("/orders");
  if (typeof target !== "string" && target.orderId) {
    revalidatePath(`/orders/${target.orderId}`);
  }
  // The profile route keys on username, not id — `/u/<uuid>` matched nothing.
  // ponytail: pattern-wide, rather than a username lookup per review.
  revalidatePath("/u/[username]", "page");
  return { ok: true };
}
