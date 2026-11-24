"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ExternalLink, Play, Radio, VideoOff } from "lucide-react";
import {
  formatDurationSeconds,
  isSafeEmbedIframeUrl,
  resolvePlaybackSource,
  type LiveStreamStatus,
  type MediaProvider,
} from "@/lib/media/embeds";
import { cn } from "@/lib/utils";

type TheaterPlayerProps = {
  title: string;
  mediaProvider?: MediaProvider | string | null;
  mediaUrl?: string | null;
  externalVideoUrl?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  liveStatus?: LiveStreamStatus | null;
  scheduledFor?: string | null;
  className?: string;
};

export function TheaterPlayer({
  title,
  mediaProvider,
  mediaUrl,
  externalVideoUrl,
  thumbnailUrl,
  durationSeconds,
  liveStatus,
  scheduledFor,
  className,
}: TheaterPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [embedStarted, setEmbedStarted] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  const playback = resolvePlaybackSource({
    mediaProvider,
    mediaUrl,
    externalVideoUrl,
    thumbnailUrl,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.error) {
      setVideoFailed(true);
    }
  }, [playback.src]);

  const durationLabel = formatDurationSeconds(durationSeconds);
  const isScheduledWaiting = liveStatus === "scheduled" && playback.kind === "offline";

  if (playback.kind === "offline") {
    return (
      <div
        className={cn(
          "relative aspect-video w-full overflow-hidden rounded-2xl border border-border/80 bg-black/90 text-white shadow-lg",
          className,
        )}
        data-testid={isScheduledWaiting ? "theater-scheduled-placeholder" : "theater-offline-fallback"}
      >
        {playback.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={playback.thumbnailUrl}
            alt={title}
            className="absolute inset-0 size-full object-cover opacity-35"
          />
        )}
        <div className="relative z-10 flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="grid size-14 place-items-center rounded-full border border-white/20 bg-white/10">
            {isScheduledWaiting ? (
              <Radio className="size-6 text-white" aria-hidden />
            ) : (
              <VideoOff className="size-6 text-white/80" aria-hidden />
            )}
          </span>
          <div className="max-w-md space-y-1">
            <p className="text-base font-semibold text-white">
              {isScheduledWaiting
                ? "Broadcast scheduled"
                : liveStatus === "ended"
                  ? "Broadcast has ended"
                  : "Video stream unavailable"}
            </p>
            <p className="text-xs leading-relaxed text-white/75">
              {isScheduledWaiting && scheduledFor
                ? `Scheduled for ${new Date(scheduledFor).toLocaleString()}. Check back when the host goes live.`
                : playback.reason === "unsafe_url"
                  ? "This stream URL is not from an approved media provider and was blocked for safety."
                  : "This media source is currently offline or has not been published yet."}
            </p>
          </div>
          {playback.originalUrl && playback.reason !== "unsafe_url" && (
            <a
              href={playback.originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <span>Open source link</span>
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (playback.kind === "embed" && playback.embedInfo && isSafeEmbedIframeUrl(playback.src)) {
    const info = playback.embedInfo;
    const iframeSrc =
      info.provider === "youtube" && embedStarted
        ? `${info.embedUrl}${info.embedUrl.includes("?") ? "&" : "?"}autoplay=1`
        : info.embedUrl;

    return (
      <div
        className={cn(
          "relative aspect-video w-full overflow-hidden rounded-2xl border border-border/80 bg-black shadow-lg",
          className,
        )}
        data-testid="theater-player"
      >
        <div className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          {liveStatus === "live" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-micro font-bold uppercase tracking-wider text-primary-foreground shadow">
              <span className="size-1.5 rounded-full bg-primary-foreground" aria-hidden />
              Live
            </span>
          )}
          {durationLabel && (
            <span className="rounded-full bg-black/75 px-2.5 py-1 font-mono text-micro text-white backdrop-blur-sm">
              {durationLabel}
            </span>
          )}
        </div>

        <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-micro text-white/90 backdrop-blur-md ring-1 ring-white/10">
          <span className="font-medium">{info.platformName}</span>
          <a
            href={info.originalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/70 transition hover:text-white"
            aria-label={`Open on ${info.platformName}`}
            title={`Open on ${info.platformName}`}
          >
            <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>

        {playback.thumbnailUrl && !embedStarted ? (
          <div className="relative size-full" data-testid="embed-player">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={playback.thumbnailUrl}
              alt={title}
              className="size-full object-cover"
            />
            <button
              type="button"
              onClick={() => setEmbedStarted(true)}
              className="group absolute inset-0 grid place-items-center bg-black/35 transition hover:bg-black/45"
              aria-label={`Play ${title}`}
              data-testid="theater-embed-play"
            >
              <span className="grid size-16 place-items-center rounded-full bg-white/95 text-black shadow-xl transition group-hover:scale-105">
                <Play className="ml-0.5 size-7 fill-current" aria-hidden />
              </span>
            </button>
          </div>
        ) : (
          <iframe
            src={iframeSrc}
            title={title || info.platformName}
            className="size-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
            loading="lazy"
            data-testid="theater-iframe"
          />
        )}
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)} data-testid="theater-player">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-border/80 bg-black shadow-lg">
        {(liveStatus === "live" || durationLabel) && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2">
            {liveStatus === "live" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-micro font-bold uppercase tracking-wider text-primary-foreground shadow">
                <span className="size-1.5 rounded-full bg-primary-foreground" aria-hidden />
                Live
              </span>
            )}
            {durationLabel && (
              <span className="rounded-full bg-black/75 px-2.5 py-1 font-mono text-micro text-white">
                {durationLabel}
              </span>
            )}
          </div>
        )}
        <video
          ref={videoRef}
          src={playback.src ?? undefined}
          poster={playback.thumbnailUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
          className="size-full bg-black object-contain"
          data-testid="player-video"
        />
      </div>

      {videoFailed && (
        <div
          className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          role="status"
          data-testid="theater-offline-notice"
        >
          <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
          <span>
            Playback could not start from this media source. Check your connection or try opening the clip directly.
          </span>
        </div>
      )}
    </div>
  );
}
