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
  Film,
  Gift,
  HeartPulse,
  HelpCircle,
  LifeBuoy,
  LogOut,
  Network,
  Package,
  Palette,
  PawPrint,
  Scale,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Store,
  Truck,
  Users,
  UsersRound,
} from "lucide-react";
import { LanguageSwitcher } from "@/components/settings/LanguageSwitcher";
import { setThemeMode } from "@/lib/settings/actions";
import { DEFAULT_THEME_MODE, type ThemeMode } from "@/lib/settings/constants";
import type { Locale } from "@/lib/i18n/locale";
import { cn } from "@/lib/utils";

function applyThemeAttribute(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", mode);
  root.classList.toggle("dark", mode !== "light");
}

type ShortcutTile = {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  toneClass: string;
  testId?: string;
};

const SHORTCUT_TILES: readonly ShortcutTile[] = [
  {
    href: "/watch",
    label: "Watch",
    hint: "Reels, videos & live",
    icon: Film,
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
    href: "/pack",
    label: "Pack",
    hint: "Connected keepers",
    icon: Users,
    toneClass: "bg-secondary/20 text-secondary-foreground",
  },
  {
    href: "/groups",
    label: "Groups",
    hint: "Breeds & species",
    icon: UsersRound,
    toneClass: "bg-secondary/20 text-secondary-foreground",
  },
  {
    href: "/guides",
    label: "Guides",
    hint: "Care & compliance",
    icon: BookOpen,
    toneClass: "bg-muted text-foreground",
  },
  {
    href: "/orders",
    label: "Orders",
    hint: "Deals & handovers",
    icon: Package,
    toneClass: "bg-primary/15 text-brand-link",
    testId: "menu-orders-row",
  },
  {
    href: "/saved",
    label: "Saved",
    hint: "Bookmarked posts",
    icon: Bookmark,
    toneClass: "bg-accent/20 text-foreground",
  },
  {
    href: "/health",
    label: "Health",
    hint: "Care & reminders",
    icon: HeartPulse,
    toneClass: "bg-secondary/20 text-secondary-foreground",
  },
  {
    href: "/applications",
    label: "Applications",
    hint: "Adoptions & waitlists",
    icon: ClipboardList,
    toneClass: "bg-muted text-foreground",
  },
  {
    href: "/rewards",
    label: "Rewards",
    hint: "Standing & points",
    icon: Gift,
    toneClass: "bg-accent/20 text-foreground",
  },
  {
    href: "/litters",
    label: "Litters",
    hint: "Cohorts & weights",
    icon: PawPrint,
    toneClass: "bg-primary/15 text-brand-link",
  },
  {
    href: "/calendar",
    label: "Calendar",
    hint: "Events & bookings",
    icon: CalendarDays,
    toneClass: "bg-secondary/20 text-secondary-foreground",
  },
  {
    href: "/tree",
    label: "Tree",
    hint: "Pedigree & lineage",
    icon: Network,
    toneClass: "bg-secondary/20 text-secondary-foreground",
  },
];

const THEME_BUTTONS: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: "matte", label: "Matte Gray" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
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
  const [brandsOpen, setBrandsOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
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

  return (
    <div className="mt-5 space-y-5 px-4 pb-6">
      {/* 2-Column Responsive Facebook-Style Shortcut Tiles */}
      <section aria-label="All shortcuts" data-testid="menu-shortcuts-grid">
        <p className="eyebrow mb-2.5">All shortcuts</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {SHORTCUT_TILES.map((tile) => {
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
                  <div className="truncate text-ui font-semibold text-foreground leading-tight">
                    {tile.label}
                  </div>
                  <div className="mt-0.5 truncate text-micro text-muted-foreground leading-tight">
                    {tile.hint}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Collapsible Brands & Studio (signed-in only) */}
      {signedIn && (
        <section
          className="premium-panel overflow-hidden rounded-2xl"
          data-testid="menu-group-your-program"
        >
          <button
            type="button"
            onClick={() => setBrandsOpen((v) => !v)}
            aria-expanded={brandsOpen}
            className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-muted/40"
          >
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-link">
                <Building2 className="size-4.5" aria-hidden />
              </span>
              <div>
                <div className="text-ui font-semibold text-foreground">Brands &amp; Studio</div>
                <div className="text-micro text-muted-foreground">
                  Manage pages, animals, listings &amp; orders
                </div>
              </div>
            </div>
            <ChevronDown
              className={cn(
                "size-4.5 shrink-0 text-muted-foreground transition-transform",
                brandsOpen && "rotate-180",
              )}
              aria-hidden
            />
          </button>

          {brandsOpen && (
            <div className="divide-y divide-border/40 border-t border-border/50 px-2 py-1.5">
              <Link
                href="/brand-os"
                data-testid="menu-brand-os-row"
                className="flex min-h-12 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-brand-link">
                  <Building2 className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-ui font-medium text-foreground">Brand OS</div>
                  <div className="text-micro text-muted-foreground">
                    Creator &amp; business command center
                  </div>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>

              {viewerIsTransporter && (
                <Link
                  href="/jobs"
                  data-testid="menu-transport-jobs-row"
                  className="flex min-h-12 items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-muted/50"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary/20 text-secondary-foreground">
                    <Truck className="size-4" aria-hidden />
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
            </div>
          )}
        </section>
      )}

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
          </div>
        )}
      </section>

      {/* Settings & Governance */}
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
              Account Center, security, payouts &amp; preferences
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
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border/80 bg-card/60 px-4 text-sm font-semibold text-muted-foreground transition hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
            data-testid="menu-signout"
          >
            <LogOut className="size-4" aria-hidden />
            <span>Sign out</span>
          </button>
        </form>
      ) : (
        <Link
          href="/login"
          className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
        >
          Sign in
        </Link>
      )}
    </div>
  );
}
