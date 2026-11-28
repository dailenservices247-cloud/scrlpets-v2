import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye, Film, PawPrint, Tag, Tv } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { TheaterPlayer } from "@/components/watch/TheaterPlayer";
import { VideoViewTracker } from "@/components/watch/VideoViewTracker";
import { TipCreatorModal } from "@/components/watch/TipCreatorModal";
import { CreatorShopShelf } from "@/components/watch/CreatorShopShelf";
import { WatchSponsoredCard } from "@/components/watch/WatchSponsoredCard";
import { FormattedBody } from "@/components/feed/FormattedBody";
import { ContentOwnerActions } from "@/components/content/ContentOwnerActions";
import { ReportButton } from "@/components/social/ReportButton";
import { ReactionBar } from "@/components/social/ReactionBar";
import { SaveButton } from "@/components/social/SaveButton";
import { ShareButton } from "@/components/share/ShareButton";
import { FollowButton } from "@/components/social/FollowButton";
import { CommentThread } from "@/components/social/CommentThread";
import { getSessionUser } from "@/lib/auth/session";
import { loginHrefFor } from "@/lib/auth/redirect";
import { getManageableBrandIds } from "@/lib/brands/queries";
import { getReactionSummary, isSaved } from "@/lib/social/reactions";
import { getComments } from "@/lib/social/comments";
import { isFollowing } from "@/lib/social/follows";
import { isPaymentsEnabled } from "@/lib/orders/queries";
import { isStripeConfigured } from "@/lib/payments/stripe";
import { relativeTime } from "@/lib/feed/relative-time";
import { formatDurationSeconds, parseEmbedUrl } from "@/lib/media/embeds";
import { getCreatorWatchMonetizationData } from "@/lib/watch/monetization-queries";
import {
  getUpNextVideos,
  getWatchVideoById,
  watchVideoToFeedItem,
} from "@/lib/watch/queries";

export const dynamic = "force-dynamic";

