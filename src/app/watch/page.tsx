import Link from "next/link";
import { Film, Play, Radio, Tv, UsersRound, Video } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { LiveStreamCard } from "@/components/watch/LiveStreamCard";
import { WatchHubTabs } from "@/components/watch/WatchHubTabs";
import { normalizeWatchHubTab } from "@/lib/watch/tabs";
import { getWatchHubData, type WatchVideoItem } from "@/lib/watch/queries";
import { formatDurationSeconds, parseEmbedUrl } from "@/lib/media/embeds";
import { isVideoUrl } from "@/lib/media/media-kind";
import { relativeTime } from "@/lib/feed/relative-time";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Watch Hub",
  description: "Reels, long-form videos, live streams, and animal creator channels on Scrlpets.",
};

function VideoThumbnail({ video }: { video: WatchVideoItem }) {
  const embedInfo = parseEmbedUrl(video.externalVideoUrl || video.mediaUrl);
  const thumb = video.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;
  const durationLabel = formatDurationSeconds(video.durationSeconds);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black/90">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb}
          alt={video.title ?? "Video thumbnail"}
          className="size-full object-cover transition duration-300 group-hover:scale-105"
        />
      ) : isVideoUrl(video.mediaUrl) ? (
        <video
          src={video.mediaUrl!}
          className="size-full object-cover"
          muted
          playsInline
          preload="metadata"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-gradient-to-br from-card to-muted/60">
          <Tv className="size-8 text-muted-foreground/50" aria-hidden />
        </div>
      )}

      <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
        <span className="grid size-12 place-items-center rounded-full bg-black/75 text-white shadow-lg">
          <Play className="ml-0.5 size-5 fill-current" aria-hidden />
        </span>
      </div>

      <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2">
        <span className="rounded-md bg-black/75 px-2 py-0.5 text-micro font-medium text-white backdrop-blur-sm">
          {embedInfo?.platformName ??
            (video.mediaProvider === "cloudflare_stream" ? "HD Stream" : "Scrlpets Video")}
        </span>
        {durationLabel && (
          <span className="rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-micro text-white">
            {durationLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function LongVideoGridCard({ video }: { video: WatchVideoItem }) {
  const actorName =
    video.brand?.name ?? video.author.displayName ?? video.author.username;
  const actorAvatar = video.brand?.avatarUrl ?? video.author.avatarUrl;

  return (
    <Link
      href={`/watch/${video.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/75 transition hover:border-primary/50 hover:shadow-md"
      data-testid={`video-card-${video.id}`}
    >
      <VideoThumbnail video={video} />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-start gap-2.5">
          {actorAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={actorAvatar}
              alt=""
              className="size-8 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span
              className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/20 text-xs font-semibold text-brand-link"
              aria-hidden
            >
              {actorName.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-foreground group-hover:text-brand-link">
              {video.title || "Untitled Video"}
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {actorName} · {relativeTime(video.createdAt)}
            </p>
          </div>
        </div>
        {video.creature && (
          <div className="mt-auto pt-1">
            <span className="inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-micro font-medium text-foreground">
              {video.creature.name}
            </span>
          </div>
        )}
      </div>
    </Link>
  );
}

function ReelGridCard({ reel }: { reel: WatchVideoItem }) {
  const embedInfo = parseEmbedUrl(reel.externalVideoUrl || reel.mediaUrl);
  const thumb = reel.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;

  return (
    <Link
      key={reel.id}
      href={`/watch/reel/${reel.id}`}
      className="group relative aspect-[9/16] overflow-hidden rounded-2xl border border-border/80 bg-muted/40 shadow-xs transition hover:border-primary/50 hover:shadow-md"
      data-testid={`reel-card-${reel.id}`}
    >
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb}
          alt={reel.title || "Reel"}
          className="size-full object-cover transition duration-300 group-hover:scale-105"
        />
      ) : isVideoUrl(reel.mediaUrl) ? (
        <video
          src={reel.mediaUrl!}
          className="size-full object-cover transition duration-300 group-hover:scale-105"
          muted
          playsInline
          preload="metadata"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-gradient-to-b from-card to-muted/80 p-4 text-center">
          <Film className="size-8 text-muted-foreground/40" aria-hidden />
        </div>
      )}

      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

      <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
        <span className="grid size-12 place-items-center rounded-full bg-white/25 text-white shadow-lg backdrop-blur-md">
          <Play className="ml-0.5 size-6 fill-white" aria-hidden />
        </span>
      </div>

      <div className="absolute inset-x-0 bottom-0 space-y-1 p-3">
        <p className="line-clamp-2 text-xs font-semibold text-white drop-shadow-sm">
          {reel.title || "Untitled Reel"}
        </p>
        <div className="flex items-center justify-between gap-1 text-micro text-white/80">
          <span className="truncate">@{reel.author.username}</span>
          {reel.creature && (
            <span className="inline-flex items-center gap-1 rounded-md bg-white/20 px-1.5 py-0.5 text-micro font-medium text-white backdrop-blur-sm">
              {reel.creature.name}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default async function WatchPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const activeTab = normalizeWatchHubTab(tab);
  const { videos, reels, longVideos, streams, channels } = await getWatchHubData().catch(() => ({
    videos: [],
    reels: [],
    longVideos: [],
    streams: [],
    channels: [],
  }));

  const liveNow = streams.filter((s) => s.status === "live");
  const scheduledStreams = streams.filter((s) => s.status === "scheduled");
  const pastStreams = streams.filter((s) => s.status === "ended");

  return (
    <AppPage wide>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-3 py-4 sm:px-6">
        <header className="flex flex-col justify-between gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/15 text-brand-link">
              <Tv className="size-5" aria-hidden />
            </span>
            <div>
              <p className="eyebrow">Video &amp; Broadcasts</p>
              <h1 className="font-serif text-display tracking-tight text-foreground">
                Watch Hub
              </h1>
              <p className="text-xs text-muted-foreground">
                Reels, widescreen care guides, live streams, and verified breeder channels
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/compose?mode=reel"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-input px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted"
              data-testid="watch-create-reel-btn"
            >
              <Film className="size-4 text-brand-link" aria-hidden />
              <span>Create Reel</span>
            </Link>
            <Link
              href="/compose?mode=long_video"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary/15 px-3.5 py-2 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
              data-testid="watch-create-video-btn"
            >
              <Video className="size-4" aria-hidden />
              <span>Publish Video</span>
            </Link>
            <Link
              href="/compose?mode=live"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
              data-testid="watch-go-live-btn"
            >
              <Radio className="size-4" aria-hidden />
              <span>Go Live</span>
            </Link>
          </div>
        </header>

        <WatchHubTabs
          activeTab={activeTab}
          counts={{
            all: videos.length + streams.length,
            reels: reels.length,
            videos: longVideos.length,
            live: streams.length,
            channels: channels.length,
          }}
        />

        {(activeTab === "all" || activeTab === "live") && (
          <section className="space-y-4" data-testid="watch-live-section">
            {(liveNow.length > 0 || scheduledStreams.length > 0 || activeTab === "live") && (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio className="size-4 text-brand-link" aria-hidden />
                  <h2 className="text-sm font-bold text-foreground">
                    {activeTab === "live" ? "Live & Scheduled Broadcasts" : "Live Now & Upcoming"}
                  </h2>
                </div>
                {activeTab === "all" && streams.length > 0 && (
                  <Link href="/watch?tab=live" className="text-xs font-medium text-brand-link hover:underline">
                    View all streams →
                  </Link>
                )}
              </div>
            )}

            {liveNow.length === 0 && scheduledStreams.length === 0 && activeTab === "live" && pastStreams.length === 0 ? (
              <div className="premium-panel rounded-2xl p-8 text-center">
                <Radio className="mx-auto size-10 text-muted-foreground/40" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-foreground">
                  No live broadcasts active right now
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Start a live kennel tour, Q&amp;A, or training stream using YouTube Live, Twitch, or Facebook.
                </p>
                <Link
                  href="/compose?mode=live"
                  className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
                >
                  <Radio className="size-4" aria-hidden />
                  <span>Go Live or Schedule</span>
                </Link>
              </div>
            ) : (
              <>
                {(liveNow.length > 0 || scheduledStreams.length > 0) && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {(activeTab === "all" ? [...liveNow, ...scheduledStreams].slice(0, 3) : [...liveNow, ...scheduledStreams]).map((stream) => (
                      <LiveStreamCard key={stream.id} stream={stream} />
                    ))}
                  </div>
                )}

                {activeTab === "live" && pastStreams.length > 0 && (
                  <div className="space-y-3 pt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Past Broadcasts
                    </h3>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {pastStreams.map((stream) => (
                        <LiveStreamCard key={stream.id} stream={stream} />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {(activeTab === "all" || activeTab === "videos") && (
          <section className="space-y-4" data-testid="watch-long-videos-section">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">Long Videos (16:9)</h2>
              <span className="text-micro text-muted-foreground">
                {longVideos.length} {longVideos.length === 1 ? "video" : "videos"}
              </span>
            </div>

            {longVideos.length === 0 ? (
              activeTab === "videos" ? (
                <div className="premium-panel rounded-2xl p-8 text-center">
                  <Tv className="mx-auto size-10 text-muted-foreground/40" aria-hidden />
                  <h3 className="mt-3 text-base font-semibold text-foreground">No long videos published yet</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Publish a 16:9 training tutorial, kennel walkthrough, or YouTube video link.
                  </p>
                  <Link
                    href="/compose?mode=long_video"
                    className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
                  >
                    <Video className="size-4" aria-hidden />
                    <span>Publish Long Video</span>
                  </Link>
                </div>
              ) : null
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(activeTab === "all" ? longVideos.slice(0, 6) : longVideos).map((video) => (
                  <LongVideoGridCard key={video.id} video={video} />
                ))}
              </div>
            )}
          </section>
        )}

        {(activeTab === "all" || activeTab === "reels") && (
          <section className="space-y-4" data-testid="watch-reels-section">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">Community Reels (9:16)</h2>
              <span className="text-micro text-muted-foreground">
                {reels.length} {reels.length === 1 ? "reel" : "reels"}
              </span>
            </div>

            {reels.length === 0 ? (
              <div className="premium-panel rounded-2xl p-8 text-center">
                <Film className="mx-auto size-10 text-muted-foreground/40" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-foreground">No reels shared yet</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Share a vertical video clip or social video link from the composer to appear here.
                </p>
                <Link
                  href="/compose?mode=reel"
                  className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
                >
                  <Video className="size-4" aria-hidden />
                  <span>Share Video Clip</span>
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {reels.map((reel) => (
                  <ReelGridCard key={reel.id} reel={reel} />
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === "channels" && (
          <section className="space-y-4" data-testid="watch-channels-section">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">Creator &amp; Establishment Channels</h2>
              <span className="text-micro text-muted-foreground">
                {channels.length} {channels.length === 1 ? "channel" : "channels"}
              </span>
            </div>

            {channels.length === 0 ? (
              <div className="premium-panel rounded-2xl p-8 text-center">
                <UsersRound className="mx-auto size-10 text-muted-foreground/40" aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-foreground">No video channels yet</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Creators and brands appear here as soon as they share reels, videos, or live streams.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {channels.map((channel) => (
                  <Link
                    key={channel.key}
                    href={channel.href}
                    className="premium-panel flex items-center gap-3 rounded-2xl p-4 transition hover:border-primary/50"
                    data-testid="watch-channel-card"
                  >
                    {channel.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={channel.avatarUrl}
                        alt=""
                        className="size-12 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/20 text-base font-semibold text-brand-link"
                        aria-hidden
                      >
                        {channel.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-foreground">{channel.name}</p>
                        {channel.liveCount > 0 && (
                          <span className="rounded-full bg-primary px-2 py-0.5 text-micro font-bold uppercase text-primary-foreground">
                            Live
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{channel.handle}</p>
                      <p className="mt-1 text-micro text-muted-foreground">
                        {channel.videoCount} {channel.videoCount === 1 ? "video" : "videos"}
                        {channel.kind === "brand" ? " · Brand Channel" : " · Creator"}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </AppPage>
  );
}
