"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe, Ruler, Clock, Video, Heart, Check, Accessibility, Palette } from "lucide-react";
import { setLocale } from "@/lib/i18n/actions";
import { LOCALES, type Locale } from "@/lib/i18n/locale";
import { savePreferences, setThemeMode } from "@/lib/settings/actions";
import {
  DEFAULT_THEME_MODE,
  resolveThemeMode,
  type ThemeMode,
} from "@/lib/settings/constants";
import { applyThemeAttribute } from "@/lib/settings/theme-client";
import { cn } from "@/lib/utils";

function applyA11yAttributes(next: {
  reduceMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
}) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (next.reduceMotion) root.setAttribute("data-reduce-motion", "true");
  else root.removeAttribute("data-reduce-motion");
  if (next.highContrast) root.setAttribute("data-high-contrast", "true");
  else root.removeAttribute("data-high-contrast");
  if (next.largeText) root.setAttribute("data-large-text", "true");
  else root.removeAttribute("data-large-text");
}

function subscribeThemeAttribute(onStoreChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function readThemeAttribute(): ThemeMode {
  if (typeof document === "undefined") return DEFAULT_THEME_MODE;
  return resolveThemeMode(document.documentElement.getAttribute("data-theme"));
}

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemeMode;
  label: string;
  description: string;
  shellClass: string;
  surfaceClass: string;
}> = [
  {
    id: "matte",
    label: "Matte Gray",
    description: "Brand House signature slate",
    shellClass: "bg-[#2a2a2d]",
    surfaceClass: "bg-[#3a3b3d] border-[#4a4b4d]",
  },
  {
    id: "dark",
    label: "Dark",
    description: "Deeper low-glare studio surface",
    shellClass: "bg-[#121215]",
    surfaceClass: "bg-[#18181b] border-[#2e2f34]",
  },
  {
    id: "light",
    label: "Light",
    description: "Warm archival paper & high contrast",
    shellClass: "bg-[#e0ddd0]",
    surfaceClass: "bg-[#efede5] border-[#cfcbbd]",
  },
];

const SPECIES_OPTIONS = [
  { id: "dog", label: "Dogs & Canines" },
  { id: "cat", label: "Cats & Felines" },
  { id: "horse", label: "Horses & Equines" },
  { id: "chicken", label: "Backyard Poultry & Birds" },
  { id: "ferret", label: "Ferrets & Small Exotics" },
  { id: "reptile", label: "Reptiles & Constrictors" },
  { id: "amphibian", label: "Amphibians & Axolotls" },
  { id: "goat", label: "Goats, Sheep & Small Ruminants" },
  { id: "pig", label: "Swine & Potbellied Pigs" },
  { id: "alpaca", label: "Alpacas & Camelids" },
];