export default async function LongVideoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tipped?: string; tip_cancelled?: string }>;
}) {
  const { id } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const video = await getWatchVideoById(id);
  if (!video || video.type !== "long_video") notFound();

  const user = await getSessionUser();
  const [
    upNext,
    reactions,
    saved,
    comments,
    manageableBrandIds,
    viewerFollowing,
    monetization,
    paymentsEnabled,
  ] = await Promise.all([
    getUpNextVideos(video, 8),
    getReactionSummary(video.id, user?.id),
    user ? isSaved(user.id, video.id) : Promise.resolve(false),
    getComments(video.id, user?.id),
    user ? getManageableBrandIds(user.id) : Promise.resolve([]),
    user && user.id !== video.author.id
      ? isFollowing(user.id, video.author.id)
      : Promise.resolve(false),
    getCreatorWatchMonetizationData(video.author.id),
    isPaymentsEnabled(),
  ]);
  const stripeConfigured = isStripeConfigured();

  const canManage =
    user?.id === video.author.id ||
    Boolean(video.brand && manageableBrandIds.includes(video.brand.id));

  const feedItem = watchVideoToFeedItem(video);
  const actorName =
    video.brand?.name ?? video.author.displayName ?? video.author.username;
  const actorHref = video.brand
    ? `/b/${video.brand.slug}?tab=videos`
    : `/u/${video.author.username}?tab=videos`;
  const actorAvatar = video.brand?.avatarUrl ?? video.author.avatarUrl;
  const personName = video.author.displayName ?? video.author.username;
  const embedInfo = parseEmbedUrl(video.externalVideoUrl || video.mediaUrl);
  const durationLabel = formatDurationSeconds(video.durationSeconds);

  return (
    <AppPage wide>
      <div className="pb-12" data-testid="destination-long_video">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/85 px-4 py-3 backdrop-blur">
          <Link
            href="/watch"
            className="inline-flex items-center gap-1.5 text-ui font-medium text-brand-link hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span>Watch Hub</span>
          </Link>
          <span className="text-micro font-mono uppercase tracking-wider text-muted-foreground">
            {embedInfo?.platformName ??
              (video.mediaProvider === "cloudflare_stream" ? "Cloudflare Stream" : "Scrlpets Theater")}
          </span>
        </div>

        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-3 py-5 sm:px-6 lg:flex-row lg:items-start">
          {/* Primary 16:9 Theater Column */}
          <div className="min-w-0 flex-1 space-y-4">
            <VideoViewTracker postId={video.id} />

            {(resolvedSearch.tipped === "1" || resolvedSearch.tip_cancelled === "1") && (
              <div
                data-testid="watch-tip-banner"
                className={
                  resolvedSearch.tipped === "1"
                    ? "rounded-2xl border border-secondary/45 bg-secondary/20 px-4 py-2.5 text-xs text-brand-spine"
                    : "rounded-2xl border border-amber-700/35 bg-amber-500/12 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
                }
              >
                {resolvedSearch.tipped === "1"
                  ? "Thank you for supporting this creator! Your tip is settling via Stripe."
                  : "Tip checkout was cancelled."}
              </div>
            )}

            <TheaterPlayer
              title={video.title ?? "Scrlpets Video"}
              mediaProvider={video.mediaProvider}
              mediaUrl={video.mediaUrl}
              externalVideoUrl={video.externalVideoUrl}
              thumbnailUrl={video.thumbnailUrl}
              durationSeconds={video.durationSeconds}
            />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-micro text-muted-foreground">
                <span
                  className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 font-medium text-foreground"
                  data-testid="content-type-long_video"
                >
                  Long Video
                </span>
                <span
                  className="inline-flex items-center gap-1 font-mono"
                  data-testid="watch-view-count"
                >
                  <Eye className="size-3.5" aria-hidden />
                  {video.viewCount.toLocaleString()} {video.viewCount === 1 ? "view" : "views"}
                </span>
                {durationLabel && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="font-mono">{durationLabel}</span>
                  </>
                )}
                <span aria-hidden>·</span>
                <time dateTime={video.createdAt}>{relativeTime(video.createdAt)}</time>
              </div>

              <h1
                className="font-serif text-title leading-snug text-foreground"
                data-testid="destination-heading"
              >
                {video.title ? (
                  <FormattedBody
                    content={video.title}
                    as="span"
                    className="whitespace-pre-wrap"
                    testId="destination-title-text"
                  />
                ) : (
                  "Untitled Video"
                )}
              </h1>

              {/* Creator / Channel Strip */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/65 p-3.5"
                data-testid="watch-creator-strip"
              >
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
                    {video.brand ? (
                      <p className="truncate text-xs text-muted-foreground">
                        Hosted by{" "}
                        <Link
                          href={`/u/${video.author.username}`}
                          className="hover:text-brand-link hover:underline"
                        >
                          {personName}
                        </Link>
                      </p>
                    ) : (
                      <p className="truncate text-xs text-muted-foreground">
                        @{video.author.username}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <TipCreatorModal
                    recipientId={video.author.id}
                    recipientName={actorName}
                    postId={video.id}
                    tipsEnabled={monetization.settings.tipsEnabled}
                    canReceivePayouts={monetization.canReceivePayouts}
                    paymentsEnabled={paymentsEnabled}
                    stripeConfigured={stripeConfigured}
                    signedIn={Boolean(user)}
                    isSelf={user?.id === video.author.id}
                  />
                  {user && user.id !== video.author.id && !video.brand && (
                    <FollowButton
                      targetProfileId={video.author.id}
                      initialFollowing={viewerFollowing}
                    />
                  )}
                  <Link
                    href={actorHref}
                    className="inline-flex min-h-9 items-center rounded-xl border border-input px-3 text-xs font-semibold text-brand-link transition hover:bg-muted"
                  >
                    Channel
                  </Link>
                </div>
              </div>

              {/* Linked Animal, Listing, and Group Chips */}
              {(video.creature || video.linkedListing || video.group) && (
                <div className="flex flex-wrap gap-2" data-testid="watch-linked-chips">
                  {video.creature && (
                    <Link
                      href={`/c/${video.creature.slug}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3 py-1 text-xs font-medium text-foreground transition hover:border-primary/50 hover:text-brand-link"
                    >
                      <PawPrint className="size-3.5 text-brand-link" aria-hidden />
                      <span>{video.creature.name}</span>
                      {video.creature.species && (
                        <span className="text-muted-foreground">· {video.creature.species}</span>
                      )}
                    </Link>
                  )}

                  {video.linkedListing && (
                    <Link
                      href={`/listing/${video.linkedListing.id}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-3 py-1 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
                    >
                      <Tag className="size-3.5" aria-hidden />
                      <span>{video.linkedListing.title}</span>
                      <span>
                        · ${(video.linkedListing.priceCents / 100).toLocaleString()}
                      </span>
                    </Link>
                  )}

                  {video.group && (
                    <Link
                      href={`/groups/${video.group.slug}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3 py-1 text-xs font-medium text-foreground transition hover:border-primary/50"
                    >
                      <span>{video.group.name}</span>
                    </Link>
                  )}
                </div>
              )}

              {/* Reactions, Share, Save, Owner/Report Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border/70 py-3">
                <ReactionBar
                  postId={video.id}
                  initialCounts={reactions.counts}
                  initialMine={reactions.mine}
                  signedIn={Boolean(user)}
                />
                <div className="flex items-center gap-2">
                  <ShareButton
                    url={`https://scrlpets.com/watch/${video.id}`}
                    title={video.title ?? "Watch on Scrlpets"}
                    mediaUrl={video.mediaUrl}
                    variant="outline"
                  />
                  {user && <SaveButton postId={video.id} initialSaved={saved} />}
                  {canManage ? (
                    <ContentOwnerActions item={feedItem} />
                  ) : (
                    user && <ReportButton targetKind="post" targetId={video.id} />
                  )}
                </div>
              </div>
            </div>

            <CreatorShopShelf
              products={monetization.shelfProducts}
              creatorName={actorName}
            />

            {monetization.sponsoredPromo && (
              <WatchSponsoredCard
                promo={monetization.sponsoredPromo}
                hostPostId={video.id}
              />
            )}

            <CommentThread
              postId={video.id}
              nodes={comments.nodes}
              count={comments.count}
              signedIn={Boolean(user)}
              commentsEnabled={video.commentsEnabled}
              loginHref={loginHrefFor(`/watch/${video.id}`)}
            />
          </div>

          {/* Up Next Sidebar */}
          <aside
            className="w-full shrink-0 space-y-3 lg:w-80 xl:w-96"
            aria-label="Up Next queue"
            data-testid="watch-up-next"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">Up Next</h2>
              <Link href="/watch" className="text-xs font-medium text-brand-link hover:underline">
                Browse Hub
              </Link>
            </div>

            {upNext.length === 0 ? (
              <div className="rounded-2xl border border-border/70 bg-card/50 p-5 text-center text-xs text-muted-foreground">
                No other videos queued yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {upNext.map((next) => {
                  const nextHref =
                    next.type === "reel" ? `/watch/reel/${next.id}` : `/watch/${next.id}`;
                  const nextEmbed = parseEmbedUrl(next.externalVideoUrl || next.mediaUrl);
                  const nextThumb = next.thumbnailUrl ?? nextEmbed?.thumbnailUrl ?? null;
                  const nextActor =
                    next.brand?.name ?? next.author.displayName ?? next.author.username;
                  const nextDur = formatDurationSeconds(next.durationSeconds);

                  return (
                    <Link
                      key={next.id}
                      href={nextHref}
                      className="group flex gap-3 rounded-xl border border-border/70 bg-card/60 p-2 transition hover:border-primary/50 hover:bg-card"
                      data-testid={`up-next-item-${next.id}`}
                    >
                      <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-black/90">
                        {nextThumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={nextThumb}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="grid size-full place-items-center bg-muted/40">
                            {next.type === "reel" ? (
                              <Film className="size-4 text-muted-foreground" aria-hidden />
                            ) : (
                              <Tv className="size-4 text-muted-foreground" aria-hidden />
                            )}
                          </div>
                        )}
                        <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-micro text-white">
                          {next.type === "reel" ? "Reel" : (nextDur ?? "Video")}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-foreground group-hover:text-brand-link">
                          {next.title || (next.type === "reel" ? "Untitled Reel" : "Untitled Video")}
                        </p>
                        <p className="mt-1 truncate text-micro text-muted-foreground">
                          {nextActor}
                        </p>
                        <p className="text-micro text-muted-foreground">
                          {relativeTime(next.createdAt)}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </div>
    </AppPage>
  );
}
