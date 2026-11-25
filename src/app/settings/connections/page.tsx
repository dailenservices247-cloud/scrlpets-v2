import Link from "next/link";
import { Globe, Share2, ShieldCheck } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { StatusBadge } from "@/components/primitives/StatusBadge";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Connected Accounts & Social | Scrlpets",
  description: "Inspect linked sign-in providers and cross-platform social sharing channels.",
};

const SOCIAL_CHANNELS = [
  {
    id: "youtube",
    name: "YouTube",
    mode: "Embed Import & Web Share Active",
    oauthNote: "Direct OAuth video publishing queued for Wave 3.",
    ready: true,
  },
  {
    id: "facebook",
    name: "Facebook",
    mode: "Reels/Video Embed & Web Share Active",
    oauthNote: "Meta Pages API publishing queued for Wave 3 (App Review).",
    ready: true,
  },
  {
    id: "instagram",
    name: "Instagram",
    mode: "Reels/Post Embed & Share Sheet Active",
    oauthNote: "Instagram Business API publishing queued for Wave 3.",
    ready: true,
  },
  {
    id: "tiktok",
    name: "TikTok",
    mode: "Video Embed & OS Share Sheet Active",
    oauthNote: "TikTok Content Posting API queued for Wave 3.",
    ready: true,
  },
] as const;

export default async function ConnectionsSettingsPage() {
  await getSessionUser();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const identities = user?.identities ?? [];
  const providers = new Set(identities.map((i) => i.provider));

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Account Center"
          title="Connected Accounts & Social"
          subtitle="Review linked sign-in providers and cross-platform video & share integrations."
          backHref="/settings"
          backLabel="Settings"
        />

        <div className="space-y-6 pb-8">
          <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="connected-auth-providers">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4.5 text-brand-link" aria-hidden />
              <h2 className="text-ui font-semibold text-foreground">Sign-In Providers</h2>
            </div>
            <p className="mt-1 text-meta text-muted-foreground">
              Identity providers attached to your Scrlpets account ({user?.email ?? "Signed in"}).
            </p>

            <div className="mt-4 divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40">
              {[
                { key: "email", label: "Email & Password / One-Time Code" },
                { key: "google", label: "Google Account (OAuth)" },
                { key: "apple", label: "Apple ID (Sign in with Apple)" },
              ].map((item) => {
                const connected = providers.has(item.key);
                return (
                  <div key={item.key} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <span className="text-meta font-medium text-foreground">{item.label}</span>
                    <StatusBadge tone={connected ? "spine" : "neutral"}>
                      {connected ? "Connected" : "Not linked"}
                    </StatusBadge>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="connected-social-channels">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Share2 className="size-4.5 text-brand-link" aria-hidden />
                <h2 className="text-ui font-semibold text-foreground">
                  Cross-Platform Publishing &amp; Embeds
                </h2>
              </div>
              <StatusBadge tone="amber">OAuth Sync · Wave 3</StatusBadge>
            </div>
            <p className="mt-1 text-meta text-muted-foreground">
              Import videos from external platforms into Scrlpets feeds today, and share out via
              1-tap share actions. Direct multi-account OAuth auto-posting rolls out next.
            </p>

            <div className="mt-4 divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40">
              {SOCIAL_CHANNELS.map((ch) => (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="text-meta font-semibold text-foreground">{ch.name}</span>
                    </div>
                    <p className="mt-0.5 text-micro text-muted-foreground">{ch.mode}</p>
                    <p className="text-micro text-muted-foreground/80">{ch.oauthNote}</p>
                  </div>
                  <StatusBadge tone={ch.ready ? "spine" : "neutral"}>Share &amp; Embed</StatusBadge>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                href="/compose?mode=post"
                className="inline-flex min-h-10 items-center rounded-xl border border-primary/40 bg-primary/15 px-3.5 text-meta font-semibold text-brand-link transition hover:bg-primary/25"
              >
                Import Video Link in Composer →
              </Link>
            </div>
          </section>
        </div>
      </div>
    </AppPage>
  );
}
