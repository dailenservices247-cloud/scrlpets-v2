export type EmbedProvider = "youtube" | "instagram" | "facebook" | "tiktok" | "twitch";

export type EmbedKind = "reel" | "video" | "stream";

export type MediaProvider = "supabase" | "embed" | "cloudflare_stream";

export type LiveStreamStatus = "scheduled" | "live" | "ended";

export const MEDIA_PROVIDERS: readonly MediaProvider[] = [
  "supabase",
  "embed",
  "cloudflare_stream",
];

export const LIVE_STREAM_STATUSES: readonly LiveStreamStatus[] = [
  "scheduled",
  "live",
  "ended",
];

/**
 * Exact iframe origins allowlisted in next.config.ts `frame-src`.
 * Any embed URL returned for <iframe> playback MUST match one of these origins.
 */
export const ALLOWED_EMBED_FRAME_ORIGINS: readonly string[] = [
  "https://www.youtube-nocookie.com",
  "https://www.youtube.com",
  "https://www.instagram.com",
  "https://www.facebook.com",
  "https://web.facebook.com",
  "https://www.tiktok.com",
  "https://player.twitch.tv",
];

export interface EmbedInfo {
  provider: EmbedProvider;
  originalUrl: string;
  embedUrl: string;
  videoId: string;
  kind: EmbedKind;
  thumbnailUrl?: string;
  platformName: string;
}

export interface WatchPlaybackResolution {
  provider: MediaProvider;
  kind: "embed" | "video" | "offline";
  src: string | null;
  embedInfo: EmbedInfo | null;
  originalUrl: string | null;
  thumbnailUrl: string | null;
  reason?: "missing" | "unsafe_url" | "unsupported_provider";
}

const URL_REGEX = /https?:\/\/[^\s]+/gi;

const TWITCH_RESERVED_PATHS = new Set([
  "directory",
  "downloads",
  "jobs",
  "p",
  "settings",
  "store",
  "turbo",
  "videos",
]);

function normalizeHttpUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\s]/.test(trimmed)) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    parsed.protocol = "https:";
    return parsed;
  } catch {
    return null;
  }
}

function matchesDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  const target = domain.toLowerCase();
  return host === target || host.endsWith(`.${target}`);
}

/**
 * Verifies an iframe embed URL is HTTPS, credential-free, and strictly inside
 * our CSP allowlisted embed frame origins.
 */
export function isSafeEmbedIframeUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_EMBED_FRAME_ORIGINS.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function isCloudflareStreamUrl(url: string | null | undefined): boolean {
  const parsed = normalizeHttpUrl(url);
  if (!parsed) return false;
  return (
    matchesDomain(parsed.hostname, "cloudflarestream.com") ||
    matchesDomain(parsed.hostname, "videodelivery.net")
  );
}

export function isPlayableDirectMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  if (trimmed.startsWith("blob:")) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Extracts the first supported social embed URL from a freeform text string.
 */
export function extractFirstEmbedUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const matches = text.match(URL_REGEX);
  if (!matches) return null;
  for (const rawUrl of matches) {
    const cleanUrl = rawUrl.replace(/[.,!?;:)>\]]+$/, "");
    if (isEmbedUrl(cleanUrl)) {
      return cleanUrl;
    }
  }
  return null;
}

/**
 * Checks if a given URL points to a supported external video or post embed.
 */
export function isEmbedUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return !!parseEmbedUrl(url);
}

/**
 * Parses a social URL using strict URL hostname validation and extracts
 * safe allowlisted embed details.
 */
