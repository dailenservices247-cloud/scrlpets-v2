import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin
  : "";
// Realtime (DM delivery) runs over a websocket to the same Supabase host.
const supabaseWsOrigin = supabaseOrigin.replace(/^https:/, "wss:");
// Fall back to the wildcard only when the env var is missing at build time,
// so a mis-provisioned build degrades instead of losing Supabase entirely.
const supabaseSources = supabaseOrigin
  ? `${supabaseOrigin} ${supabaseWsOrigin}`
  : "https://*.supabase.co wss://*.supabase.co";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  // challenges.cloudflare.com is Turnstile. Listed here even while
  // NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset, deliberately: nothing loads from
  // it without a key, and shipping the CSP change in a LATER deploy than the
  // widget would mean the day the key is added is the day CSP blocks the script
  // and every sign-in fails with no token.
  "script-src 'self' 'unsafe-inline' https://us.i.posthog.com https://*.posthog.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "img-src 'self' data: blob: https:",
  // Without media-src, <video> falls back to default-src 'self' and refuses
  // Supabase/Cloudflare-hosted video and the composer's blob: preview.
  `media-src 'self' blob: ${supabaseOrigin || "https://*.supabase.co"} https://*.cloudflarestream.com https://*.videodelivery.net`,
  "font-src 'self' data:",
  `connect-src 'self' data: ${supabaseSources} https://*.sentry.io https://us.i.posthog.com https://*.posthog.com https://challenges.cloudflare.com https://*.cloudflare.com https://*.cloudflareinsights.com`,
  // Turnstile renders its challenge in an iframe, so script-src alone is not
  // enough — a missing frame-src is a widget that mounts and never completes.
  // We also permit trusted video platforms (YouTube, Instagram, Facebook, TikTok, Twitch) for embeds.
  "frame-src https://accounts.google.com https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com https://www.instagram.com https://www.facebook.com https://web.facebook.com https://www.tiktok.com https://player.twitch.tv",
  // The policy had no way to report what it refused, which is how a missing
  // media-src went unnoticed for months. report-uri only: Chrome ignores it
  // whenever report-to is also present, and report-to was never observed
  // delivering (see tests/unit/csp-reporting.test.ts). Add report-to the day
  // it is seen working on an HTTPS origin.
  "report-uri /api/csp-report",
  "upgrade-insecure-requests",
]
  .join("; ")
  .replace(/\s+/g, " ")
  .trim();

const securityHeaders = [
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  ...(process.env.NODE_ENV === "production"
    ? [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co" },
      { protocol: "https", hostname: "**.scrlpets.com" },
    ],
  },
  // The doorway rule (visual system spec §5). Without this flag React's
  // <ViewTransition> is inert, so tapping a tile cuts to the destination
  // instead of the tapped media growing into it. Browsers without View
  // Transitions support simply navigate, which is today's behaviour.
  experimental: { viewTransition: true },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
