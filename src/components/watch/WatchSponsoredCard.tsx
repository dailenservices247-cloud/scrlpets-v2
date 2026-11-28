"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ExternalLink, Globe } from "lucide-react";
import { recordPromoInteractionAction } from "@/lib/promotions/actions";
import { sanitizeDestinationUrl } from "@/lib/security/safe-destination-url";
import type { WatchSponsoredPromo } from "@/lib/watch/monetization-types";

const recordedImpressions = new Set<string>();

export function WatchSponsoredCard({
  promo,
  hostPostId,
}: {
  promo: WatchSponsoredPromo;
  hostPostId: string;
}) {
  useEffect(() => {
    const dedupKey = `${promo.id}:${hostPostId}`;
    if (recordedImpressions.has(dedupKey)) return;
    recordedImpressions.add(dedupKey);
    void recordPromoInteractionAction(promo.id, "impression", hostPostId);
  }, [promo.id, hostPostId]);

  const safeHref = sanitizeDestinationUrl(promo.destinationUrl, "/market");
  const isExternal =
    safeHref.startsWith("http://") ||
    safeHref.startsWith("https://");

  return (
    <aside
      className="rounded-2xl border border-amber-700/35 bg-card/85 p-3.5 shadow-xs space-y-2.5 dark:border-accent/40"
      data-testid="watch-sponsored-card"
    >
      <div className="flex items-center justify-between text-micro text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-700/35 bg-amber-500/12 px-2 py-0.5 font-semibold uppercase text-amber-900 dark:border-accent/40 dark:text-accent">
          Sponsored · {promo.category}
        </span>
        <span className="inline-flex items-center gap-1">
          <Globe className="size-3" aria-hidden />
          Creator Partner Slot
        </span>
      </div>

      <Link
        href={safeHref}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer" : undefined}
        onClick={() => {
          void recordPromoInteractionAction(promo.id, "click", hostPostId);
        }}
        className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/70 p-2.5 transition hover:border-primary/50"
        data-testid="watch-sponsored-link"
      >
        {promo.mediaUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={promo.mediaUrl}
            alt=""
            className="size-16 shrink-0 rounded-lg object-cover"
          />
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-sm font-semibold text-foreground">{promo.headline}</p>
          {promo.caption && (
            <p className="line-clamp-2 text-xs text-muted-foreground">{promo.caption}</p>
          )}
        </div>
        <span className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground">
          {promo.ctaText}
          {isExternal && <ExternalLink className="size-3" aria-hidden />}
        </span>
      </Link>
    </aside>
  );
}
