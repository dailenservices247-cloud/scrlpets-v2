import { createClient } from "@/lib/supabase/server";
import { parseSponsoredContent } from "@/lib/promotions/types";
import type {
  CreatorMonetizationSettings,
  CreatorMonetizationSummary,
  CreatorShelfProduct,
  WatchSponsoredPromo,
} from "./monetization-types";

function defaultSettings(profileId: string): CreatorMonetizationSettings {
  return {
    profileId,
    tipsEnabled: false,
    watchAdsShareEnabled: false,
    merchShelfEnabled: true,
    affiliateFtcAgreed: false,
    defaultAffiliateDisclosure: null,
  };
}

export async function getCreatorMonetizationSettings(
  profileId: string,
): Promise<CreatorMonetizationSettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("creator_monetization_settings")
    .select(
      "profile_id,tips_enabled,watch_ads_share_enabled,merch_shelf_enabled,affiliate_ftc_agreed_at,default_affiliate_disclosure",
    )
    .eq("profile_id", profileId)
    .maybeSingle();

  if (!data) return defaultSettings(profileId);

  const row = data as {
    profile_id: string;
    tips_enabled: boolean;
    watch_ads_share_enabled: boolean;
    merch_shelf_enabled: boolean;
    affiliate_ftc_agreed_at: string | null;
    default_affiliate_disclosure: string | null;
  };

  return {
    profileId: row.profile_id,
    tipsEnabled: row.tips_enabled,
    watchAdsShareEnabled: row.watch_ads_share_enabled,
    merchShelfEnabled: row.merch_shelf_enabled,
    affiliateFtcAgreed: Boolean(row.affiliate_ftc_agreed_at),
    defaultAffiliateDisclosure: row.default_affiliate_disclosure,
  };
}

export async function getCreatorMonetizationSummary(
  userId: string,
): Promise<CreatorMonetizationSummary> {
  const supabase = await createClient();

  const [settings, payoutRes, postsRes, tipsRes, eventsRes] = await Promise.all([
    getCreatorMonetizationSettings(userId),
    supabase.rpc("can_receive_payouts", { target_profile: userId }),
    supabase
      .from("posts")
      .select("view_count")
      .eq("author_id", userId)
      .in("content_type", ["reel", "long_video"])
      .is("deleted_at", null),
    supabase
      .from("creator_tips")
      .select("creator_net_cents,status")
      .eq("recipient_id", userId)
      .in("status", ["succeeded", "transferred"]),
    supabase
      .from("promo_events")
      .select("event_type")
      .eq("host_creator_id", userId),
  ]);

  const totalVideoViews = ((postsRes.data ?? []) as { view_count: number | null }[]).reduce(
    (sum, r) => sum + Number(r.view_count ?? 0),
    0,
  );
  const tipsRows = (tipsRes.data ?? []) as { creator_net_cents: number }[];
  const totalTipsCount = tipsRows.length;
  const totalTipsNetCents = tipsRows.reduce((sum, r) => sum + Number(r.creator_net_cents ?? 0), 0);

  const eventRows = (eventsRes.data ?? []) as { event_type: string }[];
  let hostedPromoImpressions = 0;
  let hostedPromoClicks = 0;
  for (const ev of eventRows) {
    if (ev.event_type === "impression") hostedPromoImpressions += 1;
    else if (ev.event_type === "click") hostedPromoClicks += 1;
  }

  return {
    settings,
    canReceivePayouts: payoutRes.data === true,
    totalVideoViews,
    totalTipsCount,
    totalTipsNetCents,
    hostedPromoImpressions,
    hostedPromoClicks,
  };
}

export async function getCreatorWatchMonetizationData(creatorId: string): Promise<{
  settings: CreatorMonetizationSettings;
  canReceivePayouts: boolean;
  shelfProducts: CreatorShelfProduct[];
  sponsoredPromo: WatchSponsoredPromo | null;
}> {
  const supabase = await createClient();

  const [settings, payoutRes, shelfRes] = await Promise.all([
    getCreatorMonetizationSettings(creatorId),
    supabase.rpc("can_receive_payouts", { target_profile: creatorId }),
    supabase
      .from("listings")
      .select("id,title,price_cents,currency,media_url,listing_kind,category,external_url")
      .eq("seller_id", creatorId)
      .eq("availability", "available")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(4),
  ]);

  const shelfProducts: CreatorShelfProduct[] = settings.merchShelfEnabled
    ? ((shelfRes.data ?? []) as {
        id: string;
        title: string;
        price_cents: number;
        currency: string | null;
        media_url: string | null;
        listing_kind: string | null;
        category: string | null;
        external_url: string | null;
      }[]).map((row) => ({
        id: row.id,
        title: row.title,
        priceCents: row.price_cents,
        currency: row.currency ?? "usd",
        mediaUrl: row.media_url,
        listingKind: row.listing_kind,
        category: row.category,
        externalUrl: row.external_url,
      }))
    : [];

  let sponsoredPromo: WatchSponsoredPromo | null = null;
  if (settings.watchAdsShareEnabled) {
    const { data: promoRows } = await supabase
      .from("promos")
      .select("id,title,media_url,placement,status,ends_at")
      .eq("status", "active")
      .in("placement", ["watch", "both"])
      .order("created_at", { ascending: false })
      .limit(1);

    const promo = (promoRows ?? [])[0] as
      | { id: string; title: string | null; media_url: string | null }
      | undefined;
    if (promo) {
      const ad = parseSponsoredContent(promo.title, promo.id);
      sponsoredPromo = {
        id: promo.id,
        headline: ad.headline,
        caption: ad.caption,
        category: ad.category,
        ctaText: ad.ctaText,
        destinationUrl: ad.destinationUrl,
        mediaUrl: promo.media_url,
      };
    }
  }

  return {
    settings,
    canReceivePayouts: payoutRes.data === true,
    shelfProducts,
    sponsoredPromo,
  };
}
