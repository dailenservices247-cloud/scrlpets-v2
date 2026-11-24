import Link from "next/link";
import { notFound } from "next/navigation";
import { Film, Play, ShieldCheck, Tv } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { FeedList } from "@/components/feed/FeedList";
import { BrandProfileHeader } from "@/components/profile/BrandProfileHeader";
import { BrandGalleryStrip } from "./BrandGalleryStrip";
import { getSessionUser } from "@/lib/auth/session";
import {
  getBrandBySlug,
  getBrandRole,
  getPublicBrandTeam,
  listBrandCreatures,
  listBrandLitters,
  listBrandAlumni,
} from "@/lib/brands/queries";
import { BRAND_TYPE_OPTIONS } from "@/lib/brands/types";
import { getBrandFeed } from "@/lib/feed/query";
import { listBrandProducts } from "@/lib/shop/queries";
import { listBrandServices } from "@/lib/services/queries";
import { ProductCard } from "@/components/shop/ProductCard";
import { getProfileById } from "@/lib/profiles/queries";
import { getBrandKit, getBrandGallery } from "@/lib/brand-kit/queries";
import type { FeedItem } from "@/lib/feed/types";
import type { PhotoAlbum, PhotoItem } from "@/components/profile/PhotoGalleryModal";
import { listBrandVideosAndStreams } from "@/lib/watch/queries";
import { LiveStreamCard } from "@/components/watch/LiveStreamCard";
import { formatDurationSeconds, parseEmbedUrl } from "@/lib/media/embeds";
import { isVideoUrl } from "@/lib/media/media-kind";

export const dynamic = "force-dynamic";


function countType(items: FeedItem[], types: FeedItem["type"][]) {
  return items.filter((item) => types.includes(item.type)).length;
}

function typeLabel(value: string): string {
  return BRAND_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? "Brand";
}

