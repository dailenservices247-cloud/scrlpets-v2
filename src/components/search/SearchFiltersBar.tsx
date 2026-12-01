"use client";

import Link from "next/link";
import { useState } from "react";
import { MapPin, ShieldCheck, X } from "lucide-react";
import { TrendingTopicsRail } from "./TrendingTopicsRail";

type SearchFiltersBarProps = {
  query: string;
  species: string;
  kind: string;
  minPrice: string;
  maxPrice: string;
  stateCode: string;
  city: string;
  postalCode?: string;
  radiusMiles: string;
  lat: string;
  lng: string;
  healthClearedOnly: boolean;
  speciesOptions: string[];
  hasActiveFilters: boolean;
  labels: {
    placeholder: string;
    submit: string;
    species: string;
    kind: string;
    kindAny: string;
    kindSale: string;
    kindAdoption: string;
    minPrice: string;
    maxPrice: string;
  };
};

const RADIUS_OPTIONS = [
  { value: "", label: "Any distance" },
  { value: "25", label: "Within 25 mi" },
  { value: "50", label: "Within 50 mi" },
  { value: "100", label: "Within 100 mi" },
  { value: "250", label: "Within 250 mi" },
] as const;

export function SearchFiltersBar({
  query,
  species,
  kind,
  minPrice,
  maxPrice,
  stateCode,
  city,
  postalCode = "",
  radiusMiles,
  lat,
  lng,
  healthClearedOnly,
  speciesOptions,
  hasActiveFilters,
  labels,
}: SearchFiltersBarProps) {
  const [coords, setCoords] = useState<{ lat: string; lng: string }>(() => ({
    lat,
    lng,
  }));
  const [geoState, setGeoState] = useState<"idle" | "locating" | "error">("idle");
  const [geoError, setGeoError] = useState<string | null>(null);

  const hasCoords = Boolean(coords.lat && coords.lng);

  function requestMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoState("error");
      setGeoError("Location access is unavailable in this browser.");
      return;
    }
    setGeoState("locating");
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude.toFixed(4),
          lng: pos.coords.longitude.toFixed(4),
        });
        setGeoState("idle");
      },
      () => {
        setGeoState("error");
        setGeoError("Could not read your location. Enter a city or state instead.");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 },
    );
  }

  return (
    <div className="px-3 pt-4">
      <form action="/search" method="get" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder={labels.placeholder}
            aria-label={labels.placeholder}
            data-testid="search-input"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <button
            type="submit"
            className="min-h-11 shrink-0 rounded-xl bg-primary/15 px-4 text-sm font-medium text-brand-link transition hover:bg-primary/25"
            data-testid="search-submit"
          >
            {labels.submit}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            name="species"
            defaultValue={species}
            placeholder={labels.species}
            aria-label={labels.species}
            list="species-options"
            data-testid="search-filter-species"
            className="min-h-11 min-w-[120px] flex-1 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <datalist id="species-options">
            {speciesOptions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <select
            name="kind"
            defaultValue={kind}
            aria-label={labels.kind}
            data-testid="search-filter-kind"
            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
          >
            <option value="">{labels.kindAny}</option>
            <option value="sale">{labels.kindSale}</option>
            <option value="adoption">{labels.kindAdoption}</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            name="minPrice"
            defaultValue={minPrice}
            placeholder={labels.minPrice}
            aria-label={labels.minPrice}
            data-testid="search-filter-min-price"
            className="min-h-11 w-24 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <input
            type="text"
            inputMode="decimal"
            name="maxPrice"
            defaultValue={maxPrice}
            placeholder={labels.maxPrice}
            aria-label={labels.maxPrice}
            data-testid="search-filter-max-price"
            className="min-h-11 w-24 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/60 bg-card/45 p-2.5">
          <input
            type="text"
            name="city"
            defaultValue={city}
            placeholder="City (e.g. Columbus)"
            aria-label="City"
            data-testid="search-filter-city"
            className="min-h-10 min-w-[120px] flex-1 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <input
            type="text"
            name="stateCode"
            defaultValue={stateCode}
            placeholder="State (e.g. OH)"
            aria-label="State code"
            maxLength={16}
            data-testid="search-filter-state"
            className="min-h-10 w-28 rounded-xl border border-input bg-transparent px-3 text-sm uppercase"
          />
          <input
            type="text"
            name="postalCode"
            defaultValue={postalCode}
            placeholder="ZIP code"
            aria-label="Postal code"
            inputMode="numeric"
            maxLength={10}
            data-testid="search-filter-postal"
            className="min-h-10 w-28 rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <select
            name="radiusMiles"
            defaultValue={radiusMiles}
            aria-label="Search radius"
            data-testid="search-filter-radius"
            className="min-h-10 rounded-xl border border-input bg-background px-3 text-sm"
          >
            {RADIUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={requestMyLocation}
            disabled={geoState === "locating"}
            data-testid="search-near-me"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-input px-3 text-xs font-medium text-foreground transition hover:bg-muted/60"
          >
            <MapPin className="size-3.5 text-brand-link" aria-hidden />
            <span>
              {geoState === "locating"
                ? "Locating…"
                : hasCoords
                  ? "Location active"
                  : "Near me"}
            </span>
          </button>
          {hasCoords && (
            <>
              <input type="hidden" name="lat" value={coords.lat} />
              <input type="hidden" name="lng" value={coords.lng} />
              <button
                type="button"
                onClick={() => {
                  setCoords({ lat: "", lng: "" });
                  setGeoError(null);
                }}
                aria-label="Clear coordinates"
                className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
                <span>Clear pin</span>
              </button>
            </>
          )}
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-input px-3 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              name="healthCleared"
              value="1"
              defaultChecked={healthClearedOnly}
              data-testid="search-filter-health-cleared"
              className="size-4 accent-primary"
            />
            <ShieldCheck className="size-3.5 text-brand-link" aria-hidden />
            <span>Health records / cleared</span>
          </label>
          {(hasActiveFilters || query.trim().length > 0) && (
            <Link
              href="/search"
              className="inline-flex min-h-10 items-center px-2 text-xs font-medium text-muted-foreground underline hover:text-foreground"
              data-testid="search-clear-filters"
            >
              Reset
            </Link>
          )}
        </div>

        {geoError && (
          <p className="text-xs text-destructive" role="alert">
            {geoError}
          </p>
        )}
        {radiusMiles && !hasCoords && !city && !stateCode && (
          <p className="text-xs text-muted-foreground" data-testid="search-radius-hint">
            Tap &ldquo;Near me&rdquo; or enter a city or state to filter by distance.
          </p>
        )}
      </form>

      <div className="mt-4">
        <TrendingTopicsRail selectedTag={query.startsWith("#") ? query : undefined} />
      </div>
    </div>
  );
}
