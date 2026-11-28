"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  ExternalLink,
  Globe,
  Megaphone,
  Pause,
  Play,
  Plus,
  Rocket,
  Sparkles,
  Tag,
} from "lucide-react";
import type {
  MyPromoCampaign,
  PromoPlacement,
  PromoStatus,
  PromoTierKey,
} from "@/lib/promotions/types";
import {
  savePromoDraftAction,
  startPromoCheckoutAction,
  togglePromoStatusAction,
} from "@/lib/promotions/actions";
import { openDigitalUpgradeCheckout } from "@/lib/mobile/capacitor-bridge";
import { formatPrice } from "@/lib/shop/format";
import { cn } from "@/lib/utils";

type BrandOption = { id: string; name: string };

const OBJECTIVE_PRESETS = [
  {
    id: "app",
    label: "Featured Kennel & Pack Spotlight",
    category: "FEATURED",
    cta: "Learn more",
    actionLink: "View profile",
    sampleHeadline: "🐾 Health-Tested Litters & Verified Care",
    sampleCaption: "Connect with verified breeders, health-cleared companions, and trusted pet professionals.",
  },
  {
    id: "supplies",
    label: "Pet Supplies & Products",
    category: "PET SUPPLIES",
    cta: "Shop now",
    actionLink: "Shop now",
    sampleHeadline: "🥩 100% Organic Raw Feeding & Toppers",
    sampleCaption: "Give your pack the nutrition they crave. Nutrient-dense, single-source raw meals shipped direct to your door.",
  },
  {
    id: "services",
    label: "Professional Pet Services",
    category: "PET SERVICES",
    cta: "Book now",
    actionLink: "Book now",
    sampleHeadline: "✂️ Mobile Grooming & Spa Direct to You",
    sampleCaption: "Stress-free, certified grooming right in your driveway. Book your pet's appointment online in seconds.",
  },
  {
    id: "announcement",
    label: "Breeder & Kennel Announcement",
    category: "KENNEL ANNOUNCEMENT",
    cta: "Learn more",
    actionLink: "View litter",
    sampleHeadline: "🏆 AKC Champion Line Puppies Reserved Now",
    sampleCaption: "Announcing our upcoming winter litter. OFA certified genetics, full health testing, and 2-year guarantee.",
  },
];

const BUDGET_TIERS = [
  { id: "starter", label: "Starter Boost", price: "$10", days: "3 Days", reach: "~1,000 Reach" },
  { id: "growth", label: "Growth Boost", price: "$25", days: "7 Days", reach: "~3,500 Reach" },
  { id: "pro", label: "Pro Sponsor", price: "$50", days: "14 Days", reach: "~8,000 Reach" },
  { id: "elite", label: "Elite Sponsor", price: "$100", days: "30 Days", reach: "~20,000 Reach" },
] as const;