export function parseEmbedUrl(url: string | null | undefined): EmbedInfo | null {
  const parsed = normalizeHttpUrl(url);
  if (!parsed) return null;

  const trimmed = url!.trim();
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  // 1. YouTube (youtube.com, youtu.be, youtube-nocookie.com)
  if (matchesDomain(host, "youtu.be")) {
    const id = path.replace(/^\/+/, "").split("/")[0] ?? "";
    if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return {
        provider: "youtube",
        originalUrl: trimmed,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
        videoId: id,
        kind: "video",
        thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
        platformName: "YouTube",
      };
    }
    return null;
  }

  if (matchesDomain(host, "youtube.com") || matchesDomain(host, "youtube-nocookie.com")) {
    const liveMatch = path.match(/^\/live\/([a-zA-Z0-9_-]{6,32})(?:\/|$)/);
    if (liveMatch) {
      const videoId = liveMatch[1];
      return {
        provider: "youtube",
        originalUrl: trimmed,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
        videoId,
        kind: "stream",
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        platformName: "YouTube Live Stream",
      };
    }

    const shortsMatch = path.match(/^\/shorts\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
    if (shortsMatch) {
      const videoId = shortsMatch[1];
      return {
        provider: "youtube",
        originalUrl: trimmed,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
        videoId,
        kind: "reel",
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        platformName: "YouTube Shorts",
      };
    }

    const embedMatch = path.match(/^\/embed\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
    const watchId = path === "/watch" ? parsed.searchParams.get("v") : null;
    const videoId = embedMatch?.[1] ?? (watchId && /^[a-zA-Z0-9_-]{11}$/.test(watchId) ? watchId : null);
    if (videoId) {
      return {
        provider: "youtube",
        originalUrl: trimmed,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
        videoId,
        kind: "video",
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        platformName: "YouTube",
      };
    }
    return null;
  }

  // 2. Instagram (instagram.com, instagr.am)
  if (matchesDomain(host, "instagram.com") || matchesDomain(host, "instagr.am")) {
    const igReelMatch = path.match(/^\/(?:reel|reels|share\/reel)\/([a-zA-Z0-9_-]+)(?:\/|$)/i);
    if (igReelMatch) {
      const code = igReelMatch[1];
      return {
        provider: "instagram",
        originalUrl: trimmed,
        embedUrl: `https://www.instagram.com/reel/${code}/embed`,
        videoId: code,
        kind: "reel",
        platformName: "Instagram Reel",
      };
    }

    const igPostMatch = path.match(/^\/(?:p|share\/p)\/([a-zA-Z0-9_-]+)(?:\/|$)/i);
    if (igPostMatch) {
      const code = igPostMatch[1];
      return {
        provider: "instagram",
        originalUrl: trimmed,
        embedUrl: `https://www.instagram.com/p/${code}/embed`,
        videoId: code,
        kind: "video",
        platformName: "Instagram Post",
      };
    }
    return null;
  }

  // 3. Facebook (facebook.com, fb.watch)
  if (matchesDomain(host, "fb.watch")) {
    const slug = path.replace(/^\/+/, "").split("/")[0] ?? "";
    if (/^[a-zA-Z0-9_-]+$/.test(slug)) {
      return {
        provider: "facebook",
        originalUrl: trimmed,
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(parsed.toString())}&show_text=0`,
        videoId: slug,
        kind: "video",
        platformName: "Facebook Video",
      };
    }
    return null;
  }

  if (matchesDomain(host, "facebook.com")) {
    const fbReelMatch = path.match(/^\/(?:reel|reels)\/([0-9]+)(?:\/|$)/i);
    if (fbReelMatch) {
      const videoId = fbReelMatch[1];
      return {
        provider: "facebook",
        originalUrl: trimmed,
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(parsed.toString())}&show_text=0`,
        videoId,
        kind: "reel",
        platformName: "Facebook Reel",
      };
    }

    const fbVideosMatch = path.match(/^\/.*\/videos\/([0-9]+)(?:\/|$)/i);
    const fbWatchId = /^\/watch\/?$/i.test(path) ? parsed.searchParams.get("v") : null;
    const videoId =
      fbVideosMatch?.[1] ?? (fbWatchId && /^[0-9]+$/.test(fbWatchId) ? fbWatchId : null);
    if (videoId) {
      return {
        provider: "facebook",
        originalUrl: trimmed,
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(parsed.toString())}&show_text=0`,
        videoId,
        kind: "video",
        platformName: "Facebook Video",
      };
    }
    return null;
  }

  // 4. TikTok (tiktok.com)
  if (matchesDomain(host, "tiktok.com")) {
    const ttStandardMatch = path.match(/^\/@[^/]+\/(?:video|photo)\/([0-9]+)(?:\/|$)/i);
    if (ttStandardMatch) {
      const videoId = ttStandardMatch[1];
      return {
        provider: "tiktok",
        originalUrl: trimmed,
        embedUrl: `https://www.tiktok.com/embed/v2/${videoId}`,
        videoId,
        kind: "reel",
        platformName: "TikTok",
      };
    }

    const ttShortPath = path.match(/^\/t\/([a-zA-Z0-9_-]+)(?:\/|$)/i);
    if (ttShortPath) {
      const code = ttShortPath[1];
      return {
        provider: "tiktok",
        originalUrl: trimmed,
        embedUrl: `https://www.tiktok.com/embed/v2/${code}`,
        videoId: code,
        kind: "reel",
        platformName: "TikTok",
      };
    }

    if (host === "vt.tiktok.com" || host === "vm.tiktok.com") {
      const code = path.replace(/^\/+/, "").split("/")[0] ?? "";
      if (/^[a-zA-Z0-9_-]+$/.test(code)) {
        return {
          provider: "tiktok",
          originalUrl: trimmed,
          embedUrl: `https://www.tiktok.com/embed/v2/${code}`,
          videoId: code,
          kind: "reel",
          platformName: "TikTok",
        };
      }
    }
    return null;
  }

  // 5. Twitch Live Streams & VODs (twitch.tv)
  if (matchesDomain(host, "twitch.tv")) {
    const parents = ["scrlpets.com", "localhost"];
    if (process.env.NEXT_PUBLIC_SITE_URL) {
      try {
        const siteHost = new URL(process.env.NEXT_PUBLIC_SITE_URL).hostname;
        if (siteHost && !parents.includes(siteHost)) parents.push(siteHost);
      } catch {
        // ignore invalid site url
      }
    }
    if (typeof window !== "undefined" && window.location.hostname && !parents.includes(window.location.hostname)) {
      parents.push(window.location.hostname);
    }
    const parentQuery = parents.map((p) => `parent=${encodeURIComponent(p)}`).join("&");

    const vodMatch = path.match(/^\/videos\/([0-9]+)(?:\/|$)/i);
    if (vodMatch) {
      const videoId = vodMatch[1];
      return {
        provider: "twitch",
        originalUrl: trimmed,
        embedUrl: `https://player.twitch.tv/?video=v${videoId}&${parentQuery}&autoplay=false`,
        videoId,
        kind: "video",
        platformName: "Twitch Video",
      };
    }

    const channelMatch = path.match(/^\/([a-zA-Z0-9_]{3,25})\/?$/);
    if (channelMatch && !TWITCH_RESERVED_PATHS.has(channelMatch[1].toLowerCase())) {
      const channel = channelMatch[1];
      return {
        provider: "twitch",
        originalUrl: trimmed,
        embedUrl: `https://player.twitch.tv/?channel=${channel}&${parentQuery}&autoplay=false`,
        videoId: channel,
        kind: "stream",
        platformName: "Twitch Live Stream",
      };
    }
    return null;
  }

  return null;
}

