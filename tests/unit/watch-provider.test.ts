import { describe, expect, it } from "vitest";
import {
  ALLOWED_EMBED_FRAME_ORIGINS,
  canTransitionLiveStreamStatus,
  formatDurationSeconds,
  isCloudflareStreamUrl,
  isEmbedUrl,
  isSafeEmbedIframeUrl,
  normalizeLiveStreamStatus,
  parseEmbedUrl,
  parseLiveStreamStatus,
  resolveMediaProvider,
  resolvePlaybackSource,
} from "@/lib/media/embeds";

describe("watch provider & embed URL safety", () => {
  it("blocks dangerous schemes, credentialed URLs, and domain-spoofing embeds", () => {
    const unsafeUrls = [
      "javascript:alert(1)",
      "javascript:alert(1)//https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "data:text/html,<script>alert(1)</script>",
      "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://evil.com/redirect?to=https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://evil-tiktok.com/@creator/video/7123456789012345678",
      "https://www.twitch.tv/directory",
      "https://www.twitch.tv/settings",
      "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ];

    for (const url of unsafeUrls) {
      expect(isEmbedUrl(url), `expected unsafe URL to fail: ${url}`).toBe(false);
      expect(parseEmbedUrl(url)).toBeNull();
    }
  });

  it("enforces strict CSP-allowlisted origins for iframe src URLs", () => {
    for (const origin of ALLOWED_EMBED_FRAME_ORIGINS) {
      expect(isSafeEmbedIframeUrl(`${origin}/embed/test`)).toBe(true);
    }

    expect(isSafeEmbedIframeUrl("http://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe(false);
    expect(isSafeEmbedIframeUrl("https://evil.com/embed/dQw4w9WgXcQ")).toBe(false);
    expect(isSafeEmbedIframeUrl("https://user:pass@www.youtube-nocookie.com/embed/abc")).toBe(false);
    expect(isSafeEmbedIframeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeEmbedIframeUrl(null)).toBe(false);
  });

  it("supports Twitch VODs alongside live channels", () => {
    const vod = parseEmbedUrl("https://www.twitch.tv/videos/2145678901");
    expect(vod).not.toBeNull();
    expect(vod?.provider).toBe("twitch");
    expect(vod?.kind).toBe("video");
    expect(vod?.videoId).toBe("2145678901");
    expect(isSafeEmbedIframeUrl(vod?.embedUrl)).toBe(true);

    const live = parseEmbedUrl("https://www.twitch.tv/canecorsokennel");
    expect(live).not.toBeNull();
    expect(live?.kind).toBe("stream");
    expect(isSafeEmbedIframeUrl(live?.embedUrl)).toBe(true);
  });

  it("resolves media_provider across supabase, embed, and cloudflare_stream", () => {
    expect(resolveMediaProvider({ mediaUrl: "https://proj.supabase.co/storage/v1/object/public/media/clip.mp4" })).toBe("supabase");
    expect(resolveMediaProvider({ mediaUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" })).toBe("embed");
    expect(resolveMediaProvider({ externalVideoUrl: "https://www.tiktok.com/@user/video/7123456789012345678" })).toBe("embed");
    expect(resolveMediaProvider({ mediaProvider: "cloudflare_stream", externalVideoUrl: "https://customer-abc.cloudflarestream.com/123/manifest/video.m3u8" })).toBe("cloudflare_stream");
    expect(resolveMediaProvider({ externalVideoUrl: "https://iframe.videodelivery.net/abc123" })).toBe("cloudflare_stream");
    expect(isCloudflareStreamUrl("https://customer-xyz.cloudflarestream.com/abc/downloads/default.mp4")).toBe(true);
  });

  it("resolves playback sources and falls back honestly on missing or unsafe sources", () => {
    const ytPlayback = resolvePlaybackSource({
      mediaProvider: "embed",
      externalVideoUrl: "https://youtu.be/dQw4w9WgXcQ",
    });
    expect(ytPlayback.kind).toBe("embed");
    expect(ytPlayback.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
    expect(ytPlayback.thumbnailUrl).toBe("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg");

    const supabasePlayback = resolvePlaybackSource({
      mediaProvider: "supabase",
      mediaUrl: "https://proj.supabase.co/storage/v1/object/public/media/u1/clip.mp4",
    });
    expect(supabasePlayback.kind).toBe("video");
    expect(supabasePlayback.provider).toBe("supabase");

    const unsafeEmbedFallback = resolvePlaybackSource({
      mediaProvider: "embed",
      externalVideoUrl: "https://evil.com/watch?v=dQw4w9WgXcQ",
    });
    expect(unsafeEmbedFallback.kind).toBe("offline");
    expect(unsafeEmbedFallback.src).toBeNull();
    expect(unsafeEmbedFallback.reason).toBe("unsafe_url");

    const missingFallback = resolvePlaybackSource({
      mediaProvider: "supabase",
      mediaUrl: null,
    });
    expect(missingFallback.kind).toBe("offline");
    expect(missingFallback.reason).toBe("missing");
  });

  it("parses and transitions live stream statuses safely", () => {
    expect(parseLiveStreamStatus("LIVE")).toBe("live");
    expect(parseLiveStreamStatus(" scheduled ")).toBe("scheduled");
    expect(parseLiveStreamStatus("ended")).toBe("ended");
    expect(parseLiveStreamStatus("paused")).toBeNull();
    expect(parseLiveStreamStatus("")).toBeNull();

    expect(normalizeLiveStreamStatus("unknown", "scheduled")).toBe("scheduled");
    expect(normalizeLiveStreamStatus("live", "scheduled")).toBe("live");

    expect(canTransitionLiveStreamStatus("scheduled", "live")).toBe(true);
    expect(canTransitionLiveStreamStatus("scheduled", "ended")).toBe(true);
    expect(canTransitionLiveStreamStatus("live", "ended")).toBe(true);
    expect(canTransitionLiveStreamStatus("live", "scheduled")).toBe(false);
    expect(canTransitionLiveStreamStatus("ended", "live")).toBe(false);
  });

  it("formats video durations cleanly", () => {
    expect(formatDurationSeconds(null)).toBeNull();
    expect(formatDurationSeconds(0)).toBeNull();
    expect(formatDurationSeconds(-5)).toBeNull();
    expect(formatDurationSeconds(45)).toBe("0:45");
    expect(formatDurationSeconds(125)).toBe("2:05");
    expect(formatDurationSeconds(3665)).toBe("1:01:05");
  });
});
