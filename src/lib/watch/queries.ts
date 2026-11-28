import { createClient } from "@/lib/supabase/server";
import {
  normalizeLiveStreamStatus,
  resolveMediaProvider,
  type LiveStreamStatus,
  type MediaProvider,
} from "@/lib/media/embeds";
import type { FeedItem } from "@/lib/feed/types";

export type WatchVideoType = "reel" | "long_video";

export type WatchLinkedListing = {
  id: string;
  title: string;
  priceCents: number;
  listingKind: string | null;
};

export type WatchVideoItem = {
  id: string;
  type: WatchVideoType;
  title: string | null;
  mediaUrl: string | null;
  mediaProvider: MediaProvider;
  externalVideoUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
  commentsEnabled: boolean;
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  brand: {
    id: string;
    name: string;
    slug: string;
    avatarUrl: string | null;
  } | null;
  creature: {
    id: string;
    name: string;
    slug: string;
    species: string | null;
    avatarUrl: string | null;
  } | null;
  group: {
    id: string;
    slug: string;
    name: string;
  } | null;
  linkedListing: WatchLinkedListing | null;
};

export type LiveStreamItem = {
  id: string;
  hostId: string;
  title: string;
  description: string | null;
  mediaProvider: MediaProvider;
  streamUrl: string | null;
  thumbnailUrl: string | null;
  status: LiveStreamStatus;
  scheduledFor: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  host: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  brand: {
    id: string;
    name: string;
    slug: string;
    avatarUrl: string | null;
  } | null;
  creature: {
    id: string;
    name: string;
    slug: string;
    species: string | null;
    avatarUrl: string | null;
  } | null;
  linkedListing?: WatchLinkedListing | null;
};

export type WatchChannelSummary = {
  key: string;
  kind: "brand" | "person";
  name: string;
  handle: string;
  href: string;
  avatarUrl: string | null;
  videoCount: number;
  liveCount: number;
  latestAt: string;
  latestThumbnailUrl: string | null;
};

type ProfileRel = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

type BrandRel = {
  id: string;
  name: string;
  slug: string;
  avatar_url: string | null;
};

type CreatureRel = {
  id: string;
  name: string;
  slug: string;
  species: string | null;
  avatar_url: string | null;
};

type GroupRel = {
  id: string;
  slug: string;
  name: string;
};

type RawPostRow = {
  id: string;
  content_type: string;
  body: string | null;
  media_url: string | null;
  media_provider?: string | null;
  external_video_url?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  view_count?: number | null;
  created_at: string;
  updated_at: string;
  pinned_at?: string | null;
  comments_enabled?: boolean | null;
  posting_as_type: string | null;
  author_id: string;
  brand_id: string | null;
  tagged_creature_id: string | null;
  group_id: string | null;
  profiles: ProfileRel | ProfileRel[] | null;
  brands: BrandRel | BrandRel[] | null;
  creatures: CreatureRel | CreatureRel[] | null;
  groups: GroupRel | GroupRel[] | null;
};

type RawLiveStreamRow = {
  id: string;
  host_id: string;
  brand_id: string | null;
  creature_id: string | null;
  title: string;
  description: string | null;
  media_provider: string | null;
  stream_url: string | null;
  thumbnail_url: string | null;
  status: string | null;
  scheduled_for: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  profiles: ProfileRel | ProfileRel[] | null;
  brands: BrandRel | BrandRel[] | null;
  creatures: CreatureRel | CreatureRel[] | null;
};

const POST_SELECT_EXTENDED =
  "id, content_type, body, media_url, media_provider, external_video_url, thumbnail_url, duration_seconds, view_count, created_at, updated_at, pinned_at, comments_enabled, posting_as_type, author_id, brand_id, tagged_creature_id, group_id, profiles!posts_author_id_fkey(id,username,display_name,avatar_url), brands(id,name,slug,avatar_url), creatures!posts_tagged_creature_id_fkey(id,name,slug,species,avatar_url), groups(id,slug,name)";

const POST_SELECT_LEGACY =
  "id, content_type, body, media_url, created_at, updated_at, pinned_at, comments_enabled, posting_as_type, author_id, brand_id, tagged_creature_id, group_id, profiles!posts_author_id_fkey(id,username,display_name,avatar_url), brands(id,name,slug,avatar_url), creatures!posts_tagged_creature_id_fkey(id,name,slug,species,avatar_url), groups(id,slug,name)";

function firstRel<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function hideFixtures(): boolean {
  if (process.env.E2E_KEEP_FIXTURES === "1") return false;
  return process.env.NODE_ENV === "production";
}

function isFixtureText(text: string | null | undefined): boolean {
  return hideFixtures() && Boolean(text?.startsWith("E2E "));
}

