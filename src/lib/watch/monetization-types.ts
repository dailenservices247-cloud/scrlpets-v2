export type CreatorMonetizationSettings = {
  profileId: string;
  tipsEnabled: boolean;
  watchAdsShareEnabled: boolean;
  merchShelfEnabled: boolean;
  affiliateFtcAgreed: boolean;
  defaultAffiliateDisclosure: string | null;
};

export type CreatorMonetizationSummary = {
  settings: CreatorMonetizationSettings;
  canReceivePayouts: boolean;
  totalVideoViews: number;
  totalTipsCount: number;
  totalTipsNetCents: number;
  hostedPromoImpressions: number;
  hostedPromoClicks: number;
};

export type CreatorShelfProduct = {
  id: string;
  title: string;
  priceCents: number;
  currency: string;
  mediaUrl: string | null;
  listingKind: string | null;
  category: string | null;
  externalUrl: string | null;
};

export type WatchSponsoredPromo = {
  id: string;
  headline: string;
  caption: string;
  category: string;
  ctaText: string;
  destinationUrl: string;
  mediaUrl: string | null;
};
