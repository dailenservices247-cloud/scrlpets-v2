import Link from "next/link";
import { CalendarClock, Radio, Tv } from "lucide-react";
import type { LiveStreamItem } from "@/lib/watch/queries";
import { parseEmbedUrl } from "@/lib/media/embeds";

export function LiveStreamCard({ stream }: { stream: LiveStreamItem }) {
  const actorName = stream.brand?.name ?? stream.host.displayName ?? stream.host.username;
  const actorAvatar = stream.brand?.avatarUrl ?? stream.host.avatarUrl;
  const embedInfo = stream.streamUrl ? parseEmbedUrl(stream.streamUrl) : null;
  const thumb = stream.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;

  const statusBadge =
    stream.status === "live"
      ? {
          label: "LIVE NOW",
          cls: "bg-primary text-primary-foreground",
        }
      : stream.status === "scheduled"
        ? {
            label: stream.scheduledFor
              ? `Scheduled · ${new Date(stream.scheduledFor).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}`
              : "Scheduled",
            cls: "bg-secondary/90 text-secondary-foreground",
          }
        : {
            label: "Ended",
            cls: "bg-black/75 text-white/85",
          };

  return (
    <Link
      href={`/watch/live/${stream.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/70 transition hover:border-primary/50 hover:shadow-md"
      data-testid={`live-stream-card-${stream.id}`}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-black/90">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumb}
            alt={stream.title}
            className="size-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-card via-muted/40 to-background p-4 text-center">
            <Radio className="size-8 text-brand-link" aria-hidden />
            <span className="text-micro font-medium text-muted-foreground">
              {embedInfo?.platformName ?? "Live Broadcast"}
            </span>
          </div>
        )}

        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-micro font-bold uppercase tracking-wider shadow-sm ${statusBadge.cls}`}
          >
            {stream.status === "live" ? (
              <span className="size-1.5 rounded-full bg-primary-foreground" aria-hidden />
            ) : stream.status === "scheduled" ? (
              <CalendarClock className="size-3" aria-hidden />
            ) : (
              <Tv className="size-3" aria-hidden />
            )}
            <span>{statusBadge.label}</span>
          </span>

          {embedInfo && (
            <span className="rounded-full bg-black/70 px-2 py-0.5 text-micro font-medium text-white/90 backdrop-blur-sm">
              {embedInfo.platformName}
            </span>
          )}
        </div>
      </div>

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
              {stream.title}
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{actorName}</p>
          </div>
        </div>

        {stream.creature && (
          <div className="mt-auto pt-1">
            <span className="inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-micro font-medium text-foreground">
              {stream.creature.name}
              {stream.creature.species ? ` · ${stream.creature.species}` : ""}
            </span>
          </div>
        )}
      </div>
    </Link>
  );
}
