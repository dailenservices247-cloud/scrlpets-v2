"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Video,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/primitives/StatusBadge";
import {
  disconnectSocialConnectionAction,
  saveWebhookConnectionAction,
  sendTestWebhookAction,
  syncYouTubeChannelAction,
} from "@/lib/syndication/connection-actions";
import type {
  OAuthProviderAvailability,
  SocialConnectionItem,
  SyndicationLogItem,
} from "@/lib/syndication/connection-types";

const OAUTH_CARDS = [
  {
    platform: "youtube" as const,
    name: "YouTube",
    description: "Sync long videos & Shorts to Watch Hub, or link Google OAuth for channel publishing.",
  },
  {
    platform: "facebook" as const,
    name: "Facebook Pages",
    description: "Embed Reels & posts seamlessly, or connect Meta OAuth for direct page syndication.",
  },
  {
    platform: "instagram" as const,
    name: "Instagram",
    description: "Import Reels & carousel links, or attach Instagram Professional via Meta OAuth.",
  },
  {
    platform: "tiktok" as const,
    name: "TikTok",
    description: "Share TikTok clips directly to Scrlpets feeds or connect TikTok Content Posting.",
  },
];

export function ConnectionsClient({
  email,
  connectedProviders,
  connections: initialConnections,
  logs,
  oauthAvailability,
  connectedParam,
  oauthErrorParam,
}: {
  email: string | null;
  connectedProviders: string[];
  connections: SocialConnectionItem[];
  logs: SyndicationLogItem[];
  oauthAvailability: OAuthProviderAvailability;
  connectedParam?: string | null;
  oauthErrorParam?: string | null;
}) {
  const router = useRouter();
  const [connections, setConnections] = useState<SocialConnectionItem[]>(initialConnections);
  const [ytSource, setYtSource] = useState(
    initialConnections.find((c) => c.platform === "youtube")?.channelRssUrl ?? "",
  );
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookLabel, setWebhookLabel] = useState("Automation Bridge");
  const [autoSyndicate, setAutoSyndicate] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const providerSet = new Set(connectedProviders);

  const handleYouTubeSync = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytSource.trim()) return;
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const res = await syncYouTubeChannelAction({ sourceInput: ytSource.trim() });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNotice(
        `Synced ${res.channelLabel}: imported ${res.importedCount} new video${res.importedCount === 1 ? "" : "s"} (${res.skippedDuplicates} already present).`,
      );
      router.refresh();
    });
  };

  const handleSaveWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim()) return;
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const res = await saveWebhookConnectionAction({
        webhookUrl: webhookUrl.trim(),
        handle: webhookLabel.trim() || null,
        autoSyndicate,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setWebhookUrl("");
      setNotice("Outbound webhook bridge saved cleanly. New posts can now syndicate automatically.");
      router.refresh();
    });
  };

  const handleTestWebhook = () => {
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const res = await sendTestWebhookAction();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNotice(res.message);
      router.refresh();
    });
  };

  const handleDisconnect = (connectionId: string) => {
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const res = await disconnectSocialConnectionAction(connectionId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setConnections((prev) => prev.filter((c) => c.id !== connectionId));
      setNotice("Connection removed.");
      router.refresh();
    });
  };

  return (
    <div className="space-y-6 pb-8" data-testid="connections-hub">
      {connectedParam && (
        <div
          className="rounded-2xl border border-secondary/45 bg-secondary/20 px-4 py-3 text-xs text-brand-spine"
          role="status"
        >
          Connected <strong>{connectedParam}</strong> account via OAuth.
        </div>
      )}

      {oauthErrorParam && (
        <div
          className="rounded-2xl border border-amber-700/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
          role="alert"
        >
          {oauthErrorParam === "provider_not_configured"
            ? "Direct OAuth credentials for this platform are not yet configured in environment keys. Public YouTube channel sync and Webhook Bridge are active right now."
            : `OAuth error: ${oauthErrorParam}`}
        </div>
      )}

      {notice && (
        <div
          className="flex items-center gap-2 rounded-2xl border border-secondary/45 bg-secondary/20 px-4 py-3 text-xs text-brand-spine"
          role="status"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          className="rounded-2xl border border-amber-700/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* Sign-In Providers */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="connected-auth-providers">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4.5 text-brand-link" aria-hidden />
          <h2 className="text-ui font-semibold text-foreground">Sign-In Providers</h2>
        </div>
        <p className="mt-1 text-meta text-muted-foreground">
          Identity providers attached to your Scrlpets account ({email ?? "Signed in"}).
        </p>

        <div className="mt-4 divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40">
          {[
            { key: "email", label: "Email & Password / One-Time Code" },
            { key: "google", label: "Google Account (OAuth)" },
            { key: "apple", label: "Apple ID (Sign in with Apple)" },
          ].map((item) => {
            const connected = providerSet.has(item.key);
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

      {/* YouTube 1-Click Channel & Video Importer */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5 space-y-3" data-testid="youtube-sync-form">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Video className="size-4.5 text-brand-link" aria-hidden />
            <h2 className="text-ui font-semibold text-foreground">YouTube Channel &amp; Video Sync</h2>
          </div>
          <StatusBadge tone="spine">No API Key Needed</StatusBadge>
        </div>
        <p className="text-xs text-muted-foreground">
          Paste any YouTube Channel ID (<code className="font-mono">UC...</code>), channel URL, Atom feed, or specific video/Shorts URL to import &amp; deduplicate videos into Watch Hub.
        </p>
        <form onSubmit={handleYouTubeSync} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={ytSource}
            onChange={(e) => setYtSource(e.target.value)}
            placeholder="UC... channel ID, https://youtube.com/channel/..., or video URL"
            data-testid="youtube-source-input"
            className="min-h-10 flex-1 rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground"
          />
          <Button
            type="submit"
            variant="default"
            size="sm"
            disabled={isPending || !ytSource.trim()}
            data-testid="youtube-sync-submit"
            className="gap-1.5"
          >
            <RefreshCw className="size-3.5" aria-hidden />
            {isPending ? "Syncing..." : "Import Videos"}
          </Button>
        </form>
      </section>

      {/* Social OAuth Connectors */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="connected-social-channels">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Share2 className="size-4.5 text-brand-link" aria-hidden />
            <h2 className="text-ui font-semibold text-foreground">
              Cross-Platform Publishing &amp; OAuth
            </h2>
          </div>
          <StatusBadge tone="spine">Embeds + Webhook Live</StatusBadge>
        </div>
        <p className="mt-1 text-meta text-muted-foreground">
          Connect external creator accounts via OAuth 2.0 (when app keys are enabled) alongside always-on video embeds and web share.
        </p>

        <div className="mt-4 divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40">
          {OAUTH_CARDS.map((ch) => {
            const linked = connections.find((c) => c.platform === ch.platform);
            const oauthReady = oauthAvailability[ch.platform];

            return (
              <div
                key={ch.platform}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="text-meta font-semibold text-foreground">{ch.name}</span>
                    {linked && (
                      <StatusBadge tone="spine">
                        {linked.accountHandle ?? "Connected"}
                      </StatusBadge>
                    )}
                  </div>
                  <p className="mt-0.5 text-micro text-muted-foreground">{ch.description}</p>
                </div>

                <div className="flex items-center gap-2">
                  {linked ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleDisconnect(linked.id)}
                    >
                      <Trash2 className="mr-1 size-3.5" aria-hidden />
                      Disconnect
                    </Button>
                  ) : oauthReady ? (
                    <Link
                      href={`/api/oauth/${ch.platform}/start`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90"
                    >
                      Connect OAuth
                      <ExternalLink className="size-3" aria-hidden />
                    </Link>
                  ) : (
                    <StatusBadge tone="neutral">Share &amp; Embed Ready</StatusBadge>
                  )}
                </div>
              </div>
            );
          })}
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

      {/* Universal Outbound Webhook Bridge */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5 space-y-3" data-testid="webhook-connection-form">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Webhook className="size-4.5 text-brand-link" aria-hidden />
            <h2 className="text-ui font-semibold text-foreground">
              Universal Outbound Webhook Bridge
            </h2>
          </div>
          <StatusBadge tone="spine">Zapier · Make · n8n · Buffer</StatusBadge>
        </div>
        <p className="text-xs text-muted-foreground">
          Automatically forward new Scrlpets posts, reels, and Watch broadcasts via signed HTTPS webhook to your cross-posting pipeline.
        </p>

        <form onSubmit={handleSaveWebhook} className="space-y-2.5">
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={webhookLabel}
              onChange={(e) => setWebhookLabel(e.target.value)}
              placeholder="Label (e.g. Zapier Feed)"
              className="min-h-10 rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground"
            />
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.zapier.com/..."
              data-testid="webhook-url-input"
              className="min-h-10 rounded-xl border border-input bg-background px-3 py-2 text-xs text-foreground sm:col-span-2"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={autoSyndicate}
              onChange={(e) => setAutoSyndicate(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span>Auto-syndicate when I publish from Composer</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={isPending || !webhookUrl.trim()}
              data-testid="save-webhook-btn"
            >
              Save Webhook Bridge
            </Button>
            {connections.some((c) => c.platform === "webhook") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={handleTestWebhook}
                data-testid="test-webhook-btn"
                className="gap-1.5"
              >
                <Send className="size-3.5" aria-hidden />
                Send Test Ping
              </Button>
            )}
          </div>
        </form>

        {connections.filter((c) => c.platform === "webhook").length > 0 && (
          <ul className="divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40 text-xs">
            {connections
              .filter((c) => c.platform === "webhook")
              .map((conn) => (
                <li
                  key={conn.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {conn.accountHandle ?? "Outbound Webhook"}
                    </p>
                    <p className="text-micro text-muted-foreground">
                      URL protected server-side · {conn.autoSyndicate ? "Auto-syndicate on" : "Manual only"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPending}
                    onClick={() => handleDisconnect(conn.id)}
                  >
                    Remove
                  </Button>
                </li>
              ))}
          </ul>
        )}
      </section>

      {/* Recent Syndication Logs */}
      {logs.length > 0 && (
        <section className="premium-panel rounded-2xl p-4 sm:p-5 space-y-2.5" data-testid="syndication-logs">
          <h2 className="text-ui font-semibold text-foreground">Recent Syndication Delivery Log</h2>
          <ul className="divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40 text-xs">
            {logs.map((log) => (
              <li key={log.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium text-foreground capitalize">
                    {log.platform} · {log.status}
                  </p>
                  {log.detail && (
                    <p className="truncate text-micro text-muted-foreground">{log.detail}</p>
                  )}
                </div>
                <span className="shrink-0 font-mono text-micro text-muted-foreground">
                  {new Date(log.createdAt).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
