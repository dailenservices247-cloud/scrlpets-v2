import { sanitizeDestinationUrl } from "@/lib/security/safe-destination-url";

export type PromoStatus = "draft" | "pending_payment" | "active" | "paused" | "expired";
export type PromoPlacement = "feed" | "watch" | "both";
export type PromoTierKey = "starter" | "growth" | "pro" | "elite";

export type SponsoredCampaignData = {
  headline?: string;
  category?: string;
  ctaText?: string;
  destinationUrl?: string;
  caption?: string;
  actionLinkText?: string;
  budgetCents?: number;
  durationDays?: number;
  tier?: PromoTierKey;
  placement?: PromoPlacement;
};

export type ParsedSponsoredAd = {
  caption: string;
  headline: string;
  category: string;
  ctaText: string;
  destinationUrl: string;
  actionLinkText: string;
};

export type MyPromoCampaign = {
  id: string;
  authorId: string;
  brandId: string | null;
  mediaUrl: string | null;
  createdAt: string;
  ad: ParsedSponsoredAd;
  budgetCents: number;
  durationDays: number;
  tier: PromoTierKey;
  placement: PromoPlacement;
  status: PromoStatus;
  impressionsCount: number;
  clicksCount: number;
  endsAt: string | null;
  stripePaymentIntentId: string | null;
};

export function parseSponsoredContent(raw: string | null, fallbackId: string): ParsedSponsoredAd {
  const fallbackUrl = `/shop/product/${fallbackId}`;
  if (!raw) {
    return {
      caption: "",
      headline: "Featured Announcement",
      category: "SPONSORED",
      ctaText: "Learn more",
      destinationUrl: fallbackUrl,
      actionLinkText: "Learn more",
    };
  }

  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as SponsoredCampaignData;
      return {
        caption: parsed.caption || parsed.headline || "",
        headline: parsed.headline || "Featured Announcement",
        category: (parsed.category || "SPONSORED").toUpperCase(),
        ctaText: parsed.ctaText || "Learn more",
        destinationUrl: parsed.destinationUrl
          ? sanitizeDestinationUrl(parsed.destinationUrl, "/market")
          : fallbackUrl,
        actionLinkText: parsed.actionLinkText || parsed.ctaText || "Sign up",
      };
    } catch {
      // not JSON, fallback to plain string
    }
  }

  return {
    caption: raw,
    headline: raw,
    category: "SPONSORED",
    ctaText: "Shop now",
    destinationUrl: fallbackUrl,
    actionLinkText: "Learn more",
  };
}
