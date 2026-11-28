"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { BarChart3, CheckCircle2, DollarSign, Eye, MousePointerClick } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/shop/format";
import { saveCreatorMonetizationSettingsAction } from "@/lib/watch/monetization-actions";
import type { CreatorMonetizationSummary } from "@/lib/watch/monetization-types";

export function CreatorMonetizationPanel({
  summary,
}: {
  summary: CreatorMonetizationSummary;
}) {
  const [tipsEnabled, setTipsEnabled] = useState(summary.settings.tipsEnabled);
  const [watchAdsShareEnabled, setWatchAdsShareEnabled] = useState(
    summary.settings.watchAdsShareEnabled,
  );
  const [merchShelfEnabled, setMerchShelfEnabled] = useState(
    summary.settings.merchShelfEnabled,
  );
  const [affiliateFtcAgreed, setAffiliateFtcAgreed] = useState(
    summary.settings.affiliateFtcAgreed,
  );
  const [disclosure, setDisclosure] = useState(
    summary.settings.defaultAffiliateDisclosure ??
      "Links below may include partner or creator affiliate recommendations.",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setNotice(null);
    setError(null);
    startTransition(async () => {
      const res = await saveCreatorMonetizationSettingsAction({
        tipsEnabled,
        watchAdsShareEnabled,
        merchShelfEnabled,
        affiliateFtcAgreed,
        defaultAffiliateDisclosure: disclosure,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNotice("Creator monetization settings updated.");
    });
  }

  return (
    <section
      className="px-3 py-3"
      data-testid="creator-monetization-panel"
    >
      <div className="premium-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <p className="eyebrow">Creator Monetization</p>
            <h3 className="mt-1 text-lg font-semibold text-foreground">
              Video Views, Tips, Shop Shelf &amp; Watch Sponsorships
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Earn from pet videos via creator applause tips (95% creator net / 5% platform fee),
              hosted Watch sponsor impressions, and linked product shelves.
            </p>
          </div>
          <Link
            href="/settings/payouts"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-semibold text-brand-link hover:bg-muted"
          >
            {summary.canReceivePayouts ? (
              <>
                <CheckCircle2 className="size-3.5 text-brand-spine" aria-hidden />
                <span>Stripe Payouts Ready</span>
              </>
            ) : (
              <span>Connect Stripe Payouts</span>
            )}
          </Link>
        </div>

        {/* Analytics Rollup */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-border/60 bg-background/70 p-3">
            <p className="flex items-center gap-1 text-micro text-muted-foreground">
              <Eye className="size-3.5" aria-hidden />
              Video Views
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-foreground">
              {summary.totalVideoViews.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/70 p-3">
            <p className="flex items-center gap-1 text-micro text-muted-foreground">
              <DollarSign className="size-3.5" aria-hidden />
              Creator Tips Net
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-foreground">
              {formatPrice(summary.totalTipsNetCents, "usd")}
            </p>
            <p className="text-micro text-muted-foreground">
              {summary.totalTipsCount} tip{summary.totalTipsCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/70 p-3">
            <p className="flex items-center gap-1 text-micro text-muted-foreground">
              <BarChart3 className="size-3.5" aria-hidden />
              Hosted Ad Views
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-foreground">
              {summary.hostedPromoImpressions.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/70 p-3">
            <p className="flex items-center gap-1 text-micro text-muted-foreground">
              <MousePointerClick className="size-3.5" aria-hidden />
              Hosted Ad Clicks
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-foreground">
              {summary.hostedPromoClicks.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <label className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={tipsEnabled}
              onChange={(e) => setTipsEnabled(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
              data-testid="toggle-creator-tips"
            />
            <div>
              <p className="font-semibold text-foreground">Enable Creator Applause Tips</p>
              <p className="text-micro text-muted-foreground">
                Allow supporters to tip on Watch videos (requires Stripe payouts connected).
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={watchAdsShareEnabled}
              onChange={(e) => setWatchAdsShareEnabled(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
              data-testid="toggle-watch-ads-share"
            />
            <div>
              <p className="font-semibold text-foreground">Allow Watch Sponsored Slot</p>
              <p className="text-micro text-muted-foreground">
                Telemetry Preview — logs sponsored impressions &amp; clicks on your videos (revenue-share payouts activate with ad billing).
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={merchShelfEnabled}
              onChange={(e) => setMerchShelfEnabled(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
              data-testid="toggle-merch-shelf"
            />
            <div>
              <p className="font-semibold text-foreground">Show Creator Shop Shelf</p>
              <p className="text-micro text-muted-foreground">
                Automatically feature up to 4 active products or listings under your Watch videos.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={affiliateFtcAgreed}
              onChange={(e) => setAffiliateFtcAgreed(e.target.checked)}
              className="mt-0.5 size-4 accent-primary"
              data-testid="toggle-ftc-disclosure"
            />
            <div>
              <p className="font-semibold text-foreground">FTC Affiliate Disclosure Compliance</p>
              <p className="text-micro text-muted-foreground">
                Confirm partner/external links carry clear paid/affiliate disclosure copy.
              </p>
            </div>
          </label>
        </div>

        <div>
          <label
            htmlFor="creator-affiliate-disclosure"
            className="block text-micro font-medium text-muted-foreground mb-1"
          >
            Default Affiliate / Sponsor Disclosure Line
          </label>
          <input
            id="creator-affiliate-disclosure"
            type="text"
            maxLength={280}
            value={disclosure}
            onChange={(e) => setDisclosure(e.target.value)}
            className="w-full rounded-xl border border-input bg-background p-2.5 text-xs text-foreground"
          />
        </div>

        {notice && (
          <p className="rounded-xl border border-secondary/45 bg-secondary/20 px-3 py-2 text-xs text-brand-spine">
            {notice}
          </p>
        )}
        {error && (
          <p className="rounded-xl border border-amber-700/35 bg-amber-500/12 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={isPending}
            onClick={handleSave}
            data-testid="save-monetization-settings-btn"
          >
            {isPending ? "Saving..." : "Save Monetization Settings"}
          </Button>
        </div>
      </div>
    </section>
  );
}
