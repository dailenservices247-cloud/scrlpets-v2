"use client";
import { useMemo, useState } from "react";
import {
  BadgeDollarSign,
  Building2,
  Film,
  Megaphone,
  PenSquare,
  Radio,
  Scissors,
  ShoppingBag,
  Store,
  Tv,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PostForm } from "./PostForm";
import { ListingForm } from "./ListingForm";
import { GoLiveForm } from "@/components/watch/GoLiveForm";
import type { BrandAccess } from "@/lib/brands/queries";
import type { MyGroup } from "@/lib/groups/queries";
import { cn } from "@/lib/utils";

export type ComposeAttribution = {
  postingAsType: "person" | "brand";
  brandId: string | null;
  aboutType: string;
  aboutId: string | null;
};

export type SubjectOption = { id: string; name: string; brandId?: string | null };
export type ComposerSubjects = {
  litters: SubjectOption[];
  services: SubjectOption[];
  products: SubjectOption[];
};

type Mode = "post" | "reel" | "long_video" | "live" | "listing";
type PostingAs = "person" | "brand";
type About = "none" | "product" | "brand" | "litter" | "service";

const modeOptions: {
  value: Mode;
  label: string;
  icon: typeof PenSquare;
}[] = [
  { value: "post", label: "Post", icon: PenSquare },
  { value: "reel", label: "Reel", icon: Film },
  { value: "long_video", label: "Long Video", icon: Tv },
  { value: "live", label: "Go Live", icon: Radio },
  { value: "listing", label: "Animal Listing", icon: BadgeDollarSign },
];

function normalizeMode(raw: string | null): Mode {
  if (raw === "listing") return "listing";
  if (raw === "reel") return "reel";
  if (raw === "long_video" || raw === "video") return "long_video";
  if (raw === "live" || raw === "stream") return "live";
  return "post";
}

