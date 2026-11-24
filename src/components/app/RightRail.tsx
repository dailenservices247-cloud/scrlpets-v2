"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  CalendarDays,
  HeartPulse,
  LifeBuoy,
  Radio,
  Scale,
  ShieldCheck,
  Sparkles,
  Tv,
  Users,
} from "lucide-react";
import { formatTopicQuery, getTrendingTopics } from "@/lib/search/trending";

const QUICK_SPECIES = [
  { label: "Dogs", query: "dog" },
  { label: "Cats", query: "cat" },
  { label: "Birds", query: "bird" },
  { label: "Reptiles", query: "reptile" },
  { label: "Rabbits", query: "rabbit" },
  { label: "Fish", query: "fish" },
] as const;

export function RightRail() {
  const pathname = usePathname();
  const hotTopics = getTrendingTopics().slice(0, 6);

  const inAnimalContext =
    pathname.startsWith("/pack") ||
    pathname.startsWith("/c/") ||
    pathname.startsWith("/health");
  const inOrdersContext =
    pathname.startsWith("/orders") ||
    pathname.startsWith("/cart") ||
    pathname.startsWith("/listing/");

  return (
    <aside
      className="sticky top-0 hidden h-dvh w-60 min-[1280px]:w-72 min-[1440px]:w-80 shrink-0 flex-col gap-5 overflow-y-auto p-4 min-[1140px]:flex scrollbar-none"
      data-testid="right-rail"
      aria-label="Live Watch, Discovery Topics, and Compliance"
    >
      {/* 1. Live Now & Watch Hub Promo Card */}
      <section className="space-y-2.5" data-testid="right-rail-watch-card">
        <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
          Watch &amp; Live
        </p>

        <div className="premium-panel rounded-2xl p-3.5 space-y-3">
          <div className="flex items-start gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-link">
              <Tv className="size-4.5" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden />
                <span className="text-micro font-bold uppercase tracking-wider text-brand-link">
                  Watch Hub
                </span>
              </div>
              <p className="mt-0.5 text-xs font-semibold text-foreground">
                Reels, Long Videos &amp; Live Streams
              </p>
              <p className="mt-0.5 text-micro leading-normal text-muted-foreground">
                Kennel walkthroughs, training clips, and scheduled broadcasts.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/watch?tab=live"
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary/15 px-3 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
            >
              <Radio className="size-3.5" aria-hidden />
              <span>Watch Live</span>
            </Link>
            <Link
              href="/compose?mode=live"
              className="inline-flex min-h-9 items-center justify-center rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted"
            >
              Go Live
            </Link>
          </div>
        </div>
      </section>

      <div className="h-px w-full bg-border/60" />

      {/* 2. Quick Species & Trending Topic Filter Chips */}
      <section className="space-y-3" data-testid="right-rail-topics">
        <div className="flex items-center justify-between">
          <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
            Quick Explore
          </p>
          <Link href="/search" className="text-micro font-medium text-brand-link hover:underline">
            All filters
          </Link>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_SPECIES.map((sp) => (
            <Link
              key={sp.query}
              href={`/search?species=${encodeURIComponent(sp.query)}`}
              className="rounded-full border border-border/75 bg-card/70 px-2.5 py-1 text-micro font-medium text-foreground transition hover:border-primary/50 hover:text-brand-link"
            >
              {sp.label}
            </Link>
          ))}
        </div>

        <div className="space-y-1.5">
          <p className="text-micro font-medium text-muted-foreground">Trending Topics</p>
          <div className="flex flex-wrap gap-1.5">
            {hotTopics.map((topic) => (
              <Link
                key={topic.tag}
                href={formatTopicQuery(topic.tag)}
                className="rounded-full border border-border/60 bg-muted/35 px-2.5 py-1 text-micro font-medium text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              >
                {topic.tag}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px w-full bg-border/60" />

      {/* 3. Contextual Studio / Care / Order Spotlight */}
      <section className="space-y-2" data-testid="right-rail-context-card">
        <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
          {inOrdersContext
            ? "Buyer Protection & Orders"
            : inAnimalContext
              ? "Animal Care Tools"
              : "Community & Studio"}
        </p>

        <div className="space-y-1">
          {inOrdersContext ? (
            <>
              <Link
                href="/orders"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <ShieldCheck className="size-4 shrink-0 text-brand-link" aria-hidden />
                <span className="truncate">Active Orders &amp; Held Payments</span>
              </Link>
              <Link
                href="/settings/verification"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <Sparkles className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
                <span className="truncate">Identity Verification</span>
              </Link>
            </>
          ) : inAnimalContext ? (
            <>
              <Link
                href="/health"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <HeartPulse className="size-4 shrink-0 text-brand-link" aria-hidden />
                <span className="truncate">Health &amp; Vaccine Reminders</span>
              </Link>
              <Link
                href="/calendar"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <CalendarDays className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
                <span className="truncate">Care &amp; Booking Calendar</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/groups"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <Users className="size-4 shrink-0 text-brand-link" aria-hidden />
                <span className="truncate">Breed &amp; Species Groups</span>
              </Link>
              <Link
                href="/guides"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <BookOpen className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
                <span className="truncate">Stewardship Guides</span>
              </Link>
              <Link
                href="/brand-os"
                className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
              >
                <Building2 className="size-4 shrink-0 text-brand-link" aria-hidden />
                <span className="truncate">Brand OS Studio</span>
              </Link>
            </>
          )}
        </div>
      </section>

      <div className="h-px w-full bg-border/60" />

      {/* 4. Compliance & Help */}
      <section className="flex-1 space-y-2" data-testid="right-rail-compliance">
        <p className="text-micro font-semibold uppercase tracking-wider text-muted-foreground">
          Compliance &amp; Help
        </p>

        <div className="space-y-1">
          <Link
            href="/guides/animal-legality"
            className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
          >
            <Scale className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
            <span className="truncate">Statutory Animal Legality</span>
          </Link>
          <Link
            href="/guidelines"
            className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
          >
            <ShieldCheck className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
            <span className="truncate">Community Guidelines</span>
          </Link>
          <Link
            href="/support"
            className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
          >
            <LifeBuoy className="size-4 shrink-0 text-secondary-foreground" aria-hidden />
            <span className="truncate">Help &amp; Support</span>
          </Link>
        </div>
      </section>

      {/* Footer copyright & links */}
      <div className="space-x-1.5 pt-2 text-micro text-muted-foreground">
        <Link href="/privacy" className="hover:underline">Privacy</Link>
        <span>·</span>
        <Link href="/terms" className="hover:underline">Terms</Link>
        <span>·</span>
        <Link href="/support" className="hover:underline">Support</Link>
        <span>·</span>
        <span>Scrlpets © 2026</span>
      </div>
    </aside>
  );
}
