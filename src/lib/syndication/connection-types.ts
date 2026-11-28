import type { SocialOAuthPlatform } from "./oauth-providers";

export type SocialPlatformName = SocialOAuthPlatform | "webhook";

export type SocialConnectionItem = {
  id: string;
  brandId: string | null;
  platform: SocialPlatformName;
  accountHandle: string | null;
  externalAccountId: string | null;
  channelRssUrl: string | null;
  autoSyndicate: boolean;
  status: "connected" | "expired" | "revoked";
  lastSyncedAt: string | null;
};

export type SyndicationLogItem = {
  id: string;
  platform: string;
  status: "queued" | "sent" | "failed" | "skipped";
  detail: string | null;
  externalPostUrl: string | null;
  createdAt: string;
};

export type OAuthProviderAvailability = Record<SocialOAuthPlatform, boolean>;
