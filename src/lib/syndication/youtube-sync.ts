export type YouTubeSourceSpec =
  | { kind: "atom_feed"; feedUrl: string; channelId: string | null }
  | { kind: "single_video"; videoId: string; watchUrl: string };

export type YouTubeAtomVideo = {
  videoId: string;
  title: string;
  description: string | null;
  publishedAt: string | null;
  watchUrl: string;
  thumbnailUrl: string;
  isShort: boolean;
};

export type ParsedYouTubeAtomFeed = {
  channelTitle: string | null;
  channelId: string | null;
  videos: YouTubeAtomVideo[];
};

function decodeXml(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveYouTubeSource(rawInput: string): YouTubeSourceSpec | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare YouTube Channel ID e.g. UC_x5XG1OV2P6uZZ5FSM9Ttw
  if (/^UC[a-zA-Z0-9_-]{18,32}$/.test(trimmed)) {
    return {
      kind: "atom_feed",
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${trimmed}`,
      channelId: trimmed,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();

  if (host === "youtu.be") {
    const vid = parsed.pathname.split("/").filter(Boolean)[0];
    if (!vid) return null;
    return {
      kind: "single_video",
      videoId: vid,
      watchUrl: `https://www.youtube.com/watch?v=${vid}`,
    };
  }

  if (host !== "youtube.com" && host !== "m.youtube.com") return null;

  if (parsed.pathname === "/feeds/videos.xml") {
    const channelId = parsed.searchParams.get("channel_id");
    if (channelId) {
      return {
        kind: "atom_feed",
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
        channelId,
      };
    }
    return {
      kind: "atom_feed",
      feedUrl: parsed.toString(),
      channelId: null,
    };
  }

  const channelMatch = parsed.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]{10,})/);
  if (channelMatch?.[1]) {
    return {
      kind: "atom_feed",
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelMatch[1]}`,
      channelId: channelMatch[1],
    };
  }

  const shortsMatch = parsed.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{6,})/);
  if (shortsMatch?.[1]) {
    return {
      kind: "single_video",
      videoId: shortsMatch[1],
      watchUrl: `https://www.youtube.com/shorts/${shortsMatch[1]}`,
    };
  }

  const watchId = parsed.searchParams.get("v");
  if (watchId && /^[a-zA-Z0-9_-]{6,}$/.test(watchId)) {
    return {
      kind: "single_video",
      videoId: watchId,
      watchUrl: `https://www.youtube.com/watch?v=${watchId}`,
    };
  }

  return null;
}

export function parseYouTubeAtomFeed(xml: string): ParsedYouTubeAtomFeed {
  const channelId =
    xml.match(/<yt:channelId>([\s\S]*?)<\/yt:channelId>/i)?.[1]?.trim() ?? null;
  const headerXml = xml.split(/<entry>/i)[0] ?? xml;
  const rawChannelTitle =
    headerXml.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ??
    headerXml.match(/<name>([\s\S]*?)<\/name>/i)?.[1] ??
    null;
  const channelTitle = rawChannelTitle ? decodeXml(rawChannelTitle) : null;

  const videos: YouTubeAtomVideo[] = [];
  const entries = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi);

  for (const match of entries) {
    const block = match[1];
    const videoId = block.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/i)?.[1]?.trim();
    if (!videoId) continue;

    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "Imported YouTube Video";
    const title = decodeXml(rawTitle);
    const rawDesc = block.match(/<media:description>([\s\S]*?)<\/media:description>/i)?.[1] ?? null;
    const description = rawDesc ? decodeXml(rawDesc).slice(0, 600) : null;
    const publishedAt = block.match(/<published>([\s\S]*?)<\/published>/i)?.[1]?.trim() ?? null;
    const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ?? "";
    const isShort = hrefMatch.includes("/shorts/") || /#shorts\b/i.test(`${title} ${description ?? ""}`);
    const watchUrl = isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
    const thumbMatch =
      block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ??
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    videos.push({
      videoId,
      title,
      description,
      publishedAt,
      watchUrl,
      thumbnailUrl: thumbMatch,
      isShort,
    });
  }

  return {
    channelTitle,
    channelId,
    videos,
  };
}