/**
 * Resolves the canonical media_provider contract ("supabase" | "embed" | "cloudflare_stream")
 * from explicit DB columns or fallback media URLs.
 */
export function resolveMediaProvider(input: {
  mediaProvider?: string | null;
  mediaUrl?: string | null;
  externalVideoUrl?: string | null;
}): MediaProvider {
  if (input.mediaProvider === "cloudflare_stream") return "cloudflare_stream";
  if (input.mediaProvider === "embed") return "embed";
  if (isEmbedUrl(input.externalVideoUrl) || isEmbedUrl(input.mediaUrl)) return "embed";
  if (isCloudflareStreamUrl(input.externalVideoUrl) || isCloudflareStreamUrl(input.mediaUrl)) {
    return "cloudflare_stream";
  }
  return "supabase";
}

/**
 * Resolves safe playback parameters for TheaterPlayer without trusting unverified URLs.
 */
export function resolvePlaybackSource(input: {
  mediaProvider?: string | null;
  mediaUrl?: string | null;
  externalVideoUrl?: string | null;
  thumbnailUrl?: string | null;
}): WatchPlaybackResolution {
  const provider = resolveMediaProvider(input);
  const candidateEmbedUrl = input.externalVideoUrl || input.mediaUrl || null;
  const fallbackThumb = input.thumbnailUrl ?? null;

  if (provider === "embed") {
    const info = parseEmbedUrl(candidateEmbedUrl);
    if (!info || !isSafeEmbedIframeUrl(info.embedUrl)) {
      return {
        provider,
        kind: "offline",
        src: null,
        embedInfo: null,
        originalUrl: candidateEmbedUrl,
        thumbnailUrl: fallbackThumb,
        reason: candidateEmbedUrl ? "unsafe_url" : "missing",
      };
    }
    return {
      provider: "embed",
      kind: "embed",
      src: info.embedUrl,
      embedInfo: info,
      originalUrl: info.originalUrl,
      thumbnailUrl: fallbackThumb ?? info.thumbnailUrl ?? null,
    };
  }

  if (provider === "cloudflare_stream") {
    const streamSrc = input.externalVideoUrl || input.mediaUrl || null;
    if (!streamSrc || !isPlayableDirectMediaUrl(streamSrc)) {
      return {
        provider: "cloudflare_stream",
        kind: "offline",
        src: null,
        embedInfo: null,
        originalUrl: streamSrc,
        thumbnailUrl: fallbackThumb,
        reason: streamSrc ? "unsafe_url" : "missing",
      };
    }
    return {
      provider: "cloudflare_stream",
      kind: "video",
      src: streamSrc,
      embedInfo: null,
      originalUrl: streamSrc,
      thumbnailUrl: fallbackThumb,
    };
  }

  const videoSrc = input.mediaUrl || null;
  if (!videoSrc) {
    return {
      provider: "supabase",
      kind: "offline",
      src: null,
      embedInfo: null,
      originalUrl: null,
      thumbnailUrl: fallbackThumb,
      reason: "missing",
    };
  }

  if (!isPlayableDirectMediaUrl(videoSrc)) {
    return {
      provider: "supabase",
      kind: "offline",
      src: null,
      embedInfo: null,
      originalUrl: videoSrc,
      thumbnailUrl: fallbackThumb,
      reason: "unsafe_url",
    };
  }

  return {
    provider: "supabase",
    kind: "video",
    src: videoSrc,
    embedInfo: null,
    originalUrl: videoSrc,
    thumbnailUrl: fallbackThumb,
  };
}

export function parseLiveStreamStatus(raw: string | null | undefined): LiveStreamStatus | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "scheduled" || normalized === "live" || normalized === "ended") {
    return normalized;
  }
  return null;
}

export function normalizeLiveStreamStatus(
  raw: string | null | undefined,
  fallback: LiveStreamStatus = "scheduled",
): LiveStreamStatus {
  return parseLiveStreamStatus(raw) ?? fallback;
}

export function canTransitionLiveStreamStatus(
  from: LiveStreamStatus,
  to: LiveStreamStatus,
): boolean {
  if (from === "scheduled") return to === "live" || to === "ended";
  if (from === "live") return to === "ended";
  return false;
}

export function formatDurationSeconds(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const whole = Math.floor(seconds);
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
