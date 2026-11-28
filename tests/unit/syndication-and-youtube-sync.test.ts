import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseYouTubeAtomFeed,
  resolveYouTubeSource,
} from "@/lib/syndication/youtube-sync";

describe("YouTube Atom sync & social webhook dispatcher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("resolves channel IDs, channel URLs, watch links, and Shorts cleanly", () => {
    const bareId = resolveYouTubeSource("UC_x5XG1OV2P6uZZ5FSM9Ttw");
    expect(bareId).toEqual({
      kind: "atom_feed",
      channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
      feedUrl: "https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
    });

    const chanUrl = resolveYouTubeSource("https://www.youtube.com/channel/UC1234567890abcdef");
    expect(chanUrl?.kind).toBe("atom_feed");

    const shortUrl = resolveYouTubeSource("https://youtube.com/shorts/dQw4w9WgXcQ");
    expect(shortUrl).toEqual({
      kind: "single_video",
      videoId: "dQw4w9WgXcQ",
      watchUrl: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    });

    expect(resolveYouTubeSource("http://localhost/feed")).toBeNull();
  });

  it("parses public YouTube Atom XML feeds including Shorts classification", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>Pack Training Studio</title>
        <yt:channelId>UC_pack123</yt:channelId>
        <entry>
          <yt:videoId>vid_long_1</yt:videoId>
          <title>Recall Foundation &amp; Heelwork</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=vid_long_1"/>
          <published>2026-11-20T12:00:00+00:00</published>
          <media:description>Positive reinforcement steps.</media:description>
          <media:thumbnail url="https://i.ytimg.com/vi/vid_long_1/hqdefault.jpg"/>
        </entry>
        <entry>
          <yt:videoId>vid_short_2</yt:videoId>
          <title>Crate Games #shorts</title>
          <link rel="alternate" href="https://www.youtube.com/shorts/vid_short_2"/>
          <published>2026-11-21T12:00:00+00:00</published>
        </entry>
      </feed>`;

    const parsed = parseYouTubeAtomFeed(xml);
    expect(parsed.channelTitle).toBe("Pack Training Studio");
    expect(parsed.channelId).toBe("UC_pack123");
    expect(parsed.videos).toHaveLength(2);
    expect(parsed.videos[0]).toMatchObject({
      videoId: "vid_long_1",
      title: "Recall Foundation & Heelwork",
      isShort: false,
    });
    expect(parsed.videos[1]).toMatchObject({
      videoId: "vid_short_2",
      isShort: true,
      watchUrl: "https://www.youtube.com/shorts/vid_short_2",
    });
  });
});