function mapPostRowToWatchVideo(
  row: RawPostRow,
  listingByCreature: Map<string, WatchLinkedListing>,
): WatchVideoItem | null {
  const profile = firstRel(row.profiles);
  if (!profile) return null;
  const brand = firstRel(row.brands);
  const creature = firstRel(row.creatures);
  const group = firstRel(row.groups);

  const type: WatchVideoType = row.content_type === "long_video" ? "long_video" : "reel";
  const mediaProvider = resolveMediaProvider({
    mediaProvider: row.media_provider,
    mediaUrl: row.media_url,
    externalVideoUrl: row.external_video_url,
  });

  return {
    id: row.id,
    type,
    title: row.body,
    mediaUrl: row.media_url,
    mediaProvider,
    externalVideoUrl: row.external_video_url ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    durationSeconds: row.duration_seconds ?? null,
    viewCount: Number(row.view_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pinnedAt: row.pinned_at ?? null,
    commentsEnabled: row.comments_enabled !== false,
    author: {
      id: profile.id,
      username: profile.username,
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url,
    },
    brand:
      row.posting_as_type === "brand" && brand
        ? {
            id: brand.id,
            name: brand.name,
            slug: brand.slug,
            avatarUrl: brand.avatar_url,
          }
        : null,
    creature: creature
      ? {
          id: creature.id,
          name: creature.name,
          slug: creature.slug,
          species: creature.species,
          avatarUrl: creature.avatar_url,
        }
      : null,
    group: group
      ? {
          id: group.id,
          slug: group.slug,
          name: group.name,
        }
      : null,
    linkedListing: creature ? (listingByCreature.get(creature.id) ?? null) : null,
  };
}

function mapLiveStreamRow(
  row: RawLiveStreamRow,
  listingByCreature?: Map<string, WatchLinkedListing>,
): LiveStreamItem | null {
  const host = firstRel(row.profiles);
  if (!host) return null;
  const brand = firstRel(row.brands);
  const creature = firstRel(row.creatures);

  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    description: row.description,
    mediaProvider: resolveMediaProvider({
      mediaProvider: row.media_provider,
      externalVideoUrl: row.stream_url,
    }),
    streamUrl: row.stream_url,
    thumbnailUrl: row.thumbnail_url,
    status: normalizeLiveStreamStatus(row.status, "scheduled"),
    scheduledFor: row.scheduled_for,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    createdAt: row.created_at,
    host: {
      id: host.id,
      username: host.username,
      displayName: host.display_name,
      avatarUrl: host.avatar_url,
    },
    brand: brand
      ? {
          id: brand.id,
          name: brand.name,
          slug: brand.slug,
          avatarUrl: brand.avatar_url,
        }
      : null,
    creature: creature
      ? {
          id: creature.id,
          name: creature.name,
          slug: creature.slug,
          species: creature.species,
          avatarUrl: creature.avatar_url,
        }
      : null,
    linkedListing: creature && listingByCreature ? (listingByCreature.get(creature.id) ?? null) : null,
  };
}

async function fetchCreatureListingsMap(creatureIds: string[]): Promise<Map<string, WatchLinkedListing>> {
  const uniqueIds = [...new Set(creatureIds.filter(Boolean))];
  const map = new Map<string, WatchLinkedListing>();
  if (uniqueIds.length === 0) return map;

  const supabase = await createClient();
  const { data } = await supabase
    .from("listings")
    .select("id, creature_id, title, price_cents, listing_kind")
    .in("creature_id", uniqueIds)
    .is("deleted_at", null)
    .eq("availability", "available")
    .order("created_at", { ascending: false });

  for (const row of (data ?? []) as {
    id: string;
    creature_id: string | null;
    title: string;
    price_cents: number;
    listing_kind: string | null;
  }[]) {
    if (row.creature_id && !map.has(row.creature_id)) {
      map.set(row.creature_id, {
        id: row.id,
        title: row.title,
        priceCents: row.price_cents,
        listingKind: row.listing_kind,
      });
    }
  }
  return map;
}

export function watchVideoToFeedItem(video: WatchVideoItem): FeedItem {
  return {
    id: video.id,
    type: video.type,
    author: video.author,
    brand: video.brand,
    creature: video.creature
      ? {
          id: video.creature.id,
          name: video.creature.name,
          slug: video.creature.slug,
          avatarUrl: video.creature.avatarUrl,
        }
      : null,
    group: video.group,
    title: video.title,
    mediaUrl: video.externalVideoUrl || video.mediaUrl,
    createdAt: video.createdAt,
    updatedAt: video.updatedAt,
    pinnedAt: video.pinnedAt,
    commentsEnabled: video.commentsEnabled,
  };
}