export function PromotionsManagerPanel({
  promos: initialPromos,
  brands,
  paymentsEnabled = false,
  stripeConfigured = false,
}: {
  promos: MyPromoCampaign[];
  brands: BrandOption[];
  userId?: string;
  paymentsEnabled?: boolean;
  stripeConfigured?: boolean;
}) {
  const router = useRouter();
  const [promos, setPromos] = useState<MyPromoCampaign[]>(initialPromos);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedBrandId, setSelectedBrandId] = useState<string>(brands[0]?.id || "");
  const [category, setCategory] = useState("FEATURED");
  const [headline, setHeadline] = useState("🐾 Health-Tested Litters & Verified Care");
  const [caption, setCaption] = useState(
    "Connect with verified breeders, health-cleared companions, and trusted pet professionals."
  );
  const [actionLinkText, setActionLinkText] = useState("View profile");
  const [ctaText, setCtaText] = useState("Learn more");
  const [destinationUrl, setDestinationUrl] = useState("/market");
  const [mediaUrl, setMediaUrl] = useState(
    "https://images.unsplash.com/photo-1544568100-847a948585b9?auto=format&fit=crop&w=1200&q=80"
  );
  const [tier, setTier] = useState<PromoTierKey>("growth");
  const [placement, setPlacement] = useState<PromoPlacement>("both");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const applyPreset = (presetId: string) => {
    const p = OBJECTIVE_PRESETS.find((item) => item.id === presetId);
    if (!p) return;
    setCategory(p.category);
    setHeadline(p.sampleHeadline);
    setCaption(p.sampleCaption);
    setActionLinkText(p.actionLink);
    setCtaText(p.cta);
  };

  const handleSaveDraft = (launchCheckoutAfterSave = false) => {
    setSavedNotice(null);
    setErrorNotice(null);
    const selectedTier = BUDGET_TIERS.find((b) => b.id === tier);
    startTransition(async () => {
      const saved = await savePromoDraftAction({
        brandId: selectedBrandId || null,
        category,
        headline,
        caption,
        actionLinkText,
        ctaText,
        destinationUrl,
        mediaUrl,
        tier,
        placement,
      });

      if (!saved.ok || !saved.promoId) {
        setErrorNotice(saved.error ?? "Unable to save campaign draft.");
        return;
      }

      if (launchCheckoutAfterSave) {
        const checkout = await startPromoCheckoutAction(saved.promoId);
        if (!checkout.ok) {
          setErrorNotice(
            checkout.error === "payments_disabled"
              ? "Draft saved. Self-serve Stripe billing is not currently enabled on this environment."
              : checkout.error === "not_configured"
                ? "Draft saved. Card checkout is not configured in this environment yet."
                : checkout.error,
          );
          router.refresh();
          return;
        }
        openDigitalUpgradeCheckout(checkout.checkoutUrl, "post_boost");
        return;
      }

      setSavedNotice(
        `Campaign draft saved (${selectedTier?.label ?? tier}, ${selectedTier?.price ?? ""} · ${placement}). Ready whenever you choose to fund & launch.`,
      );
      router.refresh();
    });
  };

  const handleCheckoutExisting = (promoId: string) => {
    setSavedNotice(null);
    setErrorNotice(null);
    startTransition(async () => {
      const checkout = await startPromoCheckoutAction(promoId);
      if (!checkout.ok) {
        setErrorNotice(
          checkout.error === "payments_disabled"
            ? "Self-serve Stripe billing is not currently enabled on this environment."
            : checkout.error === "not_configured"
              ? "Card checkout is not configured in this environment yet."
              : checkout.error,
        );
        return;
      }
      openDigitalUpgradeCheckout(checkout.checkoutUrl, "post_boost");
    });
  };

  const handleToggleStatus = (promoId: string, nextStatus: "active" | "paused") => {
    setSavedNotice(null);
    setErrorNotice(null);
    startTransition(async () => {
      const res = await togglePromoStatusAction(promoId, nextStatus);
      if (!res.ok) {
        setErrorNotice(res.error);
        return;
      }
      setPromos((prev) =>
        prev.map((item) => (item.id === promoId ? { ...item, status: nextStatus } : item)),
      );
      router.refresh();
    });
  };

  const statusBadgeClass = (status: PromoStatus) => {
    if (status === "active") return "border-secondary/45 bg-secondary/20 text-brand-spine";
    if (status === "pending_payment" || status === "paused") {
      return "border-amber-700/35 bg-amber-500/12 text-amber-900 dark:border-amber-500/40 dark:text-amber-300";
    }
    return "border-border bg-muted/40 text-muted-foreground";
  };

  return (
    <div className="space-y-4" data-testid="promotions-manager-panel">
      {/* Header Banner */}
      <div className="premium-panel flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-xl bg-amber-500/15 text-amber-800 dark:bg-accent/15 dark:text-accent">
              <Megaphone className="size-5" aria-hidden />
            </span>
            <div>
              <p className="eyebrow">Sponsored Creative Studio</p>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Sponsored Campaigns &amp; Promos
              </h2>
            </div>
          </div>
          <p className="max-w-xl text-xs text-muted-foreground">
            Design feed and Watch-ready sponsored ad cards for supplies, services, or kennel
            launches. Save drafts anytime, or pay &amp; launch directly when Stripe billing is enabled.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-700/35 bg-amber-500/15 px-4 text-sm font-semibold text-amber-900 shadow-xs transition hover:bg-amber-500/25 dark:border-accent/40 dark:bg-accent/20 dark:text-accent dark:hover:bg-accent/30"
          data-testid="create-ad-button"
        >
          {isOpen ? "Close studio" : "Create Ad Campaign"}
          {!isOpen && <Plus className="size-4" />}
        </button>
      </div>

      {/* Campaign Creation Studio */}
      {isOpen && (
        <section className="premium-panel rounded-2xl p-5 space-y-6" data-testid="campaign-studio-form">
          <div className="border-b border-border/60 pb-3">
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Rocket className="size-4 text-accent" />
              Configure Sponsored Campaign
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Strictly separated from organic posting. Injected directly into social feeds with dedicated action card.
            </p>
          </div>

          {/* Quick Objective Presets */}
          <div className="space-y-2">
            <p className="eyebrow flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-accent" />
              Quick Campaign Objectives
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {OBJECTIVE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className="rounded-xl border border-border/70 bg-card/60 p-2.5 text-left transition hover:border-accent/60 hover:bg-muted/30"
                >
                  <p className="text-xs font-semibold text-foreground">{p.label}</p>
                  <p className="text-micro text-muted-foreground mt-0.5 truncate">{p.category}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Form Fields */}
            <div className="space-y-4">
              {brands.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Advertiser / Brand Identity
                  </label>
                  <select
                    value={selectedBrandId}
                    onChange={(e) => setSelectedBrandId(e.target.value)}
                    className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                  >
                    <option value="">Personal Profile</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} (Brand Page)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Creative Image / Media Poster URL
                </label>
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Primary Ad Copy (Post Caption)
                </label>
                <textarea
                  rows={3}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Tell your story or announce your launch..."
                  className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Category Tag (Eyebrow)
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="APP STORE, SERVICES, STORE"
                    className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    CTA Button Label
                  </label>
                  <select
                    value={ctaText}
                    onChange={(e) => {
                      setCtaText(e.target.value);
                      setActionLinkText(e.target.value);
                    }}
                    className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                  >
                    <option value="Sign up">Sign up</option>
                    <option value="Shop now">Shop now</option>
                    <option value="Book now">Book now</option>
                    <option value="Learn more">Learn more</option>
                    <option value="Install now">Install now</option>
                    <option value="Order now">Order now</option>
                    <option value="Contact us">Contact us</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Action Card Headline
                </label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Bold action headline..."
                  className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Destination URL
                </label>
                <input
                  type="text"
                  value={destinationUrl}
                  onChange={(e) => setDestinationUrl(e.target.value)}
                  placeholder="/market or https://..."
                  className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Campaign Placement Surface
                </label>
                <select
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as PromoPlacement)}
                  data-testid="promo-placement-select"
                  className="w-full rounded-xl border border-input bg-transparent p-2.5 text-sm"
                >
                  <option value="both">Feed &amp; Watch (Both)</option>
                  <option value="feed">Discovery Feed Only</option>
                  <option value="watch">Watch Video Slots Only</option>
                </select>
              </div>

              {/* Budget Tiers */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-2">
                  Select Promotional Budget &amp; Duration (Paid Platform Placement)
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {BUDGET_TIERS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setTier(b.id)}
                      className={cn(
                        "rounded-xl border p-2.5 text-center transition",
                        tier === b.id
                          ? "border-accent/80 bg-accent/15 text-foreground"
                          : "border-border/60 bg-card/60 text-muted-foreground hover:bg-muted/30"
                      )}
                    >
                      <p className="text-sm font-bold text-foreground">{b.price}</p>
                      <p className="text-xs font-semibold mt-0.5">{b.label}</p>
                      <p className="text-micro opacity-70 mt-0.5">{b.days}</p>
                      <p className="text-micro text-accent font-medium mt-1">{b.reach}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Live Facebook-Style Card Preview */}
            <div className="space-y-3">
              <p className="eyebrow flex items-center gap-1.5">
                <Tag className="size-3.5 text-accent" />
                Live Feed Preview (Facebook Style)
              </p>
              <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="size-10 rounded-full bg-accent/20 grid place-items-center text-sm font-bold text-accent">
                      {selectedBrandId ? "B" : "S"}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        {selectedBrandId
                          ? brands.find((b) => b.id === selectedBrandId)?.name || "Advertiser Page"
                          : "Scrlpets Sponsor"}
                      </p>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <span>Sponsored</span>
                        <span>·</span>
                        <span className="text-micro">🌐</span>
                      </p>
                    </div>
                  </div>
                  <span className="text-muted-foreground text-sm">⋯</span>
                </div>

                {/* Caption */}
                <div className="space-y-1">
                  <p className="text-sm text-foreground whitespace-pre-line">
                    {caption || "Your promotional caption will appear here..."}
                  </p>
                  <p className="text-sm font-semibold text-brand-link hover:underline cursor-pointer">
                    {actionLinkText || "Sign up"}
                  </p>
                </div>

                {/* Creative Poster */}
                <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/40">
                  {mediaUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaUrl} alt="Ad creative preview" className="w-full max-h-72 object-cover" />
                  ) : (
                    <div className="py-20 text-center text-xs text-muted-foreground">
                      No creative media loaded
                    </div>
                  )}

                  {/* Docked Action Card */}
                  <div className="border-t border-border/70 bg-muted/30 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                        <span>{category || "SPONSORED"}</span>
                        <Globe className="size-2.5 opacity-60" />
                      </p>
                      <p className="truncate text-sm font-semibold text-foreground">
                        {headline || "Action headline"}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex min-h-9 items-center justify-center gap-1 rounded-xl bg-primary/20 px-3.5 text-xs font-semibold text-brand-link">
                      {ctaText || "Sign up"}
                      <ExternalLink className="size-3 opacity-70" />
                    </span>
                  </div>
                </div>

                {/* Social Bar */}
                <div className="flex items-center justify-between border-t border-border/60 pt-2 text-xs text-muted-foreground">
                  <span className="hover:text-foreground cursor-pointer">👍 Like</span>
                  <span className="hover:text-foreground cursor-pointer">💬 Comment</span>
                  <span className="hover:text-foreground cursor-pointer">↗ Share</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 space-y-2">
                {savedNotice && (
                  <p
                    className="rounded-xl border border-secondary/45 bg-secondary/20 p-3 text-xs font-medium text-brand-spine"
                    role="status"
                  >
                    {savedNotice}
                  </p>
                )}
                {errorNotice && (
                  <p
                    className="rounded-xl border border-amber-700/35 bg-amber-500/12 p-3 text-xs font-medium text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
                    role="alert"
                  >
                    {errorNotice}
                  </p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveDraft(false)}
                    className="flex-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-input bg-card px-5 font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
                    data-testid="launch-campaign-button"
                  >
                    <Rocket className="size-4" />
                    {isPending
                      ? "Saving..."
                      : `Save Campaign Draft (${BUDGET_TIERS.find((b) => b.id === tier)?.price ?? ""} tier)`}
                  </button>
                  {paymentsEnabled && stripeConfigured && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleSaveDraft(true)}
                      className="flex-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-md transition hover:bg-primary/90 disabled:opacity-50"
                      data-testid="pay-launch-campaign-button"
                    >
                      Pay &amp; Launch ({BUDGET_TIERS.find((b) => b.id === tier)?.price ?? ""})
                    </button>
                  )}
                </div>
                {(!paymentsEnabled || !stripeConfigured) && (
                  <p className="text-micro text-muted-foreground">
                    Self-serve Stripe ad checkout activates automatically once online payments are enabled for this environment.
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Active Campaigns Feed List */}
      <div className="space-y-3">
        <p className="eyebrow">Your Campaigns &amp; Drafts ({promos.length})</p>
        {promos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/70 p-8 text-center bg-card/40">
            <Megaphone className="size-8 mx-auto text-muted-foreground/50 mb-2" />
            <p className="text-sm font-semibold text-foreground">No sponsored campaigns yet</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
              Ready to promote your supplies, services, or apps? Create your first sponsored campaign above to reach thousands of pet owners across Scrlpets.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {promos.map((p) => (
              <div key={p.id} className="premium-panel rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-block rounded-full border px-2 py-0.5 text-micro font-semibold uppercase",
                          statusBadgeClass(p.status),
                        )}
                      >
                        {p.status.replace("_", " ")}
                      </span>
                      <span className="inline-block rounded-md bg-muted/50 px-2 py-0.5 text-micro font-medium text-muted-foreground uppercase">
                        {p.placement} · {formatPrice(p.budgetCents, "usd")}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-foreground line-clamp-1">{p.ad.headline}</h4>
                    <p className="text-xs text-muted-foreground line-clamp-2">{p.ad.caption}</p>
                  </div>
                  {p.mediaUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.mediaUrl} alt="" className="size-14 rounded-xl object-cover shrink-0" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-2 font-mono text-micro">
                    <BarChart3 className="size-3.5" aria-hidden />
                    {p.impressionsCount} views · {p.clicksCount} clicks
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    {!p.stripePaymentIntentId && paymentsEnabled && stripeConfigured && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleCheckoutExisting(p.id)}
                        className="rounded-lg bg-primary px-2.5 py-1 text-micro font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        data-testid={`promo-pay-${p.id}`}
                      >
                        Pay &amp; Launch
                      </button>
                    )}
                    {p.stripePaymentIntentId && (p.status === "active" || p.status === "paused") && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          handleToggleStatus(p.id, p.status === "active" ? "paused" : "active")
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-input px-2.5 py-1 text-micro font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                        data-testid={`promo-toggle-${p.id}`}
                      >
                        {p.status === "active" ? (
                          <>
                            <Pause className="size-3" aria-hidden />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="size-3" aria-hidden />
                            Resume
                          </>
                        )}
                      </button>
                    )}
                    <Link
                      href={p.ad.destinationUrl}
                      target={p.ad.destinationUrl.startsWith("http") ? "_blank" : undefined}
                      className="inline-flex items-center gap-1 font-semibold text-brand-link hover:underline"
                    >
                      View
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
