"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sanitizeSameOriginReturnUrl } from "@/lib/security/site-origin";
import { createIdentitySession } from "./stripe-identity";

function sanitizePublicEvidenceUrl(raw: string | null): { valid: boolean; value: string | null } {
  if (!raw) return { valid: true, value: null };
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, value: null };
    }
    return { valid: true, value: parsed.toString() };
  } catch {
    return { valid: false, value: null };
  }
}

export type VerificationResult =
  | { ok: true; redirectUrl?: string }
  | { ok: false; error: string };

/** D1/D5: begin identity verification. We store the session reference only. */
export async function startIdentityVerification(
  returnUrl: string,
): Promise<VerificationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const safeReturnUrl = sanitizeSameOriginReturnUrl(returnUrl, "/settings/verification");
  const session = await createIdentitySession(user.id, safeReturnUrl);
  if (!session.ok) return { ok: false, error: session.reason };

  const { error } = await supabase.rpc("start_identity_verification", {
    session_ref: session.sessionId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, redirectUrl: session.url };
}

/**
 * D2: seller program credential — reference only (number + authority + public
 * URL). No document upload, so no sensitive-document storage returns.
 */
export async function submitSellerProgram(
  formData: FormData,
): Promise<VerificationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const programType = String(formData.get("programType") ?? "");
  const credentialNumber = String(formData.get("credentialNumber") ?? "").trim();
  const issuingAuthority = String(formData.get("issuingAuthority") ?? "").trim();
  const rawPublicUrl = (formData.get("publicUrl") as string)?.trim() || null;
  const parsedUrl = sanitizePublicEvidenceUrl(rawPublicUrl);
  if (!parsedUrl.valid) {
    return { ok: false, error: "invalid_url" };
  }
  const publicUrl = parsedUrl.value;
  const brandId = (formData.get("brandId") as string) || null;
  if (!programType || !credentialNumber || !issuingAuthority) {
    return { ok: false, error: "required" };
  }

  const { error } = await supabase.from("seller_programs").insert({
    profile_id: user.id,
    brand_id: brandId,
    program_type: programType,
    credential_number: credentialNumber,
    issuing_authority: issuingAuthority,
    public_url: publicUrl,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/verification");
  return { ok: true };
}

/** Buyer readiness (D2): attestation only in v1; phone verification is banked. */
export async function attestBuyerReadiness(): Promise<VerificationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };
  const { error } = await supabase
    .from("buyer_readiness")
    .insert({ profile_id: user.id });
  if (error && !error.message.toLowerCase().includes("duplicate")) {
    return { ok: false, error: error.message };
  }
  revalidatePath("/settings/verification");
  return { ok: true };
}

/**
 * Per-animal eligibility. A verified seller does NOT automatically make every
 * animal listable — the owner attests each one (ledger requirement).
 */
export async function attestAnimalEligibility(
  creatureId: string,
): Promise<VerificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("attest_animal_eligibility", {
    target_creature: creatureId,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/verification");
  // The animal route keys on slug, not id, so `/c/<uuid>` matched no cache
  // entry at all. ponytail: invalidate the whole pattern rather than adding a
  // slug lookup to an action that attests one animal at a time.
  revalidatePath("/c/[slug]", "page");
  return { ok: true };
}

/**
 * Admin decision on a program submission (D4 role; enforced in the DB).
 *
 * Two separate fields on purpose. `notes` is the internal record and the
 * applicant can never read it; `reasonCode` is the one thing they are told, and
 * it is a code rather than free text so the reviewer's note stays a note. The
 * definer refuses a rejection without a code, so this cannot silently go back
 * to "rejected, no reason".
 */
export async function reviewSellerProgram(
  programId: string,
  decision: "approved" | "rejected",
  notes?: string,
  reasonCode?: string,
): Promise<VerificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_seller_program", {
    target_program: programId,
    decision,
    notes: notes ?? null,
    reason_code: reasonCode ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Transporter US state coverage editor: writes 2-letter US region codes onto
 * `transport_coverage` for a transport service owned by the signed-in user.
 */
export async function saveTransportCoverageAction(
  serviceId: string,
  regionCodes: string[],
): Promise<VerificationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { data: svc } = await supabase
    .from("services")
    .select("id, owner_id, category")
    .eq("id", serviceId)
    .eq("owner_id", user.id)
    .eq("category", "transport")
    .maybeSingle();

  if (!svc) return { ok: false, error: "transport_service_not_found" };

  const normalized = [
    ...new Set(
      regionCodes
        .map((c) => c.trim().toUpperCase())
        .filter((c) => /^[A-Z]{2}$/.test(c)),
    ),
  ];

  const { error: delErr } = await supabase
    .from("transport_coverage")
    .delete()
    .eq("service_id", serviceId);
  if (delErr) return { ok: false, error: delErr.message };

  if (normalized.length > 0) {
    const { error: insErr } = await supabase
      .from("transport_coverage")
      .insert(normalized.map((region_code) => ({ service_id: serviceId, region_code })));
    if (insErr) return { ok: false, error: insErr.message };
  }

  revalidatePath("/settings/verification");
  revalidatePath("/market");
  revalidatePath("/checkout/[id]", "page");
  return { ok: true };
}
