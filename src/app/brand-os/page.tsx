import Link from "next/link";
import {
  BadgeDollarSign,
  Building2,
  CalendarDays,
  ClipboardList,
  Film,
  Megaphone,
  MessageCircle,
  Network,
  PawPrint,
  PenSquare,
  Play,
  Radio,
  Scissors,
  Store,
  Tv,
  UsersRound,
  Video,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { BrandIdentityPanel } from "@/components/brand/BrandIdentityPanel";
import { BrandMembersPanel } from "@/components/brand/BrandMembersPanel";
import { BrandPostingSetting } from "@/components/brand/BrandPostingSetting";
import { getSessionUser } from "@/lib/auth/session";
import {
  getMyBrands,
  getBrandContentCounts,
  getBrandMembers,
} from "@/lib/brands/queries";
import {
  getBreederStats,
  getReadiness,
  getRoster,
  getSellerListings,
} from "@/lib/breeder-os/queries";
import { RosterPanel } from "@/components/brand/RosterPanel";
import { SellerListingsPanel } from "@/components/brand/SellerListingsPanel";
import { ReadinessPanel } from "@/components/brand/ReadinessPanel";
import { BreederStatsPanel } from "@/components/brand/BreederStatsPanel";
import { ServicesManagerPanel } from "@/components/brand/ServicesManagerPanel";
import { BookingsManagerPanel } from "@/components/services/BookingsManagerPanel";
import { BrandKitPanel } from "@/components/brand/BrandKitPanel";
import { CatalogImportPanel } from "@/components/brand/CatalogImportPanel";
import { LittersManagerPanel } from "@/components/brand/LittersManagerPanel";
import { BrandOrdersPanel } from "@/components/brand/BrandOrdersPanel";
import { PromotionsManagerPanel } from "@/components/brand/PromotionsManagerPanel";
import { CreatorMonetizationPanel } from "@/components/watch/CreatorMonetizationPanel";
import { getBrandKit, getBrandGallery } from "@/lib/brand-kit/queries";
import { listMyServices } from "@/lib/services/queries";
import { listMyServiceBookings } from "@/lib/services/booking-queries";
import { listMyLitters } from "@/lib/litters/queries";
import { getMyOrders, isPaymentsEnabled } from "@/lib/orders/queries";
import { isStripeConfigured } from "@/lib/payments/stripe";
import { listMyPromos } from "@/lib/promotions/queries";
import { getCreatorMonetizationSummary } from "@/lib/watch/monetization-queries";
import { BRAND_TYPE_OPTIONS, canManageBrandContent } from "@/lib/brands/types";
import { getBrandCapabilities, getHubSummary } from "@/lib/hub/queries";
import { hasCapability } from "@/lib/hub/capabilities";
import { CapabilityEditor } from "@/components/hub/CapabilityEditor";
import { ProviderOnboardingBanner } from "@/components/market/ProviderOnboardingBanner";
import {
  listBrandVideosAndStreams,
  listProfileVideosAndStreams,
  type LiveStreamItem,
  type WatchVideoItem,
} from "@/lib/watch/queries";
import { LiveStreamCard } from "@/components/watch/LiveStreamCard";
import { GoLiveForm } from "@/components/watch/GoLiveForm";
import { formatDurationSeconds, parseEmbedUrl } from "@/lib/media/embeds";

const quickActions = [
  { label: "Post update", icon: PenSquare, href: "/compose" },
  { label: "New listing", icon: BadgeDollarSign, href: "/compose?mode=listing" },
  { label: "Upload video", icon: Video, href: "/compose?mode=long_video" },
  { label: "Go Live", icon: Radio, href: "/compose?mode=live" },
  { label: "Run ad / promo", icon: Megaphone, href: "/brand-os?tab=promotions" },
  { label: "Add product", icon: Store, href: "/brand-os?tab=inventory" },
  { label: "Offer service", icon: Scissors, href: "/brand-os?tab=services" },
  { label: "Applications", icon: ClipboardList, href: "/applications" },
  { label: "Messages", icon: MessageCircle, href: "/messages" },
  { label: "New brand", icon: UsersRound, href: "/brands/new" },
];

const BRAND_OS_TABS = [
  { id: "all", label: "All Modules" },
  { id: "videos", label: "Videos & Live" },
  { id: "litters", label: "Breeding & Litters" },
  { id: "inventory", label: "Products & Stock" },
  { id: "orders", label: "Orders & Sales" },
  { id: "services", label: "Services" },
  { id: "promotions", label: "Ads & Promo" },
  { id: "brand_kit", label: "Brand Kit & Identity" },
] as const;

function typeLabel(value: string): string {
  return BRAND_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? "Brand";
}

function StudioVideosSection({
  videos,
  streams,
  brandId,
  creatures,
  showGoLiveComposer,
}: {
  videos: WatchVideoItem[];
  streams: LiveStreamItem[];
  brandId?: string | null;
  creatures: { id: string; name: string }[];
  showGoLiveComposer: boolean;
}) {
  const queryPrefix = brandId ? `&brand=${brandId}` : "";

  return (
    <section className="px-3 py-3" data-testid="brand-os-videos-panel">
      <div className="premium-panel rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Channel Studio</p>
            <h2 className="mt-1 text-lg font-semibold">Videos &amp; Live Broadcasts</h2>
            <p className="text-xs text-muted-foreground">
              Manage your reels, widescreen videos, and scheduled or live streams on Watch Hub.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/compose?mode=reel${queryPrefix}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-semibold text-foreground transition hover:bg-muted"
            >
              <Film className="size-3.5 text-brand-link" aria-hidden />
              <span>New Reel</span>
            </Link>
            <Link
              href={`/compose?mode=long_video${queryPrefix}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary/15 px-3 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
            >
              <Video className="size-3.5" aria-hidden />
              <span>Upload Video</span>
            </Link>
            <Link
              href={`/compose?mode=live${queryPrefix}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
            >
              <Radio className="size-3.5" aria-hidden />
              <span>Go Live</span>
            </Link>
          </div>
        </div>

        {streams.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Live &amp; Scheduled Streams ({streams.length})
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {streams.map((stream) => (
                <LiveStreamCard key={stream.id} stream={stream} />
              ))}
            </div>
          </div>
        )}

        {videos.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Published Reels &amp; Long Videos ({videos.length})
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {videos.map((video) => {
                const href =
                  video.type === "reel" ? `/watch/reel/${video.id}` : `/watch/${video.id}`;
                const embedInfo = parseEmbedUrl(video.externalVideoUrl || video.mediaUrl);
                const thumb = video.thumbnailUrl ?? embedInfo?.thumbnailUrl ?? null;
                const dur = formatDurationSeconds(video.durationSeconds);

                return (
                  <Link
                    key={video.id}
                    href={href}
                    className="group flex gap-3 rounded-xl border border-border/70 bg-muted/25 p-2.5 transition hover:border-primary/45"
                  >
                    <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-black/90">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumb} alt="" className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center">
                          <Play className="size-4 text-white/75" aria-hidden />
                        </div>
                      )}
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-micro text-white">
                        {video.type === "reel" ? "Reel" : (dur ?? "Video")}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-semibold text-foreground group-hover:text-brand-link">
                        {video.title || (video.type === "reel" ? "Untitled Reel" : "Untitled Video")}
                      </p>
                      <p className="mt-1 text-micro text-muted-foreground">
                        {embedInfo?.platformName ??
                          (video.mediaProvider === "cloudflare_stream"
                            ? "Cloudflare Stream"
                            : "Scrlpets Video")}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        ) : (
          streams.length === 0 && (
            <div className="rounded-xl border border-dashed border-border/70 bg-muted/15 p-5 text-center">
              <Tv className="mx-auto size-7 text-muted-foreground/50" aria-hidden />
              <p className="mt-2 text-xs font-medium text-foreground">
                No videos or live broadcasts published yet
              </p>
              <p className="mt-0.5 text-micro text-muted-foreground">
                Publish a reel, embed a 16:9 YouTube tutorial, or start a live broadcast to showcase your program.
              </p>
            </div>
          )
        )}

        {showGoLiveComposer && (
          <div className="border-t border-border/70 pt-4">
            <h3 className="text-sm font-semibold text-foreground">
              Launch or Schedule a Broadcast
            </h3>
            <GoLiveForm
              creatures={creatures}
              attribution={
                brandId
                  ? {
                      postingAsType: "brand",
                      brandId,
                      aboutType: "none",
                      aboutId: null,
                    }
                  : {
                      postingAsType: "person",
                      brandId: null,
                      aboutType: "none",
                      aboutId: null,
                    }
              }
            />
          </div>
        )}
      </div>
    </section>
  );
}

export default async function BrandOSPage({
  searchParams,
}: {
  searchParams: Promise<{ brand?: string; tab?: string; promo_paid?: string; promo_cancelled?: string }>;
}) {
  const tHub = await getTranslations("hub");
  const user = (await getSessionUser())!; // middleware guarantees auth on /brand-os
  const brands = await getMyBrands(user.id);
  const {
    brand: requestedBrandId,
    tab: rawTab,
    promo_paid: rawPromoPaid,
    promo_cancelled: rawPromoCancelled,
  } = await searchParams;
  const activeTab = rawTab || "all";
  const promoPaid = rawPromoPaid === "1";
  const promoCancelled = rawPromoCancelled === "1";

  // R16: the operating modules are scoped to the OPERATOR, not the brand —
  // animals belong to a profile. A solo breeder with no brand still needs them.
  const attachableBrands = brands
    .filter((b) => canManageBrandContent(b.role))
    .map((b) => ({ id: b.id, name: b.name }));
  const managedBrandIds = attachableBrands.map((b) => b.id);

  const [
    roster,
    sellerListings,
    myServices,
    myBookings,
    myLitters,
    myOrders,
    myPromos,
    hubSummary,
    monetizationSummary,
    paymentsEnabled,
  ] = await Promise.all([
    getRoster(user.id),
    getSellerListings(user.id),
    listMyServices(user.id),
    listMyServiceBookings(user.id),
    listMyLitters(user.id),
    getMyOrders(),
    listMyPromos(user.id, managedBrandIds),
    getHubSummary(user.id),
    getCreatorMonetizationSummary(user.id),
    isPaymentsEnabled(),
  ]);
  const stripeConfigured = isStripeConfigured();
  const [readiness, stats] = await Promise.all([
    getReadiness(user.id, roster, sellerListings),
    getBreederStats(user.id, roster, sellerListings),
  ]);

  const hubStats = [
    { key: "animals", value: hubSummary.animalCount, label: tHub("statAnimals") },
    { key: "litters", value: hubSummary.litterCount, label: tHub("statLitters") },
    { key: "events", value: hubSummary.upcomingEventCount, label: tHub("statEvents") },
  ];
  const launcherCards = [
    {
      key: "tree",
      href: "/tree",
      icon: Network,
      label: tHub("cardTreeLabel"),
      body: tHub("cardTreeBody"),
    },
    {
      key: "litters",
      href: "/litters",
      icon: PawPrint,
      label: tHub("cardLittersLabel"),
      body: tHub("cardLittersBody"),
    },
    {
      key: "calendar",
      href: "/calendar",
      icon: CalendarDays,
      label: tHub("cardCalendarLabel"),
      body: tHub("cardCalendarBody"),
    },
  ];

  const hubSections = (
    <>
      <section className="px-3 py-3">
        <div className="grid grid-cols-3 gap-2" data-testid="hub-stats">
          {hubStats.map((stat) => (
            <div key={stat.key} className="rounded-xl border border-border/70 bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">{stat.label}</p>
              <p className="mt-1 text-2xl font-semibold" data-testid={`hub-stat-${stat.key}`}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="px-3 py-3" data-testid="hub-launcher">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {launcherCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.key}
                href={card.href}
                data-testid={`hub-card-${card.key}`}
                className="premium-panel rounded-2xl p-4 transition hover:border-primary/40"
              >
                <span className="mb-3 grid size-10 place-items-center rounded-full bg-background/65 text-brand-link">
                  <Icon className="size-5" aria-hidden />
                </span>
                <p className="text-base font-semibold">{card.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{card.body}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="px-3 py-3" data-testid="hub-provider-onboarding">
        <ProviderOnboardingBanner viewerId={user.id} compact />
      </section>

      {hubSummary.brands.length > 0 && (
        <section className="px-3 py-3" data-testid="hub-brands">
          <p className="eyebrow mb-3">{tHub("brandsEyebrow")}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {hubSummary.brands.map((b) => (
              <Link
                key={b.id}
                href={`/brand-os?brand=${b.id}`}
                data-testid="hub-brand-card"
                className="premium-panel rounded-2xl p-3 transition hover:border-primary/40"
              >
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/35 bg-accent/15 text-accent">
                    <Building2 className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{b.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {typeLabel(b.brandType)}
                    </p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );

  if (brands.length === 0) {
    const profileMedia = await listProfileVideosAndStreams(user.id);
    const soloCreatures = roster.map((r) => ({ id: r.id, name: r.name }));

    return (
      <AppPage wide>
        <section className="px-3 pb-3 pt-4" data-testid="brand-os-empty">
          <div className="premium-panel rounded-2xl p-6 text-center">
            <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl border border-accent/35 bg-accent/15 text-accent">
              <Building2 className="size-7" aria-hidden />
            </div>
            <p className="eyebrow">Creator &amp; Business Studio</p>
            <h1 className="mt-1 font-serif text-display font-normal">Brand OS</h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
              Create a brand to post, stream, and list as a kennel, shop, rescue, or business you own.
            </p>
            <Link
              href="/brands/new"
              data-testid="brand-os-create-cta"
              className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary/15 px-5 font-semibold text-brand-link hover:bg-primary/25"
            >
              Create a brand
            </Link>
          </div>
        </section>

        {hubSections}

        <StudioVideosSection
          videos={profileMedia.videos}
          streams={profileMedia.streams}
          creatures={soloCreatures}
          showGoLiveComposer
        />

        <CreatorMonetizationPanel summary={monetizationSummary} />

        <section className="px-3 py-3">
          <ReadinessPanel steps={readiness} />
        </section>
        <section className="px-3 py-3">
          <BreederStatsPanel stats={stats} />
        </section>
        <section className="px-3 py-3">
          <RosterPanel animals={roster} />
        </section>
        <section className="px-3 py-3">
          <SellerListingsPanel listings={sellerListings} />
        </section>
        <section className="px-3 py-3">
          <LittersManagerPanel litters={myLitters} />
        </section>
        <section className="px-3 py-3">
          <BrandOrdersPanel orders={myOrders} sellerId={user.id} />
        </section>
        <section className="px-3 py-3">
          <ServicesManagerPanel services={myServices} brands={[]} userId={user.id} />
        </section>
        <section className="px-3 py-3">
          <BookingsManagerPanel bookings={myBookings} viewerId={user.id} />
        </section>
      </AppPage>
    );
  }

  const brand =
    brands.find((candidate) => candidate.id === requestedBrandId) ?? brands[0];
  const [counts, members, kit, gallery, capabilities, brandMedia] = await Promise.all([
    getBrandContentCounts(brand.id),
    getBrandMembers(brand.id),
    getBrandKit(brand.id),
    getBrandGallery(brand.id),
    getBrandCapabilities(brand.id),
    listBrandVideosAndStreams(brand.id),
  ]);
  const overview = [
    { label: "Brand posts", value: counts.posts },
    { label: "Brand listings", value: counts.listings },
  ];
  // R2: Brand OS modules are capability-gated, not just type-gated.
  const canBreeding = hasCapability(capabilities, "breeding");
  const canSellOrAdopt =
    hasCapability(capabilities, "selling_animals") || hasCapability(capabilities, "adoption");
  const canServices = hasCapability(capabilities, "services");
  const isManager = canManageBrandContent(brand.role);
  const studioCreatures = roster.map((r) => ({ id: r.id, name: r.name }));

  return (
    <AppPage wide>
      <section className="px-3 pb-3 pt-4" data-testid="brand-os-header">
        <div className="premium-panel rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <div className="grid size-16 shrink-0 place-items-center rounded-2xl border border-accent/35 bg-accent/15 text-accent">
              <Building2 className="size-7" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Brand OS</p>
              <h1 className="mt-1 break-words font-serif text-display font-normal leading-tight">{brand.name}</h1>
              <p className="mt-1 truncate text-sm text-muted-foreground">{typeLabel(brand.brandType)}</p>
              <p className="mt-1 text-xs capitalize text-secondary-foreground">
                {brand.role}
              </p>
            </div>
            <Link
              href={`/b/${brand.slug}`}
              data-testid="brand-os-public-link"
              className="shrink-0 rounded-md border border-input px-3 py-2 text-sm font-medium text-brand-link"
            >
              Public
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2" data-testid="brand-os-overview">
            {overview.map((item) => (
              <div key={item.label} className="rounded-xl border border-border/70 bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold">{item.value}</p>
              </div>
            ))}
          </div>

          {brands.length > 1 && (
            <div className="mt-4" data-testid="brand-os-switcher">
              <p className="mb-2 text-xs text-muted-foreground">
                You can access {brands.length} brands.
              </p>
              <div className="flex flex-wrap gap-2">
                {brands.map((candidate) => (
                  <Link
                    key={candidate.id}
                    href={`/brand-os?brand=${candidate.id}`}
                    aria-current={candidate.id === brand.id ? "page" : undefined}
                    className={
                      candidate.id === brand.id
                        ? "rounded-lg border border-primary/60 bg-primary/15 px-3 py-2 text-xs font-semibold text-brand-link"
                        : "rounded-lg border border-input px-3 py-2 text-xs text-muted-foreground"
                    }
                  >
                    {candidate.name}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Brand OS Module Navigation Tabs */}
      <section className="min-w-0 max-w-full px-3 pb-2 pt-1" data-testid="brand-os-tabs">
        <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Brand OS modules">
          {BRAND_OS_TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <Link
                key={t.id}
                href={`/brand-os?brand=${brand.id}&tab=${t.id}`}
                aria-current={active ? "page" : undefined}
                data-testid={`brand-os-tab-${t.id}`}
                className={`inline-flex min-h-10 shrink-0 items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-primary bg-primary/15 text-brand-link"
                    : "border-input text-muted-foreground hover:bg-muted"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      </section>

      {(activeTab === "all" || activeTab === "overview") && (
        <>
          {hubSections}

          <section className="px-3 py-3" data-testid="brand-os-quick-actions">
            <p className="eyebrow mb-3">Quick actions</p>
            <div className="grid grid-cols-2 gap-3">
              {quickActions.map((action) => {
                const Icon = action.icon;
                return (
                  <Link key={action.label} href={action.href} className="premium-panel rounded-2xl p-3 transition hover:border-primary/40">
                    <span className="mb-4 grid size-9 place-items-center rounded-full bg-background/65 text-brand-link">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="text-base font-semibold">{action.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>

          <section className="px-3 py-3">
            <ReadinessPanel steps={readiness} />
          </section>

          <section className="px-3 py-3">
            <BreederStatsPanel stats={stats} />
          </section>
        </>
      )}

      {(activeTab === "all" || activeTab === "videos") && (
        <>
          <StudioVideosSection
            videos={brandMedia.videos}
            streams={brandMedia.streams}
            brandId={brand.id}
            creatures={studioCreatures}
            showGoLiveComposer={activeTab === "videos"}
          />
          <CreatorMonetizationPanel summary={monetizationSummary} />
        </>
      )}

      {(activeTab === "all" || activeTab === "litters") && canBreeding && (
        <>
          <section className="px-3 py-3">
            <RosterPanel animals={roster} />
          </section>
          <section className="px-3 py-3">
            <LittersManagerPanel litters={myLitters} brandId={brand.id} />
          </section>
        </>
      )}

      {(activeTab === "all" || activeTab === "inventory") && (
        <>
          {canSellOrAdopt && (
            <section className="px-3 py-3">
              <SellerListingsPanel listings={sellerListings} />
            </section>
          )}
          {isManager && (
            <section className="px-3 py-3">
              <CatalogImportPanel brandId={brand.id} brandName={brand.name} />
            </section>
          )}
        </>
      )}

      {(activeTab === "all" || activeTab === "orders") && (
        <section className="px-3 py-3">
          <BrandOrdersPanel orders={myOrders} sellerId={user.id} />
        </section>
      )}

      {(activeTab === "all" || activeTab === "services") && canServices && (
        <>
          <section className="px-3 py-3">
            <ServicesManagerPanel services={myServices} brands={attachableBrands} userId={user.id} />
          </section>
          <section className="px-3 py-3">
            <BookingsManagerPanel bookings={myBookings} viewerId={user.id} />
          </section>
        </>
      )}

      {(activeTab === "all" || activeTab === "promotions") && (
        <section className="px-3 py-3 space-y-3">
          {(promoPaid || promoCancelled) && (
            <div
              data-testid="promo-checkout-banner"
              className={
                promoPaid
                  ? "rounded-2xl border border-secondary/45 bg-secondary/20 px-4 py-3 text-xs text-brand-spine"
                  : "rounded-2xl border border-amber-700/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
              }
            >
              {promoPaid
                ? "Sponsored campaign payment completed. Your placement activates as soon as Stripe settles the webhook."
                : "Sponsored campaign checkout was cancelled. Your draft remains saved below without charge."}
            </div>
          )}
          <PromotionsManagerPanel
            promos={myPromos}
            brands={attachableBrands}
            userId={user.id}
            paymentsEnabled={paymentsEnabled}
            stripeConfigured={stripeConfigured}
          />
        </section>
      )}

      {(activeTab === "all" || activeTab === "brand_kit") && (
        <>
          <section className="px-3 py-3">
            <BrandIdentityPanel
              brandId={brand.id}
              viewerId={user.id}
              viewerRole={brand.role}
              bannerUrl={brand.bannerUrl}
              avatarUrl={brand.avatarUrl}
            />
          </section>

          <section className="px-3 py-3">
            <BrandKitPanel
              brandId={brand.id}
              brandSlug={brand.slug}
              viewerId={user.id}
              viewerRole={brand.role}
              kit={kit}
              gallery={gallery}
            />
          </section>

          {isManager && (
            <section className="px-3 py-3">
              <CapabilityEditor brandId={brand.id} capabilities={capabilities} />
            </section>
          )}

          <section className="px-3 py-3">
            <BrandPostingSetting
              brandId={brand.id}
              viewerRole={brand.role}
              initialRestrict={brand.restrictPostingToManagers}
            />
          </section>

          <section className="px-3 py-3">
            <BrandMembersPanel
              brandId={brand.id}
              viewerId={user.id}
              viewerRole={brand.role}
              members={members}
            />
          </section>

          <section className="px-3 py-3">
            <div className="premium-panel rounded-2xl p-4">
              <div className="mb-2 flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl border border-secondary/35 bg-primary/15 text-brand-link">
                  <PawPrint className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="eyebrow">Post as this brand</p>
                  <h2 className="text-lg font-semibold">Composer is wired</h2>
                </div>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">
                In the composer, choose <span className="font-semibold text-foreground">Posting as → Brand</span> and pick{" "}
                <span className="font-semibold text-foreground">{brand.name}</span>. Brand posts and listings are attributed to
                the brand publicly, with you as the operator behind it.
              </p>
              <Link
                href={`/compose?brand=${brand.id}`}
                className="mt-4 flex min-h-12 items-center justify-center rounded-xl bg-primary/15 px-4 font-semibold text-brand-link hover:bg-primary/25"
              >
                Open composer
              </Link>
            </div>
          </section>
        </>
      )}
    </AppPage>
  );
}