export async function listWatchVideos(opts?: {
  kind?: WatchVideoType | "all";
  authorId?: string;
  brandId?: string;
  limit?: number;
  excludeId?: string;
}): Promise<WatchVideoItem[]> {
  const supabase = await createClient();
  const limit = Math.min(Math.max(opts?.limit ?? 36, 1), 100);
  const contentTypes: WatchVideoType[] =
    opts?.kind === "reel"
      ? ["reel"]
      : opts?.kind === "long_video"
        ? ["long_video"]
        : ["reel", "long_video"];

  const buildQuery = (selectCols: string) => {
    let q = supabase
      .from("posts")
      .select(selectCols)
      .in("content_type", contentTypes)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (opts?.authorId) q = q.eq("author_id", opts.authorId);
    if (opts?.brandId) q = q.eq("brand_id", opts.brandId);
    if (opts?.excludeId) q = q.neq("id", opts.excludeId);
    return q;
  };

  let { data, error } = await buildQuery(POST_SELECT_EXTENDED);
  if (error?.code === "42703") {
    const fallback = await buildQuery(POST_SELECT_LEGACY);
    data = fallback.data;
    error = fallback.error;
  }
  if (error || !data) return [];

  const rows = (data as unknown as RawPostRow[]).filter((r) => !isFixtureText(r.body));
  const listingMap = await fetchCreatureListingsMap(
    rows.map((r) => r.tagged_creature_id ?? "").filter(Boolean),
  );

  return rows
    .map((row) => mapPostRowToWatchVideo(row, listingMap))
    .filter((v): v is WatchVideoItem => v !== null);
}

export async function getWatchVideoById(id: string): Promise<WatchVideoItem | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("posts")
    .select(POST_SELECT_EXTENDED)
    .eq("id", id)
    .in("content_type", ["reel", "long_video"])
    .is("deleted_at", null)
    .maybeSingle();

  let rowData = data as unknown as RawPostRow | null;
  let queryError = error;

  if (queryError?.code === "42703") {
    const fallback = await supabase
      .from("posts")
      .select(POST_SELECT_LEGACY)
      .eq("id", id)
      .in("content_type", ["reel", "long_video"])
      .is("deleted_at", null)
      .maybeSingle();
    rowData = fallback.data as unknown as RawPostRow | null;
    queryError = fallback.error;
  }

  if (queryError || !rowData) return null;
  const listingMap = rowData.tagged_creature_id
    ? await fetchCreatureListingsMap([rowData.tagged_creature_id])
    : new Map<string, WatchLinkedListing>();

  return mapPostRowToWatchVideo(rowData, listingMap);
}