export function PreferencesForm({
  currentLocale,
  initialUnits = "imperial",
  initialTimeFormat = "12h",
  initialAutoplay = "always",
  initialReduceMotion = false,
  initialHighContrast = false,
  initialLargeText = false,
  initialThemeMode,
  initialSpecies = [],
}: {
  currentLocale: Locale;
  initialUnits?: "imperial" | "metric";
  initialTimeFormat?: "12h" | "24h";
  initialAutoplay?: "always" | "wifi" | "never";
  initialReduceMotion?: boolean;
  initialHighContrast?: boolean;
  initialLargeText?: boolean;
  initialThemeMode?: ThemeMode;
  initialSpecies?: string[];
}) {
  const router = useRouter();
  const [locale, setChosenLocale] = useState<Locale>(currentLocale);
  const syncedDocTheme = useSyncExternalStore(
    subscribeThemeAttribute,
    readThemeAttribute,
    () => initialThemeMode ?? DEFAULT_THEME_MODE,
  );
  const [themeOverride, setThemeOverride] = useState<ThemeMode | null>(
    initialThemeMode ?? null,
  );
  const themeMode = themeOverride ?? syncedDocTheme;
  const [units, setUnits] = useState<"imperial" | "metric">(initialUnits);
  const [timeFormat, setTimeFormat] = useState<"12h" | "24h">(initialTimeFormat);
  const [autoplay, setAutoplay] = useState<"always" | "wifi" | "never">(initialAutoplay);
  const [reduceMotion, setReduceMotion] = useState(initialReduceMotion);
  const [highContrast, setHighContrast] = useState(initialHighContrast);
  const [largeText, setLargeText] = useState(initialLargeText);
  const [species, setSpecies] = useState<string[]>(initialSpecies);
  const [savedNotice, setSavedNotice] = useState(false);
  const [pending, startTransition] = useTransition();

  function buildFormData() {
    const fd = new FormData();
    fd.set("units", units);
    fd.set("timeFormat", timeFormat);
    fd.set("autoplayMedia", autoplay);
    fd.set("reduceMotion", String(reduceMotion));
    fd.set("highContrast", String(highContrast));
    fd.set("largeText", String(largeText));
    fd.set("themeMode", themeMode);
    fd.set("speciesSubmitted", "1");
    for (const s of species) {
      fd.append("speciesInterests", s);
    }
    return fd;
  }

  function handleThemeChange(mode: ThemeMode) {
    setThemeOverride(mode);
    applyThemeAttribute(mode);
    startTransition(async () => {
      await setThemeMode(mode);
      router.refresh();
    });
  }

  async function handleLocaleChange(newLocale: Locale) {
    setChosenLocale(newLocale);
    startTransition(async () => {
      await savePreferences(buildFormData());
      await setLocale(newLocale);
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    });
  }

  function toggleSpecies(id: string) {
    setSpecies((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = buildFormData();
    startTransition(async () => {
      await savePreferences(fd);
      applyThemeAttribute(themeMode);
      applyA11yAttributes({ reduceMotion, highContrast, largeText });
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("data-autoplay", autoplay);
      }
      setSavedNotice(true);
      router.refresh();
      setTimeout(() => setSavedNotice(false), 3000);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" data-testid="preferences-form">
      {savedNotice && (
        <div
          className="flex items-center gap-2 rounded-xl border border-secondary/45 bg-secondary/20 p-3.5 text-xs font-semibold text-brand-spine"
          role="status"
        >
          <Check className="size-4 shrink-0" />
          <span>Preferences updated and saved.</span>
        </div>
      )}

      {/* 0. Brand House Surface Theme */}
      <section
        className="premium-panel rounded-2xl p-4 sm:p-5"
        data-testid="preferences-theme-section"
      >
        <div className="flex items-center gap-2">
          <Palette className="size-4.5 text-brand-link" aria-hidden />
          <h2 className="text-sm font-bold text-foreground">Appearance & Surface Mode</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Switch between Brand House Matte Gray, deep Charcoal Dark, and warm Cream Light with AA contrast.
        </p>

        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {THEME_OPTIONS.map((opt) => {
            const isSelected = themeMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleThemeChange(opt.id)}
                data-testid={`pref-theme-${opt.id}`}
                className={cn(
                  "flex min-h-14 items-center justify-between gap-3 rounded-xl border p-3 text-left transition",
                  isSelected
                    ? "border-primary/70 bg-primary/15 text-foreground"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-lg border border-border/70 p-1",
                      opt.shellClass,
                    )}
                  >
                    <span className={cn("size-full rounded-sm border", opt.surfaceClass)} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-foreground">{opt.label}</div>
                    <div className="truncate text-micro text-muted-foreground">
                      {opt.description}
                    </div>
                  </div>
                </div>
                {isSelected && <Check className="size-4 shrink-0 text-brand-link" aria-hidden />}
              </button>
            );
          })}
        </div>
      </section>

      {/* 1. Language & Display Language */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Globe className="size-4.5 text-brand-link" />
          <h2 className="text-sm font-bold text-foreground">Language & Regional Translation</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Choose the language used for all navigation, breeding records, pedigree charts, and community messages.
        </p>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          {LOCALES.map((loc) => {
            const isSelected = locale === loc;
            return (
              <button
                key={loc}
                type="button"
                disabled={pending}
                onClick={() => handleLocaleChange(loc)}
                className={cn(
                  "flex min-h-12 items-center justify-between rounded-xl border p-3 text-left transition",
                  isSelected
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
                data-testid={`pref-locale-${loc}`}
              >
                <div>
                  <div className="text-xs font-bold">{loc === "en" ? "English" : "Español"}</div>
                  <div className="text-micro text-muted-foreground">
                    {loc === "en" ? "United States / International" : "Traducción completa"}
                  </div>
                </div>
                {isSelected && <Check className="size-4 text-brand-link" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Measurement Units */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Ruler className="size-4.5 text-secondary-foreground" />
          <h2 className="text-sm font-bold text-foreground">Measurement Units & Dimensions</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Sets standard units for litter growth weighing, animal height (inches vs cm), and carrier transport distance.
        </p>

        <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setUnits("imperial")}
            className={cn(
              "flex min-h-12 items-center justify-between rounded-xl border p-3 text-left transition",
              units === "imperial"
                ? "border-primary/60 bg-primary/10 text-foreground"
                : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60"
            )}
            data-testid="pref-units-imperial"
          >
            <div>
              <div className="text-xs font-bold">Imperial (U.S. Standard)</div>
              <div className="text-micro text-muted-foreground">Pounds (lbs), ounces (oz), miles</div>
            </div>
            {units === "imperial" && <Check className="size-4 text-brand-link" />}
          </button>

          <button
            type="button"
            onClick={() => setUnits("metric")}
            className={cn(
              "flex min-h-12 items-center justify-between rounded-xl border p-3 text-left transition",
              units === "metric"
                ? "border-primary/60 bg-primary/10 text-foreground"
                : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60"
            )}
            data-testid="pref-units-metric"
          >
            <div>
              <div className="text-xs font-bold">Metric (SI System)</div>
              <div className="text-micro text-muted-foreground">Kilograms (kg), grams (g), kilometers</div>
            </div>
            {units === "metric" && <Check className="size-4 text-brand-link" />}
          </button>
        </div>
      </section>

      {/* 3. Time Display */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Clock className="size-4.5 text-brand-link" />
          <h2 className="text-sm font-bold text-foreground">Time Format & Timestamping</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Governs how message timestamps, breeding logs, and appointment times are formatted.
        </p>

        <div className="mt-3.5 flex gap-2.5">
          <button
            type="button"
            onClick={() => setTimeFormat("12h")}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition",
              timeFormat === "12h"
                ? "border-primary/60 bg-primary/10 text-brand-link"
                : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60"
            )}
          >
            12-Hour (3:45 PM)
          </button>
          <button
            type="button"
            onClick={() => setTimeFormat("24h")}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition",
              timeFormat === "24h"
                ? "border-primary/60 bg-primary/10 text-brand-link"
                : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60"
            )}
          >
            24-Hour (15:45)
          </button>
        </div>
      </section>

      {/* 4. Media & Video Playback */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Video className="size-4.5 text-brand-link" />
          <h2 className="text-sm font-bold text-foreground">Feed Video Autoplay</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Controls inline video and reel playback behavior while scrolling the main feed.
        </p>

        <div className="mt-3.5 grid grid-cols-3 gap-2">
          {(["always", "wifi", "never"] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setAutoplay(opt)}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-xl border px-2 text-xs font-semibold capitalize transition",
                autoplay === opt
                  ? "border-primary/60 bg-primary/10 text-brand-link"
                  : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60"
              )}
            >
              {opt === "always" ? "Always" : opt === "wifi" ? "Wi-Fi Only" : "Never"}
            </button>
          ))}
        </div>
      </section>

      {/* 5. Accessibility & Visual Comfort */}
      <section
        className="premium-panel rounded-2xl p-4 sm:p-5"
        data-testid="preferences-accessibility-section"
      >
        <div className="flex items-center gap-2">
          <Accessibility className="size-4.5 text-brand-link" aria-hidden />
          <h2 className="text-sm font-bold text-foreground">Accessibility & Visual Comfort</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Adjust motion, text scale, and contrast levels across every feed, modal, and record screen.
        </p>

        <div className="mt-3.5 flex flex-col gap-2.5">
          {(
            [
              {
                testId: "pref-reduce-motion",
                label: "Reduce Motion & Animations",
                description:
                  "Minimizes page transitions, feed motion effects, and smooth-scroll animations.",
                checked: reduceMotion,
                onToggle: () => {
                  const next = !reduceMotion;
                  setReduceMotion(next);
                  applyA11yAttributes({ reduceMotion: next, highContrast, largeText });
                },
              },
              {
                testId: "pref-high-contrast",
                label: "High Contrast Text & Borders",
                description:
                  "Boosts muted captions and card dividers for stronger legibility across surfaces.",
                checked: highContrast,
                onToggle: () => {
                  const next = !highContrast;
                  setHighContrast(next);
                  applyA11yAttributes({ reduceMotion, highContrast: next, largeText });
                },
              },
              {
                testId: "pref-large-text",
                label: "Larger Reading Text",
                description:
                  "Scales post body copy, controls, metadata, and micro labels up across the app.",
                checked: largeText,
                onToggle: () => {
                  const next = !largeText;
                  setLargeText(next);
                  applyA11yAttributes({ reduceMotion, highContrast, largeText: next });
                },
              },
            ] as const
          ).map((item) => (
            <button
              key={item.testId}
              type="button"
              role="switch"
              aria-checked={item.checked}
              onClick={item.onToggle}
              data-testid={item.testId}
              className={cn(
                "flex min-h-14 items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition",
                item.checked
                  ? "border-primary/70 bg-primary/15 text-foreground"
                  : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <div>
                <div className="text-xs font-bold text-foreground">{item.label}</div>
                <div className="mt-0.5 text-micro text-muted-foreground">{item.description}</div>
              </div>
              <span
                aria-hidden="true"
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-micro font-semibold",
                  item.checked
                    ? "bg-primary text-primary-foreground"
                    : "border border-border/70 bg-background/70 text-muted-foreground",
                )}
              >
                {item.checked ? "On" : "Off"}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 6. Species Interests & Program Focus */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Heart className="size-4.5 text-brand-link" />
          <h2 className="text-sm font-bold text-foreground">Breeding Program & Species Focus</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Select the animals you breed, train, or follow. This personalizes your discovery feed, group suggestions, and terminology.
        </p>

        <div className="mt-3.5 flex flex-wrap gap-2">
          {SPECIES_OPTIONS.map((item) => {
            const isSelected = species.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleSpecies(item.id)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                  isSelected
                    ? "border-primary/60 bg-primary/20 text-brand-link"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
                data-testid={`species-tag-${item.id}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-90 disabled:opacity-50"
          data-testid="save-preferences-btn"
        >
          {pending ? "Saving..." : "Save Preferences"}
        </button>
      </div>
    </form>
  );
}
