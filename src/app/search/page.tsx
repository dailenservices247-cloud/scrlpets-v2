import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BookOpen, ChevronRight, MapPin, ShieldCheck, Store, Tag, Users } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { SavedSearchPanel } from "@/components/search/SavedSearchPanel";
import { SearchFiltersBar } from "@/components/search/SearchFiltersBar";
import { getSessionUser } from "@/lib/auth/session";
import { geocodeUsLocation } from "@/lib/location/geocode";
import { parsePriceCents } from "@/lib/compose/validation";
import {
  hasActiveFilters,
  listListedSpecies,
  listSavedSearches,
  normalizeStateCode,
  parseCoordinate,
  parseRadiusMiles,
  search,
} from "@/lib/search/queries";

type ListingKind = "sale" | "adoption";

function parseKind(raw?: string): ListingKind | undefined {
  return raw === "sale" || raw === "adoption" ? raw : undefined;
}

const EXPLORE_DESTINATIONS = [
  { href: "/market", key: "market", icon: Store },
  { href: "/groups", key: "groups", icon: Users },
  { href: "/guides", key: "guides", icon: BookOpen },
  { href: "/market/offer", key: "offer", icon: Tag },
] as const;

// R11 + ADR 0004: unified public search and consolidated Explore hub.
// /discover permanently redirects here, preserving all 4 destination cards
// alongside trending topics, location/radius search, and health-clearance filters.
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    species?: string;
    kind?: string;
    minPrice?: string;
    maxPrice?: string;
    stateCode?: string;
    city?: string;
    postalCode?: string;
    radiusMiles?: string;
    lat?: string;
    lng?: string;
    healthCleared?: string;
  }>;
}) {
  const [t, tNav] = await Promise.all([
    getTranslations("search"),
    getTranslations("nav"),
  ]);
  const {
    q,
    species,
    kind,
    minPrice,
    maxPrice,
    stateCode: rawStateCode,
    city: rawCity,
    postalCode: rawPostalCode,
    radiusMiles: rawRadiusMiles,
    lat: rawLat,
    lng: rawLng,
    healthCleared,
  } = await searchParams;

  const query = q ?? "";
  const listingKind = parseKind(kind);
  const minPriceCents = minPrice ? (parsePriceCents(minPrice) ?? undefined) : undefined;
  const maxPriceCents = maxPrice ? (parsePriceCents(maxPrice) ?? undefined) : undefined;
  const stateCode = normalizeStateCode(rawStateCode);
  const city = rawCity?.trim() || undefined;
  const postalCode = rawPostalCode?.trim().toUpperCase() || undefined;
  const radiusMiles = parseRadiusMiles(rawRadiusMiles);
  let latitude = parseCoordinate(rawLat, "lat");
  let longitude = parseCoordinate(rawLng, "lon");
  if ((latitude == null || longitude == null) && radiusMiles != null && (postalCode || city || stateCode)) {
    const geo = await geocodeUsLocation({ city, stateCode, postalCode });
    if (geo) {
      latitude = geo.latitude;
      longitude = geo.longitude;
    }
  }
  const healthClearedOnly = healthCleared === "1" || healthCleared === "true";

  const filters = {
    species: species?.trim() || undefined,
    listingKind,
    minPriceCents,
    maxPriceCents,
    stateCode,
    city,
    postalCode,
    latitude,
    longitude,
    radiusMiles,
    healthClearedOnly,
  };
  const filtersActive = hasActiveFilters(filters);

  const [results, viewer, speciesOptions] = await Promise.all([
    search(query, filters),
    getSessionUser(),
    listListedSpecies(),
  ]);
  const savedSearches = viewer ? await listSavedSearches(viewer.id) : [];
  const total =
    results.people.length +
    results.brands.length +
    results.animals.length +
    results.listings.length +
    results.posts.length +
    results.services.length;

  const returnParams = new URLSearchParams();
  if (query) returnParams.set("q", query);
  if (filters.species) returnParams.set("species", filters.species);
  if (listingKind) returnParams.set("kind", listingKind);
  if (minPrice) returnParams.set("minPrice", minPrice);
  if (maxPrice) returnParams.set("maxPrice", maxPrice);
  if (stateCode) returnParams.set("stateCode", stateCode);
  if (city) returnParams.set("city", city);
  if (postalCode) returnParams.set("postalCode", postalCode);
  if (radiusMiles != null) returnParams.set("radiusMiles", String(radiusMiles));
  if (latitude != null) returnParams.set("lat", String(latitude));
  if (longitude != null) returnParams.set("lng", String(longitude));
  if (healthClearedOnly) returnParams.set("healthCleared", "1");
  const returnPath = `/search${returnParams.toString() ? `?${returnParams.toString()}` : ""}`;

  return (
    <AppPage>
      <SearchFiltersBar
        key={returnPath}
        query={query}
        species={species ?? ""}
        kind={listingKind ?? ""}
        minPrice={minPrice ?? ""}
        maxPrice={maxPrice ?? ""}
        stateCode={stateCode ?? ""}
        city={city ?? ""}
        postalCode={postalCode ?? ""}
        radiusMiles={radiusMiles != null ? String(radiusMiles) : ""}
        lat={latitude != null ? String(latitude) : ""}
        lng={longitude != null ? String(longitude) : ""}
        healthClearedOnly={healthClearedOnly}
        speciesOptions={speciesOptions}
        hasActiveFilters={filtersActive}
        labels={{
          placeholder: t("placeholder"),
          submit: t("submit"),
          species: t("filters.species"),
          kind: t("filters.kind"),
          kindAny: t("filters.kindAny"),
          kindSale: t("filters.kindSale"),
          kindAdoption: t("filters.kindAdoption"),
          minPrice: t("filters.minPrice"),
          maxPrice: t("filters.maxPrice"),
        }}
      />

      <section className="px-3 pb-4" data-testid="discover-cards">
        <p className="eyebrow mb-2">{tNav("discoverHub.eyebrow")}</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {EXPLORE_DESTINATIONS.map(({ href, key, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="premium-panel flex items-center gap-3 rounded-2xl p-3.5 transition hover:border-primary/40"
              data-testid={`discover-card-${key}`}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/15 text-brand-link">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {tNav(`discoverHub.${key}.label`)}
                </span>
                <span className="mt-0.5 block line-clamp-1 text-xs text-muted-foreground">
                  {tNav(`discoverHub.${key}.description`)}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ))}
        </div>
      </section>

      <SavedSearchPanel
        viewerSignedIn={Boolean(viewer)}
        returnPath={returnPath}
        currentQuery={query}
        currentFilters={{
          species: filters.species ?? null,
          listingKind: listingKind ?? null,
          minPriceCents: minPriceCents ?? null,
          maxPriceCents: maxPriceCents ?? null,
        }}
        savedSearches={savedSearches}
      />

      {total === 0 && (query.trim().length >= 2 || filtersActive) && (
        <p className="px-3 py-8 text-center text-sm text-muted-foreground" data-testid="search-empty">
          {query.trim().length >= 2 ? t("noResults", { query }) : t("noFilterResults")}
        </p>
      )}

      <div className="flex flex-col gap-4 p-3" data-testid="search-results">
        {results.people.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("people")}</p>
            <ul className="flex flex-col gap-2">
              {results.people.map((p) => (
                <li key={p.username}>
                  <Link
                    href={`/u/${p.username}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/60 p-3"
                    data-testid="search-person"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/20 text-sm font-semibold text-brand-link">
                        {(p.displayName ?? p.username).charAt(0).toUpperCase()}
                      </span>
                      <span className="truncate text-sm font-medium">{p.displayName ?? p.username}</span>
                    </div>
                    {(p.city || p.stateCode) && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {[p.city, p.stateCode].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results.brands.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("brands")}</p>
            <ul className="flex flex-col gap-2">
              {results.brands.map((b) => (
                <li key={b.slug}>
                  <Link
                    href={`/b/${b.slug}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/60 p-3"
                    data-testid="search-brand"
                  >
                    <span className="truncate text-sm font-medium">{b.name}</span>
                    {(b.city || b.stateCode) && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {[b.city, b.stateCode].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results.animals.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("animals")}</p>
            <ul className="flex flex-col gap-2">
              {results.animals.map((a) => (
                <li key={a.slug}>
                  <Link href={`/c/${a.slug}`} className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 p-3" data-testid="search-animal">
                    <span className="text-sm font-medium">{a.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results.listings.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("listings")}</p>
            <ul className="flex flex-col gap-2">
              {results.listings.map((l) => (
                <li key={l.id}>
                  <Link href={`/listing/${l.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/60 p-3" data-testid="search-listing">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium">{l.title}</span>
                      {(l.city || l.stateCode || l.distanceMiles != null || l.hasHealthRecords) && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {(l.city || l.stateCode) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="size-3" aria-hidden />
                              {[l.city, l.stateCode].filter(Boolean).join(", ")}
                            </span>
                          )}
                          {l.distanceMiles != null && (
                            <span>~{Math.round(l.distanceMiles)} mi</span>
                          )}
                          {l.vetAttested ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-secondary/15 px-2 py-0.5 text-micro font-medium text-secondary-foreground">
                              <ShieldCheck className="size-3" aria-hidden />
                              Vet-attested
                            </span>
                          ) : l.hasHealthRecords ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-micro font-medium text-brand-link">
                              <ShieldCheck className="size-3" aria-hidden />
                              Health records
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                    {l.priceCents !== null && (
                      <span className="shrink-0 text-sm text-muted-foreground">
                        ${(l.priceCents / 100).toFixed(2)}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results.services.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("services")}</p>
            <ul className="flex flex-col gap-2">
              {results.services.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/services/${s.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card/60 p-3 transition hover:border-border hover:bg-card/80"
                    data-testid="search-service"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {s.mediaUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={s.mediaUrl}
                          alt=""
                          className="size-10 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/20 text-xs font-semibold text-brand-link">
                          {(s.name || "S").charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{s.name}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {s.category && (
                            <span className="capitalize">{s.category.replace(/_/g, " ")}</span>
                          )}
                          {(s.city || s.stateCode) && (
                            <span>{[s.city, s.stateCode].filter(Boolean).join(", ")}</span>
                          )}
                          {s.distanceMiles != null && (
                            <span>~{Math.round(s.distanceMiles)} mi</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {s.priceCents !== null && (
                      <span className="shrink-0 text-sm font-medium text-muted-foreground">
                        ${(s.priceCents / 100).toFixed(2)}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results.posts.length > 0 && (
          <section>
            <p className="eyebrow mb-2">{t("posts")}</p>
            <ul className="flex flex-col gap-2">
              {results.posts.map((p) => {
                const href =
                  p.contentType === "reel"
                    ? `/watch/reel/${p.id}`
                    : p.contentType === "long_video"
                      ? `/watch/${p.id}`
                      : `/post/${p.id}`;
                return (
                  <li key={p.id}>
                    <Link
                      href={href}
                      className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/60 p-3 transition hover:border-border hover:bg-card/80"
                      data-testid="search-post"
                    >
                      {p.mediaUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.mediaUrl}
                          alt=""
                          className="size-10 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="grid size-10 place-items-center rounded-lg bg-primary/20 text-xs font-semibold uppercase text-brand-link">
                          {p.contentType === "reel" ? "Reel" : "Post"}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-medium">
                          {p.body || t("untitledPost")}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </AppPage>
  );
}
