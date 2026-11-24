"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  loadMoreFeedPage,
  type LoadMoreFeedEntry,
} from "@/lib/feed/pagination-actions";
import type { FeedCursor, FeedTab } from "@/lib/feed/query";
import { ListingTile } from "./tiles/ListingTile";
import { LongVideoTile } from "./tiles/LongVideoTile";
import { PostTile } from "./tiles/PostTile";
import { PromoTile } from "./tiles/PromoTile";
import { ReelTile } from "./tiles/ReelTile";

export function InfiniteFeedClient({
  feedTab,
  initialCursor,
  initialHasMore,
  initialIds,
  viewerSignedIn,
  children,
}: {
  feedTab: FeedTab;
  initialCursor: FeedCursor | null;
  initialHasMore: boolean;
  initialIds: string[];
  viewerSignedIn: boolean;
  children: ReactNode;
}) {
  const [extraEntries, setExtraEntries] = useState<LoadMoreFeedEntry[]>([]);
  const [cursor, setCursor] = useState<FeedCursor | null>(initialCursor);
  const [hasMore, setHasMore] = useState(initialHasMore && initialCursor !== null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(viewerSignedIn);

  const loadingRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set(initialIds));
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !hasMore || !cursor) return;
    loadingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await loadMoreFeedPage({ tab: feedTab, cursor });
      if (!result.ok) {
        setError("Could not load more posts. Try again.");
        return;
      }

      setSignedIn(result.viewerSignedIn);
      const fresh: LoadMoreFeedEntry[] = [];
      for (const entry of result.entries) {
        if (!seenIdsRef.current.has(entry.item.id)) {
          seenIdsRef.current.add(entry.item.id);
          fresh.push(entry);
        }
      }
      if (fresh.length > 0) {
        setExtraEntries((prev) => [...prev, ...fresh]);
      }
      setCursor(result.nextCursor);
      setHasMore(result.hasMore && result.nextCursor !== null);
    } catch {
      setError("Could not load more posts. Try again.");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cursor, feedTab, hasMore]);

  useEffect(() => {
    if (!hasMore || !cursor || loading || error) return;
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [cursor, error, hasMore, loadMore, loading]);

  return (
    <>
      <div className="flex flex-col gap-5" data-testid="feed-list">
        {children}
        {extraEntries.map(({ item, canManage, social }) => {
          if (item.type === "post") {
            return (
              <PostTile
                key={item.id}
                item={item}
                canManage={canManage}
                social={social}
                signedIn={signedIn}
              />
            );
          }
          if (item.type === "reel") {
            return (
              <ReelTile
                key={item.id}
                item={item}
                canManage={canManage}
                social={social}
                signedIn={signedIn}
              />
            );
          }
          if (item.type === "promo") {
            return (
              <PromoTile
                key={item.id}
                item={item}
                canManage={canManage}
                social={social}
                signedIn={signedIn}
              />
            );
          }
          if (item.type === "long_video") {
            return <LongVideoTile key={item.id} item={item} canManage={canManage} />;
          }
          return <ListingTile key={item.id} item={item} canManage={canManage} />;
        })}
      </div>

      {hasMore && (
        <div className="mt-6 flex flex-col items-center gap-2 pb-4">
          <div ref={sentinelRef} aria-hidden="true" className="h-1 w-full" />
          {error && (
            <p
              className="text-xs text-destructive"
              role="alert"
              data-testid="feed-load-more-error"
            >
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loading}
            aria-busy={loading}
            data-testid="feed-load-more"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary/15 px-5 text-sm font-semibold text-brand-link transition hover:bg-primary/25 disabled:opacity-60"
          >
            {loading ? "Loading more…" : "Load more"}
          </button>
        </div>
      )}
    </>
  );
}
