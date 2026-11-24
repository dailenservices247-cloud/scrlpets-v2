"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  Banknote,
  Bell,
  BookOpen,
  ChevronRight,
  CircleUser,
  CreditCard,
  Eye,
  FileText,
  Languages,
  Lock,
  Palette,
  Scale,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { setThemeMode } from "@/lib/settings/actions";
import { DEFAULT_THEME_MODE, type ThemeMode } from "@/lib/settings/constants";
import { cn } from "@/lib/utils";

function applyThemeAttribute(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", mode);
  root.classList.toggle("dark", mode !== "light");
}

export type SettingsIconKey =
  | "profile"
  | "account"
  | "verification"
  | "preferences"
  | "notifications"
  | "privacy"
  | "payouts"
  | "subscription"
  | "referrals"
  | "animalLegality"
  | "guidelines"
  | "terms"
  | "privacyPolicy";

export type SettingsRowItem = {
  href: string;
  testid: string;
  iconKey: SettingsIconKey;
  title: string;
  subtitle: string;
  color: string;
  statusLabel?: string;
  statusTone?: "spine" | "wine" | "amber" | "neutral";
};

export type SettingsGroupItem = {
  id: "account" | "experience" | "commerce" | "legal";
  title: string;
  rows: SettingsRowItem[];
};

const ICON_MAP: Record<SettingsIconKey, LucideIcon> = {
  profile: CircleUser,
  account: ShieldCheck,
  verification: BadgeCheck,
  preferences: Languages,
  notifications: Bell,
  privacy: Eye,
  payouts: Banknote,
  subscription: CreditCard,
  referrals: UserPlus,
  animalLegality: Scale,
  guidelines: BookOpen,
  terms: FileText,
  privacyPolicy: Lock,
};

const STATUS_TONE_CLASS: Record<NonNullable<SettingsRowItem["statusTone"]>, string> = {
  spine: "border-secondary/40 bg-secondary/15 text-secondary-foreground",
  wine: "border-primary/40 bg-primary/10 text-brand-link",
  amber: "border-accent/45 bg-accent/15 text-foreground",
  neutral: "border-border/70 bg-muted/60 text-muted-foreground",
};