export function ComposerTabs({
  userId,
  actorName,
  creatures,
  brands,
  subjects,
  groups = [],
  activeBrandId = null,
}: {
  userId: string;
  actorName: string;
  creatures: { id: string; name: string }[];
  brands: BrandAccess[];
  subjects: ComposerSubjects;
  groups?: MyGroup[];
  activeBrandId?: string | null;
}) {
  const searchParams = useSearchParams();
  const urlTab = normalizeMode(
    searchParams.get("mode") ?? searchParams.get("type") ?? searchParams.get("kind"),
  );
  const [tab, setTab] = useState<Mode>(urlTab);
  const [prevUrlTab, setPrevUrlTab] = useState<Mode>(urlTab);
  if (urlTab !== prevUrlTab) {
    setPrevUrlTab(urlTab);
    setTab(urlTab);
  }
  const initialMediaFocus = searchParams.get("media") === "1";
  const initialTagFocus = searchParams.get("tag") === "animal";
  // ?brand= (set by createBrand's redirect) preselects that brand and flips identity to Brand;
  // otherwise, inherits the user's active persona if they switched in the Menu.
  const requestedBrandId = searchParams.get("brand") ?? activeBrandId;
  const requestedBrand = brands.find((b) => b.id === requestedBrandId) ?? null;
  const [postingAs, setPostingAs] = useState<PostingAs>(requestedBrand ? "brand" : "person");
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(
    requestedBrand?.id ?? brands[0]?.id ?? null,
  );
  const [about, setAbout] = useState<About>("none");
  const [aboutId, setAboutId] = useState<string | null>(null);
  const selectedBrand = brands.find((b) => b.id === selectedBrandId) ?? null;
  const postingLabel = postingAs === "brand" ? (selectedBrand?.name ?? "Select a brand") : actorName;
  // A non-none subject must carry its entity id (the DB trigger enforces it too).
  const attribution = {
    postingAsType: postingAs,
    brandId: postingAs === "brand" ? selectedBrandId : null,
    aboutType: about !== "none" && !aboutId ? "none" : about,
    aboutId: about !== "none" ? aboutId : null,
  };
  // matrix row 3: a contributor cannot post as a restricted brand.
  const brandReady =
    postingAs === "person" ||
    (postingAs === "brand" && !!selectedBrandId && (selectedBrand?.canPostAs ?? false));
  const subjectPools: Record<Exclude<About, "none">, SubjectOption[]> = useMemo(
    () => ({
      product: subjects.products,
      brand: brands.map((b) => ({ id: b.id, name: b.name })),
      litter: subjects.litters,
      service: subjects.services,
    }),
    [subjects, brands],
  );
  const subjectLabel = useMemo(() => {
    if (about === "none") return "General update";
    const pool = subjectPools[about];
    return pool.find((e) => e.id === aboutId)?.name ?? "Pick one";
  }, [about, aboutId, subjectPools]);

  function selectMode(next: string) {
    const mode = normalizeMode(next);
    setTab(mode);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      params.set("mode", mode);
      window.history.replaceState(window.history.state, "", `/compose?${params.toString()}`);
    }
  }

  function handleSetPostingAs(next: PostingAs) {
    setPostingAs(next);
  }

  return (
    <div className="space-y-4 px-3 pb-24" data-testid="composer-alignment">
      {/* Top Bar: Persona Switcher & Unified Creation Modes */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {brands.length > 0 ? (
          <div
            className="flex max-w-full flex-wrap items-center gap-1 rounded-full border border-border/70 bg-muted/30 p-1"
            data-testid="posting-as-selector"
          >
            <button
              type="button"
              onClick={() => handleSetPostingAs("person")}
              aria-pressed={postingAs === "person"}
              className={cn(
                "flex min-h-9 max-w-[10rem] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition",
                postingAs === "person"
                  ? "bg-primary/20 text-brand-link shadow-xs"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              <UserRound className="size-3.5 shrink-0" />
              <span className="truncate">{actorName}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetPostingAs("brand")}
              aria-pressed={postingAs === "brand"}
              className={cn(
                "flex min-h-9 max-w-[10rem] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition",
                postingAs === "brand"
                  ? "bg-primary/20 text-brand-link shadow-xs"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              <Building2 className="size-3.5 shrink-0" />
              <span className="truncate">{selectedBrand?.name ?? "Brand"}</span>
            </button>
          </div>
        ) : (
          <div
            className="flex items-center gap-2 px-1 text-xs font-semibold text-muted-foreground"
            data-testid="posting-as-selector"
          >
            <UserRound className="size-4 text-brand-link" />
            <span>Posting as {actorName}</span>
          </div>
        )}

        {/* Unified Create Hub Modes */}
        <div
          className="flex flex-wrap gap-1 rounded-2xl bg-muted/45 p-1"
          role="group"
          aria-label="Create"
          data-testid="mode-selector"
        >
          {modeOptions.map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.value}
                type="button"
                onClick={() => selectMode(mode.value)}
                aria-pressed={tab === mode.value}
                data-testid={`compose-mode-${mode.value}`}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition sm:text-sm",
                  tab === mode.value
                    ? "bg-primary/20 text-brand-link shadow-xs"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Brand picker if brand mode is active */}
      {postingAs === "brand" && (
        <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5" data-testid="brand-picker">
          {brands.length > 0 ? (
            <label className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-muted-foreground">Post as which brand:</span>
              <select
                value={selectedBrandId ?? ""}
                onChange={(e) => setSelectedBrandId(e.target.value || null)}
                aria-label="Post as which brand"
                data-testid="brand-select"
                className="rounded-lg border border-input bg-card px-2.5 py-1 text-xs font-semibold text-foreground"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id} disabled={!b.canPostAs}>
                    {b.name}
                    {b.canPostAs ? "" : " — admins only"}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <Link
              href="/brands/new"
              data-testid="create-brand-cta"
              className="block text-center text-xs text-brand-link hover:underline"
            >
              Create a brand to post as one →
            </Link>
          )}
        </div>
      )}

      {/* Optional Subject Tagging */}
      {(subjects.litters.length > 0 ||
        subjects.services.length > 0 ||
        subjects.products.length > 0) && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs"
          data-testid="about-selector"
        >
          <span className="font-medium text-muted-foreground">Attach topic:</span>
          <button
            type="button"
            onClick={() => {
              setAbout("none");
              setAboutId(null);
            }}
            aria-pressed={about === "none"}
            className={cn(
              "rounded-lg px-2.5 py-1 font-medium transition",
              about === "none"
                ? "bg-primary/20 font-semibold text-brand-link"
                : "bg-muted/40 text-muted-foreground hover:bg-muted",
            )}
          >
            None
          </button>
          {subjects.litters.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAbout("litter");
                setAboutId(subjects.litters[0]?.id || null);
              }}
              aria-pressed={about === "litter"}
              data-testid="about-litter"
              className={cn(
                "rounded-lg px-2.5 py-1 font-medium transition",
                about === "litter"
                  ? "bg-amber-500/20 font-semibold text-amber-900 dark:bg-accent/20 dark:text-accent"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted",
              )}
            >
              🐾 Litter
            </button>
          )}
          {subjects.services.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAbout("service");
                setAboutId(subjects.services[0]?.id || null);
              }}
              aria-pressed={about === "service"}
              data-testid="about-service"
              className={cn(
                "rounded-lg px-2.5 py-1 font-medium transition",
                about === "service"
                  ? "bg-secondary/20 font-semibold text-brand-spine"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted",
              )}
            >
              Service
            </button>
          )}
          {subjects.products.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAbout("product");
                setAboutId(subjects.products[0]?.id || null);
              }}
              aria-pressed={about === "product"}
              data-testid="about-product"
              className={cn(
                "rounded-lg px-2.5 py-1 font-medium transition",
                about === "product"
                  ? "bg-primary/20 font-semibold text-brand-link"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted",
              )}
            >
              Offer
            </button>
          )}
          {about !== "none" && (
            <select
              value={aboutId ?? ""}
              onChange={(e) => setAboutId(e.target.value || null)}
              aria-label="Which one"
              data-testid="subject-select"
              className="rounded-lg border border-input bg-card px-2 py-1 text-xs font-semibold text-foreground"
            >
              <option value="">Select subject</option>
              {subjectPools[about].map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.name}
                </option>
              ))}
            </select>
          )}
          <span className="ml-auto text-micro text-muted-foreground" data-testid="attribution-preview">
            {postingLabel} · {subjectLabel}
          </span>
        </div>
      )}

      {/* Primary Form Surface */}
      <section className="premium-panel rounded-2xl p-4">
        {!brandReady && (
          <p className="mb-3 text-sm text-destructive" data-testid="brand-not-ready">
            Choose a brand before publishing as a brand.
          </p>
        )}
        {(tab === "post" || tab === "reel" || tab === "long_video") && (
          <PostForm
            userId={userId}
            creatures={creatures}
            attribution={attribution}
            groups={groups}
            disabled={!brandReady}
            initialMode={tab}
            initialMediaFocus={initialMediaFocus}
            initialTagFocus={initialTagFocus}
            onSwitchToListing={() => selectMode("listing")}
          />
        )}
        {tab === "live" && (
          <GoLiveForm
            creatures={creatures}
            attribution={attribution}
            disabled={!brandReady}
          />
        )}
        {tab === "listing" && (
          <ListingForm
            userId={userId}
            creatures={creatures}
            attribution={attribution}
            disabled={!brandReady}
          />
        )}
      </section>

      {/* Secondary Quick Links for Supplies, Services & Studio */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-foreground">
            Selling supplies, offering a service, or launching a campaign?
          </p>
          <p className="text-micro text-muted-foreground">
            Jump directly to commercial stock, service packages, or promotions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/brand-os?tab=inventory"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted/60"
            data-testid="compose-quick-supplies"
          >
            <ShoppingBag className="size-3.5 text-brand-link" aria-hidden />
            Sell Supplies
          </Link>
          <Link
            href="/brand-os?tab=services"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted/60"
            data-testid="compose-quick-services"
          >
            <Scissors className="size-3.5 text-brand-link" aria-hidden />
            Offer Service
          </Link>
          <Link
            href="/brand-os?tab=promotions"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted/60"
          >
            <Megaphone className="size-3.5 text-accent" aria-hidden />
            Ad Studio
          </Link>
          <Link
            href="/brand-os"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted/60"
          >
            <Building2 className="size-3.5 text-muted-foreground" aria-hidden />
            Brand OS
          </Link>
          <Link
            href="/market/offer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary/15 px-3 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
          >
            <Store className="size-3.5" aria-hidden />
            Sell in Marketplace
          </Link>
        </div>
      </div>
    </div>
  );
}
