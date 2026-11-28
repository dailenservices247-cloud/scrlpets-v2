"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { isPaymentsEnabled } from "@/lib/orders/queries";
import { createCheckoutSession, isStripeConfigured } from "@/lib/payments/stripe";
import { screenMessage } from "@/lib/moderation/shield";

export async function recordVideoViewAction(postId: string): Promise<void> {
  if (!postId) return;
  try {
    const supabase = await createClient();
    await supabase.rpc("record_video_view", { target_post: postId });
  } catch {
    // Non-blocking telemetry
  }
}

export async function saveCreatorMonetizationSettingsAction(input: {
  tipsEnabled: boolean;
  watchAdsShareEnabled: boolean;
  merchShelfEnabled: boolean;
  affiliateFtcAgreed: boolean;
  defaultAffiliateDisclosure?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("upsert_creator_monetization_settings", {
    enable_tips: input.tipsEnabled,
    enable_watch_ads_share: input.watchAdsShareEnabled,
    enable_merch_shelf: input.merchShelfEnabled,
    agree_affiliate_ftc: input.affiliateFtcAgreed,
    disclosure: input.defaultAffiliateDisclosure?.trim() || null,
  });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/brand-os");
  revalidatePath("/watch");
  return { ok: true };
}

export async function startCreatorTipCheckoutAction(input: {
  recipientId: string;
  amountCents: number;
  message?: string | null;
  postId?: string | null;
  streamId?: string | null;
}): Promise<{ ok: true; checkoutUrl: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!(await isPaymentsEnabled())) return { ok: false, error: "payments_disabled" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const amountCents = Math.round(input.amountCents);
  if (!Number.isFinite(amountCents) || amountCents < 100 || amountCents > 50000) {
    return { ok: false, error: "Tip must be between $1 and $500." };
  }

  const trimmedMsg = input.message?.trim() || "";
  if (trimmedMsg) {
    const verdict = await screenMessage(trimmedMsg);
    if (!verdict.allowed) {
      return {
        ok: false,
        error: verdict.warningMessage ?? "Tip message blocked by moderation shield.",
      };
    }
  }

  const supabase = await createClient();
  const { data: tipId, error } = await supabase.rpc("create_creator_tip", {
    recipient: input.recipientId,
    tip_cents: amountCents,
    tip_message: trimmedMsg || null,
    target_post: input.postId ?? null,
    target_stream: input.streamId ?? null,
  });

  if (error || !tipId) {
    return { ok: false, error: error?.message ?? "unable_to_create_tip" };
  }

  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const returnPath = input.postId ? `/watch/${input.postId}` : "/watch";

  const session = await createCheckoutSession({
    mode: "payment",
    amountCents,
    currency: "usd",
    productName: "Scrlpets Creator Applause Tip",
    productDescription: "95% creator net / 5% platform fee",
    successUrl: `${base}${returnPath}?tipped=1`,
    cancelUrl: `${base}${returnPath}?tip_cancelled=1`,
    transferGroup: `tip_${tipId as string}`,
    customerEmail: user.email ?? null,
    clientReferenceId: tipId as string,
    metadata: {
      tip_id: tipId as string,
      recipient_id: input.recipientId,
      sender_id: user.id,
    },
  });

  if (!session.ok) return { ok: false, error: session.reason };
  return { ok: true, checkoutUrl: session.data.url };
}
