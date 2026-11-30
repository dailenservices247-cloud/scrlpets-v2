"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import * as verificationQueries from "@/lib/verification/queries";
import type { PlatformRoleName } from "@/lib/verification/queries";

async function canModerateStaff(): Promise<boolean> {
  if (Object.prototype.hasOwnProperty.call(verificationQueries, "getPlatformStaffAccess")) {
    return (await verificationQueries.getPlatformStaffAccess()).canModerate;
  }
  return verificationQueries.isPlatformAdmin();
}

async function canSupportStaff(): Promise<boolean> {
  if (Object.prototype.hasOwnProperty.call(verificationQueries, "getPlatformStaffAccess")) {
    return (await verificationQueries.getPlatformStaffAccess()).canSupport;
  }
  return verificationQueries.isPlatformAdmin();
}

async function canReviewVerificationsStaff(): Promise<boolean> {
  if (Object.prototype.hasOwnProperty.call(verificationQueries, "getPlatformStaffAccess")) {
    return (await verificationQueries.getPlatformStaffAccess()).canReviewVerifications;
  }
  return verificationQueries.isPlatformAdmin();
}

async function canAdjudicateFinanceStaff(): Promise<boolean> {
  if (Object.prototype.hasOwnProperty.call(verificationQueries, "getPlatformStaffAccess")) {
    return (await verificationQueries.getPlatformStaffAccess()).canAdjudicateFinance;
  }
  return verificationQueries.isPlatformAdmin();
}

/**
 * A CLOSED set of codes, because the UI renders them through `t(...)` and a raw
 * Postgres message would both miss its translation key and leak internals into
 * the page. Unexpected database failures collapse to `failed`.
 */
export type AdminError =
  | "reason_required"
  | "admin_required"
  | "auth_required"
  | "not_found"
  | "self"
  | "already_suspended"
  | "not_suspended"
  | "failed";

export type AdminResult = { ok: true } | { ok: false; error: AdminError };

/**
 * A stated reason is the point of the feature, so it is checked here as well as
 * stored. Server Actions are reachable by direct POST, so this is a trust
 * boundary, not a form-validation nicety.
 */
const REASON_MIN = 4;
const REASON_MAX = 500;

function cleanReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const reason = raw.trim();
  return reason.length >= REASON_MIN && reason.length <= REASON_MAX ? reason : null;
}

/**
 * Suspend an account that nobody reported.
 *
 * The admin check below is defence in depth, NOT the authority: `resolve_report`
 * is a SECURITY DEFINER that re-checks `is_platform_admin()` and raises
 * `admin_required` on its own. Checking first only means a non-admin's call
 * leaves no trace at all instead of a stray report row.
 *
 * ponytail: suspension is routed through a self-filed profile report because
 * `resolve_report` is the ONLY definer permitted to write account_suspensions —
 * that table has no client insert policy, by design. The side effect is one
 * admin-authored, immediately-resolved report per direct suspension, which the
 * moderation log then explains. Replace this with a dedicated
 * `suspend_account(uuid, text)` definer the next time migrations are open.
 */
export async function suspendAccount(
  username: string,
  reason: string,
  durationDays?: number,
): Promise<AdminResult> {
  const stated = cleanReason(reason);
  if (!stated) return { ok: false, error: "reason_required" };
  if (!(await canModerateStaff())) return { ok: false, error: "admin_required" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .ilike("username", username.trim().replace(/[%_]/g, (c) => `\\${c}`))
    .maybeSingle();
  const target = (profile as { id: string } | null)?.id;
  if (!target) return { ok: false, error: "not_found" };
  if (target === user.id) return { ok: false, error: "self" };

  const { error } = await supabase.rpc("suspend_account", {
    target_profile: target,
    reason: stated,
    duration_days: durationDays ?? null,
  });
  if (error) {
    if (error.message.includes("cannot_suspend_self")) return { ok: false, error: "self" };
    if (error.message.includes("already_suspended")) return { ok: false, error: "already_suspended" };
    if (error.message.includes("admin_required") || error.message.includes("cannot_suspend_admin")) {
      return { ok: false, error: "admin_required" };
    }
    return { ok: false, error: "failed" };
  }
  revalidatePath("/admin");
  return { ok: true };
}

export async function updateTicket(
  ticketId: string,
  status: "open" | "in_progress" | "resolved",
  note?: string,
): Promise<AdminResult> {
  if (!(await canSupportStaff())) return { ok: false, error: "admin_required" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_support_ticket", {
    target_ticket: ticketId,
    new_status: status,
    note: note?.trim() || null,
  });
  if (error) {
    return {
      ok: false,
      error: error.message.includes("admin_required")
        ? "admin_required"
        : error.message.includes("not_found")
          ? "not_found"
          : "failed",
    };
  }
  revalidatePath("/admin");
  return { ok: true };
}

export async function reactivateAccount(
  profileId: string,
  reason: string,
): Promise<AdminResult> {
  const stated = cleanReason(reason);
  if (!stated) return { ok: false, error: "reason_required" };
  if (!(await canModerateStaff())) return { ok: false, error: "admin_required" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("reactivate_account", {
    target_profile: profileId,
    reason: stated,
  });
  if (error) {
    const known: AdminError[] = ["not_suspended", "admin_required", "auth_required", "reason_required"];
    const hit = known.find((k) => error.message.includes(k));
    return { ok: false, error: hit ?? "failed" };
  }
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Grant or revoke platform administrative / scoped staff privileges through the
 * audited `manage_platform_role` SQL definer (requires active AAL2 super/admin).
 */
export async function togglePlatformRole(
  targetProfileId: string,
  role: PlatformRoleName,
  grant: boolean,
  reason?: string,
): Promise<AdminResult> {
  if (!(await verificationQueries.isPlatformAdmin())) return { ok: false, error: "admin_required" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  if (!grant && targetProfileId === user.id && (role === "admin" || role === "super_admin")) {
    return { ok: false, error: "self" };
  }

  const { error } = await supabase.rpc("manage_platform_role", {
    target_profile: targetProfileId,
    role_name: role,
    grant_role: grant,
    reason: reason?.trim() || null,
  });
  if (error) {
    if (error.message.includes("cannot_revoke_own_admin")) return { ok: false, error: "self" };
    if (error.message.includes("admin_required")) return { ok: false, error: "admin_required" };
    return { ok: false, error: "failed" };
  }

  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Staff veterinary dossier attestation (`vet_attested_at` + audit log entry).
 */
export async function attestAnimalRecordAction(
  creatureId: string,
  note?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await canReviewVerificationsStaff())) return { ok: false, error: "admin_required" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("attest_animal_record", {
    target_creature: creatureId,
    note: note?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin");
  revalidatePath("/c/[slug]", "page");
  return { ok: true };
}

export type OrderAuditEvent = {
  createdAt: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  actor: string | null;
};

/**
 * Historical order event timeline calling the Postgres RPC admin_order_events.
 */
export async function getOrderAuditEvents(orderId: string): Promise<OrderAuditEvent[]> {
  if (!(await canAdjudicateFinanceStaff())) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_order_events", { target_order: orderId });
  if (error || !data) return [];
  return (data as { created_at: string; from_status: string | null; to_status: string | null; note: string | null; actor: string | null }[]).map((r) => ({
    createdAt: r.created_at,
    fromStatus: r.from_status,
    toStatus: r.to_status,
    note: r.note,
    actor: r.actor,
  }));
}
