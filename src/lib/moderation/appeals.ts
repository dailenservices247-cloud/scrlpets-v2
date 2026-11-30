"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { getPlatformStaffAccess } from "@/lib/verification/queries";

export type AppealKind = "suspension" | "content_removal" | "dmca";

export type ModerationAppealRow = {
  id: string;
  appellantId: string;
  appellantUsername: string | null;
  appealKind: AppealKind;
  targetId: string | null;
  reason: string;
  status: "pending" | "upheld" | "denied";
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export async function submitModerationAppeal(input: {
  kind: AppealKind;
  targetId?: string | null;
  reason: string;
}): Promise<{ ok: true; appealId: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const clean = input.reason.trim();
  if (clean.length < 8 || clean.length > 2000) {
    return { ok: false, error: "invalid_appeal_reason" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_moderation_appeal", {
    kind: input.kind,
    appeal_target: input.targetId ?? null,
    appeal_reason: clean,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/support");
  revalidatePath("/admin");
  return { ok: true, appealId: String(data) };
}

export async function resolveModerationAppeal(
  appealId: string,
  outcome: "upheld" | "denied",
  notes?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await getPlatformStaffAccess();
  if (!access.canModerate) return { ok: false, error: "admin_required" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_moderation_appeal", {
    target_appeal: appealId,
    outcome,
    notes: notes?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  revalidatePath("/support");
  return { ok: true };
}

export async function getMyModerationAppeals(): Promise<ModerationAppealRow[]> {
  const user = await getSessionUser();
  if (!user) return [];

  const supabase = await createClient();
  const { data } = await supabase
    .from("moderation_appeals")
    .select("id,appellant_id,appeal_kind,target_id,reason,status,review_notes,reviewed_at,created_at")
    .eq("appellant_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  return ((data ?? []) as {
    id: string;
    appellant_id: string;
    appeal_kind: AppealKind;
    target_id: string | null;
    reason: string;
    status: "pending" | "upheld" | "denied";
    review_notes: string | null;
    reviewed_at: string | null;
    created_at: string;
  }[]).map((r) => ({
    id: r.id,
    appellantId: r.appellant_id,
    appellantUsername: null,
    appealKind: r.appeal_kind,
    targetId: r.target_id,
    reason: r.reason,
    status: r.status,
    reviewNotes: r.review_notes,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  }));
}

export async function getPendingModerationAppeals(): Promise<ModerationAppealRow[]> {
  const access = await getPlatformStaffAccess();
  if (!access.canModerate) return [];

  const supabase = await createClient();
  const { data } = await supabase
    .from("moderation_appeals")
    .select("id,appellant_id,appeal_kind,target_id,reason,status,review_notes,reviewed_at,created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(100);

  const rows = (data ?? []) as {
    id: string;
    appellant_id: string;
    appeal_kind: AppealKind;
    target_id: string | null;
    reason: string;
    status: "pending" | "upheld" | "denied";
    review_notes: string | null;
    reviewed_at: string | null;
    created_at: string;
  }[];

  const uniqueIds = [...new Set(rows.map((r) => r.appellant_id))];
  const names = new Map<string, string>();
  if (uniqueIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id,username")
      .in("id", uniqueIds);
    for (const p of (profiles ?? []) as { id: string; username: string }[]) {
      names.set(p.id, p.username);
    }
  }

  return rows.map((r) => ({
    id: r.id,
    appellantId: r.appellant_id,
    appellantUsername: names.get(r.appellant_id) ?? null,
    appealKind: r.appeal_kind,
    targetId: r.target_id,
    reason: r.reason,
    status: r.status,
    reviewNotes: r.review_notes,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  }));
}
