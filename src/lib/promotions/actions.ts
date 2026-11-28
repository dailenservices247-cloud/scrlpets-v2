"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { isPaymentsEnabled } from "@/lib/orders/queries";
import { createCheckoutSession, isStripeConfigured } from "@/lib/payments/stripe";
import { screenMessage } from "@/lib/moderation/shield";
import {
  parseSponsoredContent,
  type PromoPlacement,
  type PromoTierKey,
} from "./types";

export type CampaignInput = {
  promoId?: string | null;
  brandId?: string | null;
  caption: string;
  headline: string;
  category: string;
  ctaText: string;
  destinationUrl: string;
  mediaUrl: string;
  actionLinkText?: string;
  tier: PromoTierKey;
  placement?: PromoPlacement;
};

const TIER_SPEC: Record<PromoTierKey, { budgetCents: number; durationDays: number }> = {
  starter: { budgetCents: 1000, durationDays: 3 },
  growth: { budgetCents: 2500, durationDays: 7 },
  pro: { budgetCents: 5000, durationDays: 14 },
  elite: { budgetCents: 10000, durationDays: 30 },
};

function validateCampaignInput(input: CampaignInput): string | null {
  if (!input.headline.trim()) return "Headline is required.";
  const dest = input.destinationUrl.trim();
  if (!dest) return "Destination link is required.";
  if (
    !dest.startsWith("/") &&
    !dest.startsWith("https://") &&
    !dest.startsWith("http://")
  ) {
    return "Destination URL must start with https:// or a relative / path.";
  }
  return null;
}

export async function savePromoDraftAction(input: CampaignInput): Promise<{
  ok: boolean;
  error?: string;
  promoId?: string;
}> {
  const user = await getSessionUser();
  if (!user) {
    return { ok: false, error: "Authentication required to create promotions." };
  }

  const invalid = validateCampaignInput(input);
  if (invalid) return { ok: false, error: invalid };

  const verdict = await screenMessage(
    `${input.headline}\n${input.caption}\n${input.ctaText}`,
  );
  if (!verdict.allowed) {
    return {
      ok: false,
      error: verdict.warningMessage ?? "Campaign copy blocked by moderation shield.",
    };
  }

  const spec = TIER_SPEC[input.tier] ?? TIER_SPEC.starter;
  const placement: PromoPlacement = input.placement ?? "both";

  const titlePayload = JSON.stringify({
    caption: input.caption.trim(),
    headline: input.headline.trim(),
    category: (input.category || "SPONSORED").toUpperCase().trim(),
    ctaText: input.ctaText.trim() || "Learn more",
    destinationUrl: input.destinationUrl.trim(),
    actionLinkText: input.actionLinkText?.trim() || input.ctaText.trim() || "Learn more",
    tier: input.tier,
    placement,
    budgetCents: spec.budgetCents,
    durationDays: spec.durationDays,
    brandId: input.brandId ?? null,
  });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("upsert_promo_draft", {
    target_promo: input.promoId ?? null,
    target_brand: input.brandId || null,
    title_json: titlePayload,
    media: input.mediaUrl.trim() || null,
    tier_key: input.tier,
    placement_mode: placement,
  });

  if (error || !data) {
    return { ok: false, error: error?.message || "Failed to save campaign draft." };
  }

  revalidatePath("/brand-os");
  revalidatePath("/");

  return { ok: true, promoId: data as string };
}

export async function createSponsoredCampaignAction(input: CampaignInput): Promise<{
  ok: boolean;
  error?: string;
  promoId?: string;
}> {
  return savePromoDraftAction(input);
}

export async function togglePromoStatusAction(
  promoId: string,
  nextStatus: "active" | "paused",
): Promise<{ ok: true; promoId: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_promo_campaign_status", {
    target_promo: promoId,
    next_status: nextStatus,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? "unable_to_update_campaign" };
  }

  revalidatePath("/brand-os");
  revalidatePath("/");
  revalidatePath("/watch");
  return { ok: true, promoId: data as string };
}

export async function startPromoCheckoutAction(
  promoId: string,
): Promise<{ ok: true; checkoutUrl: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };
  if (!(await isPaymentsEnabled())) return { ok: false, error: "payments_disabled" };
  if (!isStripeConfigured()) return { ok: false, error: "not_configured" };

  const supabase = await createClient();
  const { data: promoRow, error: readErr } = await supabase
    .from("promos")
    .select("id,title,tier,budget_cents,status,stripe_payment_intent_id")
    .eq("id", promoId)
    .maybeSingle();

  if (readErr || !promoRow) return { ok: false, error: "not_found" };
  const row = promoRow as {
    id: string;
    title: string | null;
    tier: string;
    budget_cents: number;
    status: string;
    stripe_payment_intent_id: string | null;
  };
  if (row.stripe_payment_intent_id) return { ok: false, error: "already_paid" };

  const { error: statusErr } = await supabase.rpc("set_promo_campaign_status", {
    target_promo: promoId,
    next_status: "pending_payment",
  });
  if (statusErr) return { ok: false, error: statusErr.message };

  const parsed = parseSponsoredContent(row.title, row.id);
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  const session = await createCheckoutSession({
    mode: "payment",
    amountCents: row.budget_cents,
    currency: "usd",
    productName: `Sponsored Campaign · ${parsed.headline}`,
    productDescription: `${row.tier.toUpperCase()} placement campaign`,
    successUrl: `${base}/brand-os?tab=promotions&promo_paid=1`,
    cancelUrl: `${base}/brand-os?tab=promotions&promo_cancelled=1`,
    customerEmail: user.email ?? null,
    clientReferenceId: promoId,
    metadata: {
      promo_id: promoId,
      author_id: user.id,
    },
  });

  if (!session.ok) return { ok: false, error: session.reason };
  return { ok: true, checkoutUrl: session.data.url };
}

export async function recordPromoInteractionAction(
  promoId: string,
  interaction: "impression" | "click",
  hostPostId?: string | null,
): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.rpc("record_promo_interaction", {
      target_promo: promoId,
      interaction,
      host_post: hostPostId ?? null,
    });
  } catch {
    // Non-blocking ad telemetry
  }
}
