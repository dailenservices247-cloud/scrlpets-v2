import { createClient } from "@/lib/supabase/server";
import {
  parseSponsoredContent,
  type MyPromoCampaign,
  type PromoPlacement,
  type PromoStatus,
  type PromoTierKey,
} from "./types";

export type { MyPromoCampaign, PromoPlacement, PromoStatus, PromoTierKey } from "./types";

const VALID_STATUSES = new Set<PromoStatus>([
  "draft",
  "pending_payment",
  "active",
  "paused",
  "expired",
]);
const VALID_PLACEMENTS = new Set<PromoPlacement>(["feed", "watch", "both"]);
const VALID_TIERS = new Set<PromoTierKey>(["starter", "growth", "pro", "elite"]);

export async function listMyPromos(
  userId: string,
  managedBrandIds: string[] = [],
): Promise<MyPromoCampaign[]> {
  const supabase = await createClient();
  let query = supabase
    .from("promos")
    .select(
      "id, author_id, brand_id, title, media_url, created_at, status, tier, placement, budget_cents, duration_days, impressions_count, clicks_count, ends_at, stripe_payment_intent_id",
    )
    .order("created_at", { ascending: false });

  if (managedBrandIds.length > 0) {
    query = query.or(`author_id.eq.${userId},brand_id.in.(${managedBrandIds.join(",")})`);
  } else {
    query = query.eq("author_id", userId);
  }

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row) => {
    const raw = row as {
      id: string;
      author_id: string;
      brand_id: string | null;
      title: string | null;
      media_url: string | null;
      created_at: string;
      status: string | null;
      tier: string | null;
      placement: string | null;
      budget_cents: number | null;
      duration_days: number | null;
      impressions_count: number | null;
      clicks_count: number | null;
      ends_at: string | null;
      stripe_payment_intent_id: string | null;
    };
    const ad = parseSponsoredContent(raw.title, raw.id);
    const tier: PromoTierKey = VALID_TIERS.has(raw.tier as PromoTierKey)
      ? (raw.tier as PromoTierKey)
      : "starter";
    const placement: PromoPlacement = VALID_PLACEMENTS.has(raw.placement as PromoPlacement)
      ? (raw.placement as PromoPlacement)
      : "both";
    const status: PromoStatus = VALID_STATUSES.has(raw.status as PromoStatus)
      ? (raw.status as PromoStatus)
      : "draft";

    return {
      id: raw.id,
      authorId: raw.author_id,
      brandId: raw.brand_id,
      mediaUrl: raw.media_url,
      createdAt: raw.created_at,
      ad,
      budgetCents: raw.budget_cents ?? 1000,
      durationDays: raw.duration_days ?? 3,
      tier,
      placement,
      status,
      impressionsCount: raw.impressions_count ?? 0,
      clicksCount: raw.clicks_count ?? 0,
      endsAt: raw.ends_at,
      stripePaymentIntentId: raw.stripe_payment_intent_id,
    };
  });
}
