"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ApplicationResult = { ok: true } | { ok: false; error: string };

export type BreederScreeningInput = {
  litterId?: string | null;
  livingSituation?: "house" | "apartment" | "condo" | "farm" | "other" | null;
  hasYard?: boolean | null;
  otherPets?: string | null;
  experienceLevel?: "first_time" | "some_experience" | "experienced" | null;
  preferredSex?: "any" | "male" | "female" | null;
  intendedPurpose?: "companion" | "show_breeding" | "working_sport" | "therapy" | null;
};

/**
 * D13: submit an application (listingId set), a litter waitlist (litterId set),
 * or a general seller waitlist (both null). RLS enforces buyer identity,
 * suspension and blocks — this only shapes the row.
 */
export async function submitApplication(
  sellerId: string,
  listingId: string | null,
  message: string,
  opts?: BreederScreeningInput,
): Promise<ApplicationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const litterId = listingId ? null : (opts?.litterId ?? null);

  const { error } = await supabase.from("buyer_applications").insert({
    buyer_id: user.id,
    seller_id: sellerId,
    listing_id: listingId,
    litter_id: litterId,
    message: message.trim() || null,
    living_situation: opts?.livingSituation || null,
    has_yard: opts?.hasYard ?? null,
    other_pets: opts?.otherPets?.trim().slice(0, 300) || null,
    experience_level: opts?.experienceLevel || null,
    preferred_sex: opts?.preferredSex || null,
    intended_purpose: opts?.intendedPurpose || null,
  });
  if (error) {
    return {
      ok: false,
      error: error.message.toLowerCase().includes("duplicate") ? "already_applied" : error.message,
    };
  }
  revalidatePath("/applications");
  if (listingId) revalidatePath(`/listing/${listingId}`);
  if (litterId) revalidatePath(`/litters/${litterId}`);
  return { ok: true };
}

/**
 * Withdraw (buyer) or decide (seller). Both go through one definer that
 * checks which party is calling — there is no client UPDATE policy, so a
 * buyer cannot write themselves an acceptance.
 */
export async function setApplicationStatus(
  applicationId: string,
  status: "withdrawn" | "accepted" | "declined",
): Promise<ApplicationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_application_status", {
    target_application: applicationId,
    new_status: status,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  return { ok: true };
}
