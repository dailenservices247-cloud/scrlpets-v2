"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Bookmark,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Gift,
  GitFork,
  HeartPulse,
  HelpCircle,
  LifeBuoy,
  LogOut,
  Package,
  Palette,
  PawPrint,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Truck,
  Tv,
  UsersRound,
} from "lucide-react";
import { LanguageSwitcher } from "@/components/settings/LanguageSwitcher";
import { setThemeMode } from "@/lib/settings/actions";
import { DEFAULT_THEME_MODE, type ThemeMode } from "@/lib/settings/constants";
import { THEME_BUTTONS, applyThemeAttribute } from "@/lib/settings/theme-client";
import type { Locale } from "@/lib/i18n/locale";
import { cn } from "@/lib/utils";

type ShortcutTile = {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  toneClass: string;
  testId?: string;
  requiresAuth?: boolean;
};

const SHORTCUT_SECTIONS: ReadonlyArray<{
  id: string;
  eyebrow: string;
  tiles: readonly ShortcutTile[];
}> = [
  {
    id: "explore",
    eyebrow: "Explore & Commerce",
    tiles: [
      {
        href: "/watch",
        label: "Watch",
        hint: "Reels, videos & live",
        icon: Tv,
        toneClass: "bg-primary/15 text-brand-link",
      },
      {
        href: "/market",
        label: "Market",
        hint: "Animals, gear & care",
        icon: Store,
        toneClass: "bg-primary/15 text-brand-link",
      },
      {
        href: "/cart",
        label: "Cart",
        hint: "Supplies & checkout",
        icon: ShoppingBag,
        toneClass: "bg-accent/20 text-foreground",
      },
      {
        href: "/orders",
        label: "Orders",
        hint: "Deals & handovers",
        icon: Package,
        toneClass: "bg-primary/15 text-brand-link",
        testId: "menu-orders-row",
        requiresAuth: true,
      },
      {
        href: "/groups",
        label: "Groups",
        hint: "Breeds & species",
        icon: UsersRound,
        toneClass: "bg-secondary/20 text-brand-spine",
      },
      {
        href: "/guides",
        label: "Guides",
        hint: "Care & compliance",
        icon: BookOpen,
        toneClass: "bg-muted text-foreground",
      },
    ],
  },
  {
    id: "pack",
    eyebrow: "Pack, Health & Lineage",
    tiles: [
      {
        href: "/pack",
        label: "Pack",
        hint: "Connected keepers",
        icon: PawPrint,
        toneClass: "bg-secondary/20 text-brand-spine",
        requiresAuth: true,
      },
      {
        href: "/tree",
        label: "Lineage Tree",
        hint: "Pedigree & COI",
        icon: GitFork,
        toneClass: "bg-secondary/20 text-brand-spine",
      },
      {
        href: "/litters",
        label: "Litters",
        hint: "Cohorts & weights",
        icon: Sparkles,
        toneClass: "bg-primary/15 text-brand-link",
      },
      {
        href: "/health",
        label: "Health",
        hint: "Care & reminders",
        icon: HeartPulse,
        toneClass: "bg-secondary/20 text-brand-spine",
        requiresAuth: true,
      },
      {
        href: "/calendar",
        label: "Calendar",
        hint: "Events & bookings",
        icon: CalendarDays,
        toneClass: "bg-secondary/20 text-brand-spine",
        requiresAuth: true,
      },
      {
        href: "/saved",
        label: "Saved",
        hint: "Bookmarked posts",
        icon: Bookmark,
        toneClass: "bg-accent/20 text-foreground",
        requiresAuth: true,
      },
    ],
  },
  {
    id: "perks",
    eyebrow: "Applications & Standing",
    tiles: [
      {
        href: "/applications",
        label: "Applications",
        hint: "Adoptions & waitlists",
        icon: ClipboardList,
        toneClass: "bg-muted text-foreground",
        requiresAuth: true,
      },
      {
        href: "/rewards",
        label: "Rewards",
        hint: "Standing & points",
        icon: Gift,
        toneClass: "bg-accent/20 text-foreground",
        requiresAuth: true,
      },
    ],
  },
];

