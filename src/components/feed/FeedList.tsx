import { getTranslations } from "next-intl/server";
import type { FeedItem } from "@/lib/feed/types";
import {
  attachPostFlags,
  type FeedCursor,
  type FeedTab,
} from "@/lib/feed/query";
import { getManageableBrandIds } from "@/lib/brands/queries";
import { getFeedSocialContext } from "@/lib/social/reactions";
import { InfiniteFeedClient } from "./InfiniteFeedClient";
import { PostTile } from "./tiles/PostTile";
import { ReelTile } from "./tiles/ReelTile";
import { LongVideoTile } from "./tiles/LongVideoTile";
import { ListingTile } from "./tiles/ListingTile";
import { PromoTile } from "./tiles/PromoTile";

const MAP = {
  post: PostTile,
  reel: ReelTile,
  long_video: LongVideoTile,
  listing: ListingTile,
  promo: PromoTile,
} as const;

export async function FeedList({
  items: rawItems,
  viewerId,
  followingEmpty = false,
  followingBroadened = false,
  feedTab,
  initialCursor = null,
  initialHasMore = false,
}: {
  items: FeedItem[];
  showTabs?: boolean;
  viewerId?: string | null;
  followingEmpty?: boolean;
  followingBroadened?: boolean;
  feedTab?: FeedTab;
  initialCursor?: FeedCursor | null;
  initialHasMore?: boolean;
}) {
  const t = await getTranslations("feed");
  const [manageableBrandIds, socialContext, items] = await Promise.all([
    (viewerId ? getManageableBrandIds(viewerId) : Promise.resolve([])).then(
      (ids) => new Set(ids),
    ),
    getFeedSocialContext(
      rawItems
        .filter((item) => item.type === "post" || item.type === "reel" || item.type === "promo")
        .map((item) => item.id),
      viewerId,
    ),
    // Pin state and the comment toggle aren't in unified_feed; one batched read
    // per rendered list keeps the ⋯ menu and the "Pinned" chip truthful.
    attachPostFlags(rawItems),
  ]);
  if (items.length === 0)
    return (
      <section className="px-3 py-4" data-testid="feed-stream">
        <div
          className="mt-20 rounded-2xl border border-border/70 bg-card/70 p-8 text-center shadow-[0_16px_40px_rgba(0,0,0,.22)]"
          data-testid={followingEmpty ? "feed-following-empty" : "feed-empty"}
        >
          <p className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-primary/15 text-2xl text-brand-link">
            +
          </p>
          <h2 className="text-xl font-semibold tracking-tight">
            {followingEmpty ? t("followingEmptyTitle") : t("empty")}
          </h2>
          {followingEmpty && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("followingEmptyBody")}
            </p>
          )}
        </div>
      </section>
    );

  const renderedTiles = items.map((item) => {
    const Tile = MAP[item.type];
    // matrix rows 6-7: author OR admin/owner of the attributed brand.
    const canManage =
      viewerId === item.author.id ||
      Boolean(item.brand && manageableBrandIds.has(item.brand.id));
    if (item.type === "post") {
      return (
        <PostTile
          key={item.id}
          item={item}
          canManage={canManage}
          social={socialContext.get(item.id) ?? null}
          signedIn={Boolean(viewerId)}
        />
      );
    }
    if (item.type === "reel") {
      return (
        <ReelTile
          key={item.id}
          item={item}
          canManage={canManage}
          social={socialContext.get(item.id) ?? null}
          signedIn={Boolean(viewerId)}
        />
      );
    }
    if (item.type === "promo") {
      return (
        <PromoTile
          key={item.id}
          item={item}
          canManage={canManage}
          social={socialContext.get(item.id) ?? null}
          signedIn={Boolean(viewerId)}
        />
      );
    }
    return <Tile key={item.id} item={item} canManage={canManage} />;
  });

  return (
    <section className="px-3 py-4" data-testid="feed-stream">
      {followingBroadened && (
        <div
          className="mb-4 rounded-2xl border border-border/70 bg-card/65 px-4 py-3 text-sm"
          data-testid="feed-following-broadened"
        >
          <p className="font-semibold text-foreground">{t("broadenedLabel")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("broadenedBody")}</p>
        </div>
      )}
      {feedTab ? (
        <InfiniteFeedClient
          key={`${feedTab}:${initialCursor?.id ?? "start"}`}
          feedTab={feedTab}
          initialCursor={initialCursor}
          initialHasMore={initialHasMore}
          initialIds={items.map((item) => item.id)}
          viewerSignedIn={Boolean(viewerId)}
        >
          {renderedTiles}
        </InfiniteFeedClient>
      ) : (
        <div className="flex flex-col gap-5" data-testid="feed-list">
          {renderedTiles}
        </div>
      )}
    </section>
  );
}
