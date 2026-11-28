import { safeExternalFetch } from "@/lib/security/safe-external-fetch";

export type SocialOAuthPlatform = "youtube" | "facebook" | "instagram" | "tiktok";

export type OAuthTokenExchange = {
  accessToken: string;
  refreshToken: string | null;
  expiresAtIso: string | null;
  handle: string | null;
  externalAccountId: string | null;
};

type ProviderEnvConfig = {
  platform: SocialOAuthPlatform;
  label: string;
  clientId: string | null;
  clientSecret: string | null;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  scopes: string[];
};

export function isSocialOAuthPlatform(value: string): value is SocialOAuthPlatform {
  return value === "youtube" || value === "facebook" || value === "instagram" || value === "tiktok";
}

function getProviderConfig(platform: SocialOAuthPlatform): ProviderEnvConfig {
  if (platform === "youtube") {
    return {
      platform,
      label: "YouTube (Google)",
      clientId: process.env.YOUTUBE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? null,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? null,
      authorizeEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      scopes: ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload"],
    };
  }
  if (platform === "facebook" || platform === "instagram") {
    return {
      platform,
      label: platform === "facebook" ? "Facebook Pages (Meta)" : "Instagram Professional (Meta)",
      clientId: process.env.META_APP_ID ?? null,
      clientSecret: process.env.META_APP_SECRET ?? null,
      authorizeEndpoint: "https://www.facebook.com/v20.0/dialog/oauth",
      tokenEndpoint: "https://graph.facebook.com/v20.0/oauth/access_token",
      scopes:
        platform === "facebook"
          ? ["pages_show_list", "pages_manage_posts", "publish_video"]
          : ["instagram_basic", "instagram_content_publish"],
    };
  }
  return {
    platform,
    label: "TikTok",
    clientId: process.env.TIKTOK_CLIENT_KEY ?? null,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET ?? null,
    authorizeEndpoint: "https://www.tiktok.com/v2/auth/authorize/",
    tokenEndpoint: "https://open.tiktokapis.com/v2/oauth/token/",
    scopes: ["user.info.basic", "video.publish"],
  };
}

export function getOAuthProviderAvailability(): Record<SocialOAuthPlatform, boolean> {
  return {
    youtube: Boolean(
      (process.env.YOUTUBE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID) &&
        (process.env.YOUTUBE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET),
    ),
    facebook: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
    instagram: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
    tiktok: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
  };
}

export function buildOAuthAuthorizeUrl(
  platform: SocialOAuthPlatform,
  redirectUri: string,
  state: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const cfg = getProviderConfig(platform);
  if (!cfg.clientId || !cfg.clientSecret) {
    return { ok: false, error: "provider_not_configured" };
  }

  const url = new URL(cfg.authorizeEndpoint);
  if (platform === "tiktok") {
    url.searchParams.set("client_key", cfg.clientId);
    url.searchParams.set("scope", cfg.scopes.join(","));
  } else {
    url.searchParams.set("client_id", cfg.clientId);
    url.searchParams.set("scope", cfg.scopes.join(" "));
  }
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (platform === "youtube") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  return { ok: true, url: url.toString() };
}

export async function exchangeOAuthCode(
  platform: SocialOAuthPlatform,
  code: string,
  redirectUri: string,
): Promise<{ ok: true; token: OAuthTokenExchange } | { ok: false; error: string }> {
  const cfg = getProviderConfig(platform);
  if (!cfg.clientId || !cfg.clientSecret) {
    return { ok: false, error: "provider_not_configured" };
  }

  const params = new URLSearchParams();
  if (platform === "tiktok") {
    params.set("client_key", cfg.clientId);
    params.set("client_secret", cfg.clientSecret);
  } else {
    params.set("client_id", cfg.clientId);
    params.set("client_secret", cfg.clientSecret);
  }
  params.set("code", code);
  params.set("grant_type", "authorization_code");
  params.set("redirect_uri", redirectUri);

  const tokenRes = await safeExternalFetch(cfg.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: params.toString(),
  });
  if (!tokenRes.ok) {
    return { ok: false, error: tokenRes.error };
  }

  let tokenJson: Record<string, unknown>;
  try {
    tokenJson = JSON.parse(tokenRes.text) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Invalid token response from OAuth provider." };
  }

  const accessToken = typeof tokenJson.access_token === "string" ? tokenJson.access_token : null;
  if (!accessToken) {
    return { ok: false, error: "OAuth provider did not return an access token." };
  }
  const refreshToken = typeof tokenJson.refresh_token === "string" ? tokenJson.refresh_token : null;
  const expiresIn = typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : null;
  const expiresAtIso =
    expiresIn && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

  let handle: string | null = null;
  let externalAccountId: string | null =
    typeof tokenJson.open_id === "string" ? tokenJson.open_id : null;

  if (platform === "youtube") {
    const chRes = await safeExternalFetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } },
    );
    if (chRes.ok) {
      try {
        const ch = JSON.parse(chRes.text) as {
          items?: { id?: string; snippet?: { title?: string; customUrl?: string } }[];
        };
        const first = ch.items?.[0];
        if (first?.id) externalAccountId = first.id;
        handle = first?.snippet?.customUrl ?? first?.snippet?.title ?? null;
      } catch {}
    }
  } else if (platform === "facebook" || platform === "instagram") {
    const meRes = await safeExternalFetch(
      `https://graph.facebook.com/v20.0/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`,
      { headers: { Accept: "application/json" } },
    );
    if (meRes.ok) {
      try {
        const me = JSON.parse(meRes.text) as { id?: string; name?: string };
        externalAccountId = me.id ?? externalAccountId;
        handle = me.name ?? null;
      } catch {}
    }
  }

  return {
    ok: true,
    token: {
      accessToken,
      refreshToken,
      expiresAtIso,
      handle,
      externalAccountId,
    },
  };
}