type BrandTab = "posts" | "videos" | "animals" | "catalog" | "about";
const VALID_TABS: readonly BrandTab[] = ["posts", "videos", "animals", "catalog", "about"];

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const brand = await getBrandBySlug(slug);
  if (!brand) return {};
  return {
    title: brand.name,
    description: `${brand.name} — ${typeLabel(brand.brandType)} on Scrlpets.`,
  };
}

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as { tab?: string }),
  ]);
  const activeTab: BrandTab = VALID_TABS.includes(sp.tab as BrandTab)
    ? (sp.tab as BrandTab)
    : "posts";
  const brand = await getBrandBySlug(slug);
  if (!brand) notFound();

  const user = await getSessionUser();
  const [owner, feed, role, products, kit, gallery, team, creatures, litters, services, alumni, brandMedia] =
    await Promise.all([
      getProfileById(brand.ownerId),
      getBrandFeed(brand.id),
      user ? getBrandRole(user.id, brand.id) : Promise.resolve(null),
      listBrandProducts(brand.id),
      getBrandKit(brand.id),
      getBrandGallery(brand.id),
      getPublicBrandTeam(brand.id),
      listBrandCreatures(brand.ownerId),
      listBrandLitters(brand.id, brand.ownerId),
      listBrandServices(brand.id, brand.ownerId),
      listBrandAlumni(brand.id, brand.ownerId),
      listBrandVideosAndStreams(brand.id),
    ]);
  if (!owner) notFound();

  const metrics = [
    { label: "Posts", value: countType(feed, ["post", "reel", "long_video"]), testId: "brand-metric-posts" },
    { label: "Listings", value: countType(feed, ["listing"]), testId: "brand-metric-listings" },
  ];
  const t = await getTranslations("brandKit");
  const foundedYear = kit.foundedOn ? new Date(kit.foundedOn).getFullYear() : null;
  const hasAbout = !!(kit.tagline || foundedYear || kit.philosophy || kit.yearsExperience !== null || kit.specialties.length > 0);
  const peopleRunning =
    team.length > 0
      ? team
      : [
          {
            profileId: owner.id,
            username: owner.username,
            displayName: owner.displayName,
            avatarUrl: owner.avatarUrl,
            role: "owner" as const,
            isVerified: false,
          },
        ];

  // Brand Photo Albums: Logos, Banners, Facility Gallery, and Brand Posts
  const brandAlbums: PhotoAlbum[] = [];

  if (brand.avatarUrl) {
    brandAlbums.push({
      id: "brand_logos",
      title: "Logos & Emblems",
      description: `${brand.name}'s logos`,
      photos: [
        {
          url: brand.avatarUrl,
          title: `${brand.name} Logo`,
          subtitle: "Brand Logo",
          albumId: "brand_logos",
          albumTitle: "Logos & Emblems",
        },
      ],
    });
  }

  if (brand.bannerUrl) {
    brandAlbums.push({
      id: "brand_banners",
      title: "Banners & Headers",
      description: `${brand.name}'s banner photos`,
      photos: [
        {
          url: brand.bannerUrl,
          title: `${brand.name} Banner`,
          subtitle: "Brand Banner",
          albumId: "brand_banners",
          albumTitle: "Banners & Headers",
        },
      ],
    });
  }

  if (gallery.length > 0) {
    brandAlbums.push({
      id: "facility_gallery",
      title: "Facility Gallery",
      description: "Facility photos, grounds, and premises",
      photos: gallery.map((g) => ({
        url: g.photoUrl,
        title: g.caption ?? `${brand.name} facility photo`,
        subtitle: "Facility Gallery",
        albumId: "facility_gallery",
        albumTitle: "Facility Gallery",
      })),
    });
  }

  const brandPostPhotos: PhotoItem[] = [];
  for (const item of feed) {
    if (item.mediaUrl && !brandPostPhotos.some((p) => p.url === item.mediaUrl)) {
      brandPostPhotos.push({
        url: item.mediaUrl,
        title: item.title ?? `${brand.name} update photo`,
        subtitle: item.type.charAt(0).toUpperCase() + item.type.slice(1),
        albumId: "brand_posts",
        albumTitle: "Brand Updates",
      });
    }
  }

  if (brandPostPhotos.length > 0) {
    brandAlbums.push({
      id: "brand_posts",
      title: "Brand Updates",
      description: `Official posts from ${brand.name}`,
      photos: brandPostPhotos,
    });
  }

  return (
    <AppPage>
      <div className="border-b border-border/80 bg-background/55 pb-3">
        <BrandProfileHeader
          brand={brand}
          typeLabel={typeLabel(brand.brandType)}
          owner={owner}
          canOperate={role !== null}
          metrics={metrics}
          albums={brandAlbums}
        />
      </div>

      {hasAbout && (
        <section className="px-3 pt-3" data-testid="brand-about-panel">
          {/* Already the panel register (§3.3) — the type inside it now
              reads off the one scale too. */}
          <div className="premium-panel rounded-2xl p-4">
            {kit.tagline && (
              <p className="text-body italic text-muted-foreground" data-testid="brand-tagline">
                {kit.tagline}
              </p>
            )}
            {foundedYear && (
              <p className="mt-1 text-meta text-muted-foreground" data-testid="brand-established">
                {t("establishedLabel", { year: foundedYear })}
              </p>
            )}
            {kit.philosophy && (
              <blockquote
                className="mt-3 border-l-2 border-accent/40 pl-3 text-body italic text-foreground/90"
                data-testid="brand-philosophy"
              >
                {kit.philosophy}
              </blockquote>
            )}
            {kit.yearsExperience !== null && (
              <p className="mt-3 text-ui font-medium" data-testid="brand-years-experience">
                {t("yearsExperiencePublic", { years: kit.yearsExperience })}
              </p>
            )}
            {kit.specialties.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2" data-testid="brand-specialties">
                {kit.specialties.map((s) => (
                  <li key={s} className="rounded-full border border-border/70 bg-muted/35 px-3 py-1 text-meta">
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* People running this establishment — clickable cards to each person's /u/[username] */}
      <nav className="flex flex-wrap gap-2 px-3 pt-3" aria-label="Brand sections" data-testid="brand-tabs">
        {([
          ["posts", "Posts"],
          ["videos", `Videos (${brandMedia.videos.length + brandMedia.streams.length})`],
          ["animals", `Animals & Litters (${creatures.length + litters.length})`],
          ["catalog", `Services & Shop (${services.length + products.length})`],
          ["about", "Team & Overview"],
        ] as const).map(([key, label]) => (
          <Link
            key={key}
            href={key === "posts" ? `/b/${slug}` : `/b/${slug}?tab=${key}`}
            aria-current={activeTab === key ? "page" : undefined}
            data-testid={`btab-${key}`}
            className={
              activeTab === key
                ? "inline-flex min-h-10 items-center rounded-xl bg-primary/15 px-3.5 py-1.5 text-meta font-semibold text-brand-link"
                : "inline-flex min-h-10 items-center rounded-xl border border-input px-3.5 py-1.5 text-meta font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            }
          >
            {label}
          </Link>
        ))}
      </nav>

      {activeTab === "about" && (
        <section className="px-3 pt-3" data-testid="brand-team-section">
          <div className="premium-panel rounded-2xl p-4">
            <p className="eyebrow">{t("peopleEyebrow")}</p>
            <h2 className="mt-1 font-serif text-title">{t("peopleTitle")}</h2>
            <p className="mt-1 text-meta text-muted-foreground">{t("peopleSubtitle")}</p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="brand-team-list">
              {peopleRunning.map((person) => (
                <li key={person.profileId}>
                  <Link
                    href={`/u/${person.username}`}
                    data-testid={`brand-team-member-${person.username}`}
                    className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/30 p-3 transition hover:border-primary/40 hover:bg-muted/45"
                  >
                    {person.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={person.avatarUrl}
                        alt=""
                        width={44}
                        height={44}
                        className="size-11 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary/20 text-ui font-semibold text-secondary-foreground"
                        aria-hidden
                      >
                        {(person.displayName ?? person.username).slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-ui font-semibold">
                          {person.displayName ?? person.username}
                        </span>
                        {person.isVerified && (
                          <ShieldCheck
                            className="size-4 shrink-0 text-secondary-foreground"
                            aria-label={t("verifiedMember")}
                          />
                        )}
                      </div>
                      <span className="block truncate text-meta text-brand-link">
                        @{person.username}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full border border-border/70 bg-muted/45 px-2.5 py-0.5 text-micro capitalize text-muted-foreground">
                      {t(`role.${person.role}`)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {activeTab === "posts" && (
        <>
          <BrandGalleryStrip photos={gallery} />
          <FeedList items={feed} showTabs={false} viewerId={user?.id} />
        </>
      )}

      {activeTab === "videos" && (
        <section className="space-y-4 px-3 pt-3" data-testid="brand-videos-section">
          {brandMedia.streams.length > 0 && (
            <div className="premium-panel rounded-2xl p-4 space-y-3">
              <h2 className="font-serif text-title">Live &amp; Scheduled Broadcasts</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {brandMedia.streams.map((stream) => (
                  <LiveStreamCard key={stream.id} stream={stream} />
                ))}
              </div>
            </div>
          )}

          {brandMedia.videos.filter((v) => v.type === "long_video").length > 0 && (
            <div className="premium-panel rounded-2xl p-4 space-y-3">
              <h2 className="font-serif text-title">Videos</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {brandMedia.videos
                  .filter((v) => v.type === "long_video")
                  .map((video) => {
                    const embedInfo = parseEmbedUrl(video.externalVideoUrl || video.mediaUrl);
                    const thumb = video.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;
                    const dur = formatDurationSeconds(video.durationSeconds);
                    return (
                      <Link
                        key={video.id}
                        href={`/watch/${video.id}`}
                        className="group overflow-hidden rounded-xl border border-border/70 bg-muted/30 transition hover:border-primary/45"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-black/90">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={thumb} alt="" className="size-full object-cover" />
                          ) : isVideoUrl(video.mediaUrl) ? (
                            <video src={video.mediaUrl!} muted playsInline preload="metadata" className="size-full object-cover" />
                          ) : (
                            <div className="grid size-full place-items-center">
                              <Play className="size-7 text-white/70" aria-hidden />
                            </div>
                          )}
                          {dur && (
                            <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-micro text-white">
                              {dur}
                            </span>
                          )}
                        </div>
                        <p className="line-clamp-2 p-2.5 text-sm font-semibold text-foreground group-hover:text-brand-link">
                          {video.title || "Untitled Video"}
                        </p>
                      </Link>
                    );
                  })}
              </div>
            </div>
          )}

          {brandMedia.videos.filter((v) => v.type === "reel").length > 0 && (
            <div className="premium-panel rounded-2xl p-4 space-y-3">
              <h2 className="font-serif text-title">Reels</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {brandMedia.videos
                  .filter((v) => v.type === "reel")
                  .map((reel) => {
                    const embedInfo = parseEmbedUrl(reel.externalVideoUrl || reel.mediaUrl);
                    const thumb = reel.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;
                    return (
                      <Link
                        key={reel.id}
                        href={`/watch/reel/${reel.id}`}
                        className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-border/70 bg-black/90 transition hover:border-primary/45"
                      >
                        {thumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumb} alt="" className="size-full object-cover" />
                        ) : isVideoUrl(reel.mediaUrl) ? (
                          <video src={reel.mediaUrl!} muted playsInline preload="metadata" className="size-full object-cover" />
                        ) : (
                          <div className="grid size-full place-items-center">
                            <Film className="size-7 text-white/70" aria-hidden />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                        <p className="absolute inset-x-0 bottom-0 line-clamp-2 p-2.5 text-xs font-semibold text-white">
                          {reel.title || "Untitled Reel"}
                        </p>
                      </Link>
                    );
                  })}
              </div>
            </div>
          )}

          {brandMedia.videos.length === 0 && brandMedia.streams.length === 0 && (
            <div className="premium-panel rounded-2xl p-6 text-center">
              <Tv className="mx-auto size-8 text-muted-foreground/50" aria-hidden />
              <p className="mt-2 text-sm font-medium text-foreground">
                No videos or live broadcasts published yet
              </p>
              {role !== null && (
                <Link
                  href={`/compose?mode=long_video&brand=${brand.id}`}
                  className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-primary/15 px-4 text-xs font-semibold text-brand-link hover:bg-primary/25"
                >
                  Publish a brand video
                </Link>
              )}
            </div>
          )}
        </section>
      )}

      {/* Establishment Animals & Litters + Family Tree link */}
      {activeTab === "animals" && (creatures.length > 0 || litters.length > 0) && (
        <section className="px-3 pt-3" data-testid="brand-animals-section">
          <div className="premium-panel rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">{t("animalsEyebrow")}</p>
                <h2 className="mt-1 font-serif text-title">{t("animalsTitle")}</h2>
              </div>
              <Link
                href={`/u/${owner.username}/tree`}
                data-testid="brand-family-tree-link"
                className="inline-flex min-h-10 items-center rounded-xl border border-input px-3 text-meta font-medium text-brand-link hover:underline"
              >
                {t("viewFamilyTree")}
              </Link>
            </div>

            {creatures.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" data-testid="brand-creatures-grid">
                {creatures.map((c) => (
                  <Link
                    key={c.id}
                    href={`/c/${c.slug}`}
                    className="rounded-xl border border-border/70 bg-muted/30 p-2.5 transition hover:border-primary/40"
                  >
                    {c.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.avatarUrl}
                        alt=""
                        width={160}
                        height={128}
                        className="aspect-[5/4] w-full rounded-lg object-cover"
                      />
                    ) : (
                      <span
                        className="grid aspect-[5/4] w-full place-items-center rounded-lg bg-secondary/20 text-title font-semibold text-secondary-foreground"
                        aria-hidden
                      >
                        {c.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="mt-2 block truncate text-ui font-semibold">{c.name}</span>
                    <span className="block truncate text-meta text-muted-foreground">
                      {c.breed ?? c.species ?? ""}
                    </span>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {c.creatureRole === "breeding" ? (
                        <span className="inline-block rounded-md border border-accent/40 bg-accent/15 px-1.5 py-0.5 text-micro font-medium text-foreground">
                          🧬 Breeding Stock
                        </span>
                      ) : (
                        <span className="inline-block rounded-md border border-secondary/40 bg-secondary/15 px-1.5 py-0.5 text-micro font-medium text-secondary-foreground">
                          🐾 Kennel Companion
                        </span>
                      )}
                    </div>
                    {c.deceasedAt && (
                      <span
                        className="mt-1 inline-block rounded-full border border-accent/40 bg-accent/15 px-2 py-0.5 text-micro font-medium text-foreground"
                        data-testid={`brand-creature-memorial-${c.slug}`}
                      >
                        {t("memorialBadge")}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            )}

            {litters.length > 0 && (
              <div className="mt-4" data-testid="brand-litters-list">
                <p className="text-meta font-medium text-muted-foreground">{t("littersSubtitle")}</p>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {litters.map((litter) => (
                    <li key={litter.id}>
                      <Link
                        href={`/litters/${litter.id}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 p-3 transition hover:border-primary/40"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-ui font-semibold">{litter.name}</span>
                          <span className="block truncate text-meta text-muted-foreground">
                            {[litter.species, litter.breed].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full border border-border/70 px-2.5 py-0.5 text-micro capitalize text-muted-foreground">
                          {litter.status}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Verified Alumni Gallery — Dogs & Animals Produced by this Establishment */}
      {activeTab === "animals" && alumni.length > 0 && (
        <section className="px-3 pt-3" data-testid="brand-alumni-section">
          <div className="premium-panel rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">Proven Genetics & Offspring</p>
                <h2 className="mt-1 font-serif text-title">Produced by {brand.name}</h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-meta font-semibold text-brand-link">
                <ShieldCheck className="size-3.5" />
                Verified Alumni
              </span>
            </div>
            <p className="mt-1 text-meta text-muted-foreground">
              Offspring from verified breedings thriving with their families across the community.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" data-testid="brand-alumni-grid">
              {alumni.map((a) => (
                <Link
                  key={a.id}
                  href={`/c/${a.slug}`}
                  className="rounded-xl border border-border/70 bg-muted/30 p-2.5 transition hover:border-primary/40"
                  data-testid={`brand-alumni-card-${a.slug}`}
                >
                  {a.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={a.avatarUrl}
                      alt=""
                      width={160}
                      height={128}
                      className="aspect-[5/4] w-full rounded-lg object-cover"
                    />
                  ) : (
                    <span
                      className="grid aspect-[5/4] w-full place-items-center rounded-lg bg-primary/20 text-title font-semibold text-brand-link"
                      aria-hidden
                    >
                      {a.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="mt-2 block truncate text-ui font-semibold">{a.name}</span>
                  <span className="block truncate text-meta text-muted-foreground">
                    {a.breed ?? a.species ?? "Offspring"}
                  </span>
                  {a.ownerUsername && (
                    <span className="mt-1 block truncate text-micro text-brand-link">
                      with @{a.ownerUsername}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {activeTab === "animals" && creatures.length === 0 && litters.length === 0 && alumni.length === 0 && (
        <p className="px-3 py-8 text-center text-meta text-muted-foreground">
          No animals or litters listed yet.
        </p>
      )}

      {/* Establishment Services */}
      {activeTab === "catalog" && services.length > 0 && (
        <section className="px-3 pt-3" data-testid="brand-services-section">
          <div className="premium-panel rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="eyebrow">{t("servicesEyebrow")}</p>
                <h2 className="mt-1 font-serif text-title">{t("servicesTitle")}</h2>
              </div>
              <Link
                href="/market?tab=services"
                className="text-meta font-medium text-brand-link hover:underline"
              >
                Browse All Services →
              </Link>
            </div>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {services.map((svc) => (
                <li key={svc.id}>
                  <Link
                    href={`/services/${svc.id}`}
                    className="flex gap-3 rounded-xl border border-border/70 bg-muted/30 p-3 transition hover:border-primary/40 hover:bg-muted/45"
                  >
                    {svc.mediaUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={svc.mediaUrl}
                        alt=""
                        width={80}
                        height={80}
                        className="size-20 shrink-0 rounded-lg object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="block truncate text-ui font-semibold text-foreground">{svc.name}</span>
                        {svc.priceCents !== null && (
                          <span className="shrink-0 font-mono text-meta font-bold text-foreground">
                            ${Math.round(svc.priceCents / 100).toLocaleString()}
                          </span>
                        )}
                      </div>
                      {svc.category && (
                        <span className="mt-0.5 block text-meta capitalize text-muted-foreground">
                          {svc.category}
                        </span>
                      )}
                      {svc.area && (
                        <span className="mt-1 block truncate text-micro text-muted-foreground">
                          📍 {svc.area}
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {activeTab === "catalog" && products.length > 0 && (
        <section className="px-4 py-5" data-testid="brand-shop">
          <h2 className="pb-3 font-serif text-display">Shop</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {activeTab === "catalog" && services.length === 0 && products.length === 0 && (
        <p className="px-3 py-8 text-center text-meta text-muted-foreground">
          No services or products listed yet.
        </p>
      )}
    </AppPage>
  );
}
