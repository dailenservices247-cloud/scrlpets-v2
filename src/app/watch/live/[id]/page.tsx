import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, PawPrint, Radio, Tag } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { TheaterPlayer } from "@/components/watch/TheaterPlayer";
import { LiveStreamCard } from "@/components/watch/LiveStreamCard";
import { LiveStatusControls } from "@/components/watch/GoLiveForm";
import { ShareButton } from "@/components/share/ShareButton";
import { getSessionUser } from "@/lib/auth/session";
import { getManageableBrandIds } from "@/lib/brands/queries";
import { getLiveStreamById, listLiveStreams } from "@/lib/watch/queries";
import { relativeTime } from "@/lib/feed/relative-time";

export const dynamic = "force-dynamic";

export default async function LiveStreamDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const stream = await getLiveStreamById(id);
  if (!stream) notFound();

  const user = await getSessionUser();
  const [otherStreams, manageableBrandIds] = await Promise.all([
    listLiveStreams({ status: "all", limit: 8 }),
    user ? getManageableBrandIds(user.id) : Promise.resolve([]),
  ]);

  const queue = otherStreams.filter((s) => s.id !== stream.id).slice(0, 6);
  const canManage = Boolean(
    user &&
      (user.id === stream.hostId ||
        (stream.brand && manageableBrandIds.includes(stream.brand.id))),
  );

  const actorName = stream.brand?.name ?? stream.host.displayName ?? stream.host.username;
  const actorHref = stream.brand
    ? `/b/${stream.brand.slug}?tab=videos`
    : `/u/${stream.host.username}?tab=videos`;
  const actorAvatar = stream.brand?.avatarUrl ?? stream.host.avatarUrl;
  const hostName = stream.host.displayName ?? stream.host.username;

  return (
    <AppPage wide>
      <div className="pb-12" data-testid="watch-live-detail">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/85 px-4 py-3 backdrop-blur">
          <Link
            href="/watch?tab=live"
            className="inline-flex items-center gap-1.5 text-ui font-medium text-brand-link hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span>All Live Streams</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 text-micro font-mono uppercase tracking-wider text-muted-foreground">
            <Radio className="size-3.5 text-brand-link" aria-hidden />
            <span>{stream.status}</span>
          </span>
        </div>

        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-3 py-5 sm:px-6 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 space-y-4">
            <TheaterPlayer
              title={stream.title}
              mediaProvider={stream.mediaProvider}
              externalVideoUrl={stream.streamUrl}
              thumbnailUrl={stream.thumbnailUrl}
              liveStatus={stream.status}
              scheduledFor={stream.scheduledFor}
            />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {stream.status === "live" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-0.5 text-micro font-bold uppercase tracking-wider text-primary-foreground">
                    <span className="size-1.5 rounded-full bg-primary-foreground" aria-hidden />
                    Live Now
                  </span>
                ) : stream.status === "scheduled" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/60 px-2.5 py-0.5 text-micro font-semibold text-foreground">
                    <CalendarClock className="size-3" aria-hidden />
                    {stream.scheduledFor
                      ? `Scheduled · ${new Date(stream.scheduledFor).toLocaleString()}`
                      : "Scheduled"}
                  </span>
                ) : (
                  <span className="rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5 text-micro font-medium text-muted-foreground">
                    Broadcast Ended
                  </span>
                )}
                <span className="text-micro text-muted-foreground">
                  Created {relativeTime(stream.createdAt)}
                </span>
              </div>

              <h1 className="font-serif text-display leading-tight text-foreground">
                {stream.title}
              </h1>

              {stream.description && (
                <p className="whitespace-pre-wrap text-body leading-relaxed text-muted-foreground">
                  {stream.description}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/65 p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <Link href={actorHref} className="shrink-0">
                    {actorAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={actorAvatar}
                        alt=""
                        className="size-11 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="grid size-11 place-items-center rounded-full bg-primary/20 text-base font-semibold text-brand-link"
                        aria-hidden
                      >
                        {actorName.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </Link>
                  <div className="min-w-0">
                    <Link
                      href={actorHref}
                      className="block truncate text-sm font-semibold text-foreground hover:text-brand-link hover:underline"
                    >
                      {actorName}
                    </Link>
                    {stream.brand ? (
                      <p className="truncate text-xs text-muted-foreground">
                        Hosted by{" "}
                        <Link
                          href={`/u/${stream.host.username}`}
                          className="hover:text-brand-link hover:underline"
                        >
                          {hostName}
                        </Link>
                      </p>
                    ) : (
                      <p className="truncate text-xs text-muted-foreground">
                        @{stream.host.username}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ShareButton
                    url={`https://scrlpets.com/watch/live/${stream.id}`}
                    title={stream.title}
                    mediaUrl={stream.thumbnailUrl}
                    variant="outline"
                  />
                  {canManage && (
                    <LiveStatusControls streamId={stream.id} status={stream.status} />
                  )}
                </div>
              </div>

              {(stream.creature || stream.linkedListing) && (
                <div className="flex flex-wrap gap-2">
                  {stream.creature && (
                    <Link
                      href={`/c/${stream.creature.slug}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3 py-1 text-xs font-medium text-foreground transition hover:border-primary/50 hover:text-brand-link"
                    >
                      <PawPrint className="size-3.5 text-brand-link" aria-hidden />
                      <span>{stream.creature.name}</span>
                    </Link>
                  )}
                  {stream.linkedListing && (
                    <Link
                      href={`/listing/${stream.linkedListing.id}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-3 py-1 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
                    >
                      <Tag className="size-3.5" aria-hidden />
                      <span>{stream.linkedListing.title}</span>
                      <span>
                        · ${(stream.linkedListing.priceCents / 100).toLocaleString()}
                      </span>
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>

          <aside className="w-full shrink-0 space-y-3 lg:w-80 xl:w-96" aria-label="More streams">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">More Broadcasts</h2>
              <Link
                href="/compose?mode=live"
                className="text-xs font-medium text-brand-link hover:underline"
              >
                Go Live
              </Link>
            </div>
            {queue.length === 0 ? (
              <div className="rounded-2xl border border-border/70 bg-card/50 p-5 text-center text-xs text-muted-foreground">
                No other broadcasts scheduled right now.
              </div>
            ) : (
              <div className="grid gap-3">
                {queue.map((item) => (
                  <LiveStreamCard key={item.id} stream={item} />
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
    </AppPage>
  );
}