export async function getUpNextVideos(
  current: WatchVideoItem,
  limit = 8,
): Promise<WatchVideoItem[]> {
  const candidates = await listWatchVideos({
    kind: "all",
    limit: limit + 12,
    excludeId: current.id,
  });

  // Prefer same brand or author, then long_videos, then newest
  return candidates
    .sort((a, b) => {
      const aSameBrand = current.brand && a.brand?.id === current.brand.id ? 2 : 0;
      const bSameBrand = current.brand && b.brand?.id === current.brand.id ? 2 : 0;
      const aSameAuthor = a.author.id === current.author.id ? 1 : 0;
      const bSameAuthor = b.author.id === current.author.id ? 1 : 0;
      const aScore = aSameBrand + aSameAuthor + (a.type === "long_video" ? 1 : 0);
      const bScore = bSameBrand + bSameAuthor + (b.type === "long_video" ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .slice(0, limit);
}

const STREAM_SELECT =
  "id, host_id, brand_id, creature_id, title, description, media_provider, stream_url, thumbnail_url, status, scheduled_for, started_at, ended_at, created_at, profiles!live_streams_host_id_fkey(id,username,display_name,avatar_url), brands(id,name,slug,avatar_url), creatures(id,name,slug,species,avatar_url)";

export async function listLiveStreams(opts?: {
  status?: LiveStreamStatus | "all";
  hostId?: string;
  brandId?: string;
  limit?: number;
}): Promise<LiveStreamItem[]> {
  const supabase = await createClient();
  const limit = Math.min(Math.max(opts?.limit ?? 24, 1), 60);

  let q = supabase
    .from("live_streams")
    .select(STREAM_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (opts?.status && opts.status !== "all") q = q.eq("status", opts.status);
  if (opts?.hostId) q = q.eq("host_id", opts.hostId);
  if (opts?.brandId) q = q.eq("brand_id", opts.brandId);

  const { data, error } = await q;
  if (error || !data) return [];

  const rows = (data as unknown as RawLiveStreamRow[]).filter((r) => !isFixtureText(r.title));
  const statusRank: Record<LiveStreamStatus, number> = { live: 0, scheduled: 1, ended: 2 };

  return rows
    .map((r) => mapLiveStreamRow(r))
    .filter((s): s is LiveStreamItem => s !== null)
    .sort((a, b) => {
      const rankDiff = statusRank[a.status] - statusRank[b.status];
      if (rankDiff !== 0) return rankDiff;
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export async function getLiveStreamById(id: string): Promise<LiveStreamItem | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("live_streams")
    .select(STREAM_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as unknown as RawLiveStreamRow;
  const listingMap = row.creature_id
    ? await fetchCreatureListingsMap([row.creature_id])
    : new Map<string, WatchLinkedListing>();

  return mapLiveStreamRow(row, listingMap);
}

export function buildWatchChannels(
  videos: WatchVideoItem[],
  streams: LiveStreamItem[],
): WatchChannelSummary[] {
  const map = new Map<string, WatchChannelSummary>();

  for (const video of videos) {
    const isBrand = Boolean(video.brand);
    const key = isBrand ? `brand:${video.brand!.id}` : `person:${video.author.id}`;
    const existing = map.get(key);
    const thumb = video.thumbnailUrl || null;
    if (!existing) {
      map.set(key, {
        key,
        kind: isBrand ? "brand" : "person",
        name: isBrand ? video.brand!.name : (video.author.displayName ?? video.author.username),
        handle: isBrand ? `/b/${video.brand!.slug}` : `@${video.author.username}`,
        href: isBrand ? `/b/${video.brand!.slug}?tab=videos` : `/u/${video.author.username}?tab=videos`,
        avatarUrl: isBrand ? video.brand!.avatarUrl : video.author.avatarUrl,
        videoCount: 1,
        liveCount: 0,
        latestAt: video.createdAt,
        latestThumbnailUrl: thumb,
      });
    } else {
      existing.videoCount += 1;
      if (video.createdAt > existing.latestAt) {
        existing.latestAt = video.createdAt;
        if (thumb) existing.latestThumbnailUrl = thumb;
      }
    }
  }

  for (const stream of streams) {
    const isBrand = Boolean(stream.brand);
    const key = isBrand ? `brand:${stream.brand!.id}` : `person:${stream.host.id}`;
    const existing = map.get(key);
    const liveDelta = stream.status === "live" ? 1 : 0;
    if (!existing) {
      map.set(key, {
        key,
        kind: isBrand ? "brand" : "person",
        name: isBrand ? stream.brand!.name : (stream.host.displayName ?? stream.host.username),
        handle: isBrand ? `/b/${stream.brand!.slug}` : `@${stream.host.username}`,
        href: isBrand ? `/b/${stream.brand!.slug}?tab=videos` : `/u/${stream.host.username}?tab=videos`,
        avatarUrl: isBrand ? stream.brand!.avatarUrl : stream.host.avatarUrl,
        videoCount: 0,
        liveCount: liveDelta,
        latestAt: stream.createdAt,
        latestThumbnailUrl: stream.thumbnailUrl,
      });
    } else {
      existing.liveCount += liveDelta;
      if (stream.createdAt > existing.latestAt) {
        existing.latestAt = stream.createdAt;
        if (stream.thumbnailUrl) existing.latestThumbnailUrl = stream.thumbnailUrl;
      }
    }
  }

  return [...map.values()].sort((a, b) => {
    if (b.liveCount !== a.liveCount) return b.liveCount - a.liveCount;
    if (b.videoCount !== a.videoCount) return b.videoCount - a.videoCount;
    return b.latestAt.localeCompare(a.latestAt);
  });
}

export async function getWatchHubData() {
  const [videos, streams] = await Promise.all([
    listWatchVideos({ kind: "all", limit: 48 }),
    listLiveStreams({ status: "all", limit: 24 }),
  ]);

  const reels = videos.filter((v) => v.type === "reel");
  const longVideos = videos.filter((v) => v.type === "long_video");
  const channels = buildWatchChannels(videos, streams);

  return {
    videos,
    reels,
    longVideos,
    streams,
    channels,
  };
}

export async function listProfileVideosAndStreams(profileId: string) {
  const [videos, streams] = await Promise.all([
    listWatchVideos({ kind: "all", authorId: profileId, limit: 36 }),
    listLiveStreams({ status: "all", hostId: profileId, limit: 12 }),
  ]);
  return { videos, streams };
}

export async function listBrandVideosAndStreams(brandId: string) {
  const [videos, streams] = await Promise.all([
    listWatchVideos({ kind: "all", brandId, limit: 36 }),
    listLiveStreams({ status: "all", brandId, limit: 12 }),
  ]);
  return { videos, streams };
}