export function ModernMenuClient({
  signedIn,
  viewerIsAdmin,
  viewerIsTransporter,
  initialThemeMode = DEFAULT_THEME_MODE,
  initialLocale,
}: {
  signedIn: boolean;
  viewerIsAdmin: boolean;
  viewerIsTransporter: boolean;
  initialThemeMode?: ThemeMode;
  initialLocale: Locale;
}) {
  const router = useRouter();
  const [helpOpen, setHelpOpen] = useState(true);
  const [themeMode, setChosenThemeMode] = useState<ThemeMode>(initialThemeMode);
  const [, startTransition] = useTransition();

  function handleThemeSwitch(nextMode: ThemeMode) {
    setChosenThemeMode(nextMode);
    applyThemeAttribute(nextMode);
    startTransition(async () => {
      await setThemeMode(nextMode);
      router.refresh();
    });
  }

  const visibleSections = SHORTCUT_SECTIONS.map((sec) => ({
    ...sec,
    tiles: sec.tiles.filter((tile) => signedIn || !tile.requiresAuth),
  })).filter((sec) => sec.tiles.length > 0);

  return (
    <div className="mt-5 space-y-5 px-4 pb-6">
      {/* Settings & Account Center First (1-tap Facebook-style entry) */}
      <section className="premium-panel divide-y divide-border/40 overflow-hidden rounded-2xl">
        <Link
          href="/settings"
          data-testid="menu-settings-row"
          className="flex min-h-13 items-center gap-3 px-4 py-3 transition hover:bg-muted/40"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-link">
            <Settings className="size-4.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-ui font-semibold text-foreground">Settings &amp; Privacy</div>
            <div className="text-micro text-muted-foreground">
              Account, security, payouts, blocked accounts &amp; preferences
            </div>
          </div>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>

        {viewerIsAdmin && (
          <Link
            href="/admin"
            className="flex min-h-12 items-center gap-3 px-4 py-3 transition hover:bg-muted/40"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-destructive/15 text-destructive">
              <ShieldAlert className="size-4.5" aria-hidden />
            </span>
            <span className="flex-1 text-ui font-semibold text-foreground">Admin Console</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        )}
      </section>

      {/* Studio & Operator Tools (signed-in only) */}
      {signedIn && (
        <section
          className="premium-panel divide-y divide-border/40 overflow-hidden rounded-2xl"
          data-testid="menu-group-your-program"
        >
          <Link
            href="/brand-os"
            data-testid="menu-brand-os-row"
            className="flex min-h-13 items-center gap-3 px-4 py-3 transition hover:bg-muted/50"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-link">
              <Building2 className="size-4.5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-ui font-semibold text-foreground">Brand OS Studio</div>
              <div className="text-micro text-muted-foreground">
                Pages, catalog inventory, services, bookings &amp; promos
              </div>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>

          {viewerIsTransporter && (
            <Link
              href="/jobs"
              data-testid="menu-transport-jobs-row"
              className="flex min-h-12 items-center gap-3 px-4 py-3 transition hover:bg-muted/50"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary/20 text-brand-spine">
                <Truck className="size-4.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-ui font-medium text-foreground">
                  Transport Jobs &amp; Quotes
                </div>
                <div className="text-micro text-muted-foreground">
                  Assigned routes &amp; welfare logs
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          )}
        </section>
      )}

      {/* Grouped Shortcut Tiles */}
      <div className="space-y-5" data-testid="menu-shortcuts-grid">
        {visibleSections.map((section) => (
          <section key={section.id} aria-label={section.eyebrow}>
            <p className="eyebrow mb-2.5">{section.eyebrow}</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {section.tiles.map((tile) => {
                const Icon = tile.icon;
                return (
                  <Link
                    key={tile.href}
                    href={tile.href}
                    data-testid={tile.testId}
                    className="group premium-panel flex min-h-16 items-center gap-3 rounded-2xl p-3 transition hover:border-primary/45 hover:bg-muted/40 active:scale-[0.99]"
                  >
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl transition group-hover:scale-105",
                        tile.toneClass,
                      )}
                    >
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-ui font-semibold leading-tight text-foreground">
                        {tile.label}
                      </div>
                      <div className="mt-0.5 truncate text-micro leading-tight text-muted-foreground">
                        {tile.hint}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Collapsible Help & App Accordion */}
      <section
        className="premium-panel overflow-hidden rounded-2xl"
        data-testid="menu-group-help-app"
      >
        <button
          type="button"
          onClick={() => setHelpOpen((v) => !v)}
          aria-expanded={helpOpen}
          className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-muted/40"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
              <HelpCircle className="size-4.5" aria-hidden />
            </span>
            <div>
              <div className="text-ui font-semibold text-foreground">Help &amp; App</div>
              <div className="text-micro text-muted-foreground">
                Install app, support, FAQ &amp; guidelines
              </div>
            </div>
          </div>
          <ChevronDown
            className={cn(
              "size-4.5 shrink-0 text-muted-foreground transition-transform",
              helpOpen && "rotate-180",
            )}
            aria-hidden
          />
        </button>

        {helpOpen && (
          <div className="divide-y divide-border/40 border-t border-border/50 px-2 py-1.5">
            <Link
              href="/install"
              data-testid="menu-install-app-row"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <Smartphone className="size-4 shrink-0 text-brand-link" aria-hidden />
              <span className="flex-1 text-ui font-medium">Install App</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
            <Link
              href="/support"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <LifeBuoy className="size-4 shrink-0 text-brand-link" aria-hidden />
              <span className="flex-1 text-ui font-medium">Support</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
            <Link
              href="/faq"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <HelpCircle className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex-1 text-ui font-medium">FAQ</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
            <Link
              href="/guidelines"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <Scale className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex-1 text-ui font-medium">Community Guidelines</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
            <Link
              href="/dispute-policy"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <Scale className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex-1 text-ui font-medium">Dispute Policy</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
            <Link
              href="/security"
              className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
            >
              <ShieldCheck className="size-4 shrink-0 text-brand-link" aria-hidden />
              <span className="flex-1 text-ui font-medium">Security Center</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </div>
        )}
      </section>

      {/* Inline 3-Mode Theme & Language Switcher */}
      <section
        className="premium-panel space-y-4 rounded-2xl p-4"
        data-testid="menu-appearance-card"
      >
        <div>
          <div className="flex items-center gap-2">
            <Palette className="size-4 text-brand-link" aria-hidden />
            <p className="eyebrow">Surface Mode</p>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {THEME_BUTTONS.map((opt) => {
              const active = themeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleThemeSwitch(opt.id)}
                  data-testid={`menu-theme-${opt.id}`}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 text-meta font-semibold transition",
                    active
                      ? "border-primary/70 bg-primary/15 text-brand-link"
                      : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-border/50 pt-4">
          <LanguageSwitcher current={initialLocale} />
        </div>
      </section>

      {/* Auth CTA */}
      {signedIn ? (
        <form action="/auth/signout" method="post">
          <button
            type="submit"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border/80 bg-card/60 px-4 text-ui font-semibold text-muted-foreground transition hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
            data-testid="menu-signout"
          >
            <LogOut className="size-4" aria-hidden />
            <span>Sign out</span>
          </button>
        </form>
      ) : (
        <Link
          href="/login"
          className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-ui font-semibold text-primary-foreground transition hover:opacity-90"
        >
          Sign in
        </Link>
      )}
    </div>
  );
}