export function SettingsCenterClient({
  groups,
  title,
  subtitle,
  backLabel,
  labels,
  initialThemeMode = DEFAULT_THEME_MODE,
}: {
  groups: SettingsGroupItem[];
  title: string;
  subtitle: string;
  backLabel: string;
  labels: {
    accountCenterEyebrow: string;
    searchPlaceholder: string;
    searchEmptyTemplate: string;
    clearSearch: string;
    categoriesAll: string;
    appearanceLabel: string;
    themeLabels: Record<ThemeMode, string>;
  };
  initialThemeMode?: ThemeMode;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<"all" | SettingsGroupItem["id"]>("all");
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

  const normalizedQuery = query.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    return groups
      .filter((group) => selectedGroup === "all" || group.id === selectedGroup)
      .map((group) => {
        if (!normalizedQuery) return group;
        const groupMatches = group.title.toLowerCase().includes(normalizedQuery);
        const rows = groupMatches
          ? group.rows
          : group.rows.filter((row) =>
              `${row.title} ${row.subtitle} ${row.statusLabel ?? ""}`
                .toLowerCase()
                .includes(normalizedQuery),
            );
        return { ...group, rows };
      })
      .filter((group) => group.rows.length > 0);
  }, [groups, normalizedQuery, selectedGroup]);

  const totalCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.rows.length, 0),
    [groups],
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{labels.accountCenterEyebrow}</p>
          <h1 className="mt-1 font-serif text-3xl font-normal tracking-tight text-foreground sm:text-4xl">
            {title}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <Link
          href="/menu"
          className="inline-flex min-h-10 items-center rounded-xl border border-border/70 bg-card px-3.5 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          {backLabel}
        </Link>
      </header>

      {/* Search Bar + Mobile Category Pills */}
      <div className="mb-6 space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={labels.searchPlaceholder}
            aria-label={labels.searchPlaceholder}
            data-testid="settings-search-input"
            className="min-h-11 w-full rounded-2xl border border-border/80 bg-card/80 pl-10 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={labels.clearSearch}
              className="absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>

        <nav
          aria-label="Settings categories"
          className="flex gap-2 overflow-x-auto pb-1 md:hidden"
        >
          <button
            type="button"
            onClick={() => setSelectedGroup("all")}
            className={cn(
              "inline-flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-xs font-semibold transition",
              selectedGroup === "all"
                ? "border-primary/60 bg-primary/15 text-brand-link"
                : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60",
            )}
          >
            {labels.categoriesAll}
          </button>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedGroup(g.id)}
              className={cn(
                "inline-flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-xs font-semibold transition",
                selectedGroup === g.id
                  ? "border-primary/60 bg-primary/15 text-brand-link"
                  : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60",
              )}
            >
              {g.title}
            </button>
          ))}
        </nav>
      </div>

      {/* Two-Pane Account Center on Desktop, Inset Grouped Rows on Mobile */}
      <div className="md:flex md:items-start md:gap-6">
        {/* Sticky Left Category Nav (Desktop) */}
        <aside className="hidden md:sticky md:top-6 md:flex md:w-60 md:shrink-0 md:flex-col md:gap-4">
          <nav
            aria-label="Settings sections"
            className="premium-panel flex flex-col gap-1 rounded-2xl p-2"
            data-testid="settings-category-nav"
          >
            <button
              type="button"
              onClick={() => setSelectedGroup("all")}
              className={cn(
                "flex min-h-10 items-center justify-between rounded-xl px-3 text-left text-xs font-semibold transition",
                selectedGroup === "all"
                  ? "bg-primary/15 text-brand-link"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <span>{labels.categoriesAll}</span>
              <span className="font-mono text-micro">{totalCount}</span>
            </button>
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGroup(g.id)}
                className={cn(
                  "flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-semibold transition",
                  selectedGroup === g.id
                    ? "bg-primary/15 text-brand-link"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <span className="truncate">{g.title}</span>
                <span className="font-mono text-micro">{g.rows.length}</span>
              </button>
            ))}
          </nav>

          {/* Compact Live Surface Mode Switcher */}
          <div className="premium-panel rounded-2xl p-3">
            <div className="flex items-center gap-1.5">
              <Palette className="size-3.5 text-brand-link" aria-hidden />
              <span className="eyebrow">{labels.appearanceLabel}</span>
            </div>
            <div className="mt-2.5 flex flex-col gap-1.5">
              {(["matte", "dark", "light"] as const).map((mode) => {
                const active = themeMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleThemeSwitch(mode)}
                    data-testid={`settings-theme-${mode}`}
                    className={cn(
                      "flex min-h-9 items-center justify-between rounded-xl border px-3 text-xs font-semibold transition",
                      active
                        ? "border-primary/60 bg-primary/15 text-brand-link"
                        : "border-border/70 bg-background/50 text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                    )}
                  >
                    <span>{labels.themeLabels[mode]}</span>
                    {active && <span className="font-mono text-micro">Active</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="min-w-0 flex-1 space-y-6" data-testid="settings-rows">
          {filteredGroups.length === 0 ? (
            <div
              className="premium-panel rounded-2xl p-8 text-center"
              data-testid="settings-search-empty"
            >
              <p className="text-sm font-medium text-foreground">
                {labels.searchEmptyTemplate.replace("{query}", query.trim())}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSelectedGroup("all");
                }}
                className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-primary/15 px-4 text-xs font-semibold text-brand-link transition hover:bg-primary/25"
              >
                {labels.clearSearch}
              </button>
            </div>
          ) : (
            filteredGroups.map((group) => (
              <section key={group.id} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-micro font-bold uppercase tracking-wider text-muted-foreground">
                    {group.title}
                  </h2>
                  <span className="font-mono text-micro text-muted-foreground">
                    {group.rows.length}
                  </span>
                </div>

                {/* Single DOM list: inset grouped container on mobile, 2-col card grid on desktop */}
                <div className="premium-panel divide-y divide-border/40 overflow-hidden rounded-2xl md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:overflow-visible md:border-0 md:bg-transparent md:shadow-none">
                  {group.rows.map((row) => {
                    const Icon = ICON_MAP[row.iconKey];
                    return (
                      <Link
                        key={row.href}
                        href={row.href}
                        data-testid={row.testid}
                        className="group flex min-h-14 items-center gap-3.5 px-4 py-3 transition hover:bg-muted/50 md:rounded-2xl md:border md:border-border/70 md:bg-card/85 md:p-4 md:shadow-sm md:hover:border-primary/45 md:hover:bg-card"
                      >
                        <span
                          className={cn(
                            "grid size-9 shrink-0 place-items-center rounded-xl md:size-10",
                            row.color,
                          )}
                        >
                          <Icon className="size-4 md:size-4.5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-ui font-semibold text-foreground leading-tight">
                              {row.title}
                            </span>
                            {row.statusLabel && (
                              <span
                                className={cn(
                                  "hidden shrink-0 rounded-full border px-2 py-0.5 font-mono text-micro font-semibold sm:inline-flex",
                                  STATUS_TONE_CLASS[row.statusTone ?? "neutral"],
                                )}
                              >
                                {row.statusLabel}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-micro text-muted-foreground leading-normal">
                            {row.subtitle}
                          </div>
                        </div>
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground/70 transition group-hover:translate-x-0.5 group-hover:text-foreground"
                          aria-hidden
                        />
                      </Link>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
