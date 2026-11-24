"use server";

import { getSessionUser } from "@/lib/auth/session";
import { getManageableBrandIds } from "@/lib/brands/queries";
import { getFeedSocialContext, type PostSocialContext } from "@/lib/social/reactions";
import {
  attachPostFlags,
  FEED_PAGE_SIZE,
  getFeedPage,
  type FeedCursor,
  type FeedTab,
} from "./query";
import type { FeedItem } from "./types";

export type LoadMoreFeedEntry = {
  item: FeedItem;
  canManage: boolean;
  social: PostSocialContext | null;
};

export type LoadMoreFeedResult =
  | {
      ok: true;
      entries: LoadMoreFeedEntry[];
      nextCursor: FeedCursor | null;
      hasMore: boolean;
      viewerSignedIn: boolean;
    }
  | { ok: false; error: string };

function sanitizeCursor(cursor: FeedCursor | null | undefined): FeedCursor | null {
  if (!cursor) return null;
  const createdAt = typeof cursor.createdAt === "string" ? cursor.createdAt.trim() : "";
  const id = typeof cursor.id === "string" ? cursor.id.trim() : "";
  if (!createdAt || !id) return null;
  return { createdAt, id };
}

export async function loadMoreFeedPage({
  tab,
  cursor,
  pageSize = FEED_PAGE_SIZE,
}: {
  tab: FeedTab;
  cursor: FeedCursor | null;
  pageSize?: number;
}): Promise<LoadMoreFeedResult> {
  try {
    const safeTab: FeedTab = tab === "following" ? "following" : "for_you";
    const safeCursor = sanitizeCursor(cursor);
    if (!safeCursor) {
      return { ok: false, error: "invalid_cursor" };
    }

    const viewer = await getSessionUser();
    const viewerId = viewer?.id ?? null;
    const rawSize = Number.isFinite(pageSize) ? Math.trunc(pageSize) : FEED_PAGE_SIZE;
    const safeSize = Math.max(1, Math.min(rawSize || FEED_PAGE_SIZE, 50));

    const page = await getFeedPage({
      tab: safeTab,
      viewerId,
      cursor: safeCursor,
      pageSize: safeSize,
    });

    const socialTargetIds = page.items
      .filter((item) => item.type === "post" || item.type === "reel" || item.type === "promo")
      .map((item) => item.id);

    const [manageableBrandIds, socialContext, items] = await Promise.all([
      (viewerId ? getManageableBrandIds(viewerId) : Promise.resolve([])).then(
        (ids) => new Set(ids),
      ),
      getFeedSocialContext(socialTargetIds, viewerId),
      attachPostFlags(page.items),
    ]);

    const entries: LoadMoreFeedEntry[] = items.map((item) => ({
      item,
      canManage:
        viewerId === item.author.id ||
        Boolean(item.brand && manageableBrandIds.has(item.brand.id)),
      social: socialContext.get(item.id) ?? null,
    }));

    return {
      ok: true,
      entries,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      viewerSignedIn: Boolean(viewerId),
    };
  } catch {
    return { ok: false, error: "feed_load_failed" };
  }
}
