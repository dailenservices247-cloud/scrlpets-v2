import { createClient } from "@/lib/supabase/server";

export type SearchPersonResult = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  city?: string | null;
  stateCode?: string | null;
};

export type SearchBrandResult = {
  slug: string;
  name: string;
  avatarUrl: string | null;
  city?: string | null;
  stateCode?: string | null;
};

export type SearchListingResult = {
  id: string;
  title: string;
  priceCents: number | null;
  city?: string | null;
  stateCode?: string | null;
  distanceMiles?: number | null;
  vetAttested?: boolean;
  hasHealthRecords?: boolean;
};

export type SearchServiceResult = {
  id: string;
  name: string;
  category: string | null;
  priceCents: number | null;
  mediaUrl: string | null;
  city?: string | null;
  stateCode?: string | null;
  distanceMiles?: number | null;
};

export type SearchResults = {
  people: SearchPersonResult[];
  brands: SearchBrandResult[];
  animals: { slug: string; name: string; avatarUrl: string | null }[];
  listings: SearchListingResult[];
  posts: { id: string; body: string | null; contentType: string; mediaUrl: string | null }[];
  services: SearchServiceResult[];
};

// V7-04 + Phase 4: server-side listing & location/health filters.
export type SearchFilters = {
  species?: string;
  listingKind?: "sale" | "adoption";
  minPriceCents?: number;
  maxPriceCents?: number;
  stateCode?: string;
  city?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  radiusMiles?: number;
  healthClearedOnly?: boolean;
};

const EMPTY: SearchResults = {
  people: [],
  brands: [],
  animals: [],
  listings: [],
  posts: [],
  services: [],
};

const EARTH_RADIUS_MILES = 3958.8;

export function normalizeStateCode(raw?: string | null): string | undefined {
  const cleaned = raw?.trim().toUpperCase();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 16);
}

export function parseCoordinate(
  raw: string | number | null | undefined,
  kind: "lat" | "lon",
): number | undefined {
  if (raw == null || raw === "") return undefined;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num)) return undefined;
  const max = kind === "lat" ? 90 : 180;
  if (num < -max || num > max) return undefined;
  return num;
}

export function parseRadiusMiles(
  raw: string | number | null | undefined,
): number | undefined {
  if (raw == null || raw === "") return undefined;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.min(num, 1000);
}

/** Pure great-circle Haversine distance in statute miles. */
export function haversineMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_MILES * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function hasActiveFilters(filters: SearchFilters): boolean {
  return (
    Boolean(filters.species?.trim()) ||
    Boolean(filters.listingKind) ||
    filters.minPriceCents != null ||
    filters.maxPriceCents != null ||
    Boolean(normalizeStateCode(filters.stateCode)) ||
    Boolean(filters.city?.trim()) ||
    Boolean(filters.postalCode?.trim()) ||
    (filters.radiusMiles != null && filters.radiusMiles > 0) ||
    Boolean(filters.healthClearedOnly)
  );
}

export function hasLocationOrHealthFilters(filters: SearchFilters): boolean {
  const hasOriginRadius =
    filters.radiusMiles != null &&
    filters.radiusMiles > 0 &&
    filters.latitude != null &&
    filters.longitude != null;
  return (
    Boolean(normalizeStateCode(filters.stateCode)) ||
    Boolean(filters.city?.trim()) ||
    Boolean(filters.postalCode?.trim()) ||
    hasOriginRadius ||
    Boolean(filters.healthClearedOnly)
  );
}

// Escape PostgREST .or() logic delimiters and LIKE wildcards so query tokens stay literals.
export function escapePostgrestOrValue(raw: string): string {
  return raw
    .replace(/[,()"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function likePattern(raw: string): string {
  const safe = escapePostgrestOrValue(raw);
  return `%${safe.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
}

type LocationRpcRow = {
  entity_kind: "listing" | "service";
  id: string;
  title: string;
  price_cents: number | null;
  category: string | null;
  media_url: string | null;
  city: string | null;
  state_code: string | null;
  distance_miles: number | null;
  vet_attested: boolean;
  has_health_records: boolean;
};

/**
 * R11 + V7-04 + Phase 4: search across public entities, plus facet, location/
 * radius, and health-clearance filters (`animal_records` / `genetic_tests`).
 */
export async function search(
  rawQuery: string,
  filters: SearchFilters = {},
): Promise<SearchResults> {
  const q = rawQuery.trim();
  const normalized = q.replace(/^[#@]+/, "").trim();
  const textSearch = q.length >= 2 || normalized.length >= 2;
  const stateCode = normalizeStateCode(filters.stateCode);
  const city = filters.city?.trim() || undefined;
  const postalCode = filters.postalCode?.trim().toUpperCase() || undefined;
  const radiusMiles = parseRadiusMiles(filters.radiusMiles);
  const latitude = parseCoordinate(filters.latitude, "lat");
  const longitude = parseCoordinate(filters.longitude, "lon");
  const hasOriginRadius =
    radiusMiles != null && latitude != null && longitude != null;

  const hasNonRadiusFilter =
    Boolean(filters.species?.trim()) ||
    Boolean(filters.listingKind) ||
    filters.minPriceCents != null ||
    filters.maxPriceCents != null ||
    Boolean(stateCode) ||
    Boolean(city) ||
    Boolean(postalCode) ||
    hasOriginRadius ||
    Boolean(filters.healthClearedOnly);

  if (!textSearch && !hasNonRadiusFilter) return EMPTY;

  const supabase = await createClient();
  const queryTerm = normalized.length >= 2 ? normalized : q;
  const pattern = textSearch ? likePattern(queryTerm) : null;
  const useLocationRpc = hasLocationOrHealthFilters({
    ...filters,
    stateCode,
    city,
    postalCode,
    latitude,
    longitude,
    radiusMiles,
  });

  type PersonRow = {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    city?: string | null;
    state_code?: string | null;
  };
  type BrandRow = {
    slug: string;
    name: string;
    avatar_url: string | null;
    city?: string | null;
    state_code?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  type NamedRow = { slug: string; name: string; avatar_url: string | null };
  type PostRow = { id: string; body: string | null; content_type: string; media_url: string | null };
  type ListingRow = { id: string; title: string; price_cents: number | null };
  type ServiceRow = {
    id: string;
    name: string;
    category: string | null;
    price_cents: number | null;
    media_url: string | null;
  };

  const listingOnlyFacets =
    Boolean(filters.species?.trim()) ||
    Boolean(filters.listingKind) ||
    filters.minPriceCents != null ||
    filters.maxPriceCents != null ||
    Boolean(filters.healthClearedOnly);
  const searchPeopleAndBrands =
    Boolean(pattern) ||
    ((Boolean(stateCode) || Boolean(city) || Boolean(postalCode) || hasOriginRadius) &&
      !listingOnlyFacets);

  const useProfilesRpc =
    searchPeopleAndBrands &&
    (Boolean(postalCode) || hasOriginRadius) &&
    typeof supabase.rpc === "function";

  const fetchPeople = async (): Promise<{ data: unknown[] | null }> => {
    if (!searchPeopleAndBrands) return { data: null };
    if (useProfilesRpc) {
      const rpcPeople = await supabase.rpc("search_profiles_public", {
        search_pattern: pattern,
        filter_state: stateCode ?? null,
        filter_city: city ?? null,
        filter_postal_code: postalCode ?? null,
        origin_lat: hasOriginRadius ? latitude! : null,
        origin_lon: hasOriginRadius ? longitude! : null,
        radius_miles: hasOriginRadius ? radiusMiles! : null,
        row_limit: 10,
      });
      if (!rpcPeople.error && Array.isArray(rpcPeople.data)) {
        return { data: rpcPeople.data as unknown[] };
      }
    }
    let pq = supabase
      .from("profiles")
      .select(
        useLocationRpc
          ? "username, display_name, avatar_url, city, state_code"
          : "username, display_name, avatar_url",
      );
    if (pattern) pq = pq.or(`username.ilike.${pattern},display_name.ilike.${pattern}`);
    if (stateCode) pq = pq.ilike("state_code", stateCode);
    if (city) pq = pq.ilike("city", likePattern(city));
    return pq.limit(10);
  };

  const peoplePromise: PromiseLike<{ data: unknown[] | null }> | null = searchPeopleAndBrands
    ? fetchPeople()
    : null;

  let brandsPromise: PromiseLike<{ data: unknown[] | null }> | null = null;
  if (searchPeopleAndBrands) {
    let bq = supabase
      .from("brands")
      .select(
        useLocationRpc
          ? "slug, name, avatar_url, city, state_code, latitude, longitude"
          : "slug, name, avatar_url",
      );
    if (pattern) bq = bq.ilike("name", pattern);
    if (stateCode) bq = bq.ilike("state_code", stateCode);
    if (city) bq = bq.ilike("city", likePattern(city));
    if (postalCode) bq = bq.ilike("postal_code", postalCode);
    brandsPromise = bq.limit(hasOriginRadius ? 40 : 10);
  }

  const animalsPromise = pattern
    ? supabase
        .from("creatures")
        .select("owner_id, slug, name, avatar_url")
        .eq("page_visible", true)
        .is("archived_at", null)
        .ilike("name", pattern)
        .limit(10)
    : null;
  const postsPromise = pattern
    ? supabase
        .from("posts")
        .select("author_id, id, body, content_type, media_url")
        .is("deleted_at", null)
        .ilike("body", pattern)
        .limit(10)
    : null;

  if (!useLocationRpc) {
    const blockedIdsPromise: Promise<Set<string>> =
      typeof supabase.rpc === "function"
        ? Promise.resolve(supabase.rpc("blocked_profile_ids")).then((res) => {
            const rows = Array.isArray(res?.data) ? (res.data as Array<{ profile_id?: string }>) : [];
            return new Set(rows.map((r) => r.profile_id).filter(Boolean) as string[]);
          })
        : Promise.resolve(new Set<string>());

    const selectCols = filters.species
      ? "seller_id, id, title, price_cents, creatures!inner(species)"
      : "seller_id, id, title, price_cents";
    let listingsQuery = supabase
      .from("listings")
      .select(selectCols)
      .is("deleted_at", null);
    if (pattern) listingsQuery = listingsQuery.ilike("title", pattern);
    if (filters.species) {
      listingsQuery = listingsQuery.ilike("creatures.species", filters.species);
    }
    if (filters.listingKind) listingsQuery = listingsQuery.eq("listing_kind", filters.listingKind);
    if (filters.minPriceCents != null) {
      listingsQuery = listingsQuery.gte("price_cents", filters.minPriceCents);
    }
    if (filters.maxPriceCents != null) {
      listingsQuery = listingsQuery.lte("price_cents", filters.maxPriceCents);
    }

    const servicesPromise = pattern
      ? supabase
          .from("services")
          .select("owner_id, id, name, category, price_cents, media_url")
          .eq("active", true)
          .or(`name.ilike.${pattern},description.ilike.${pattern}`)
          .limit(10)
      : null;

    const [blockedIds, listingsRes, peopleRes, brandsRes, animalsRes, postsRes, servicesRes] =
      await Promise.all([
        blockedIdsPromise,
        listingsQuery.limit(10),
        peoplePromise,
        brandsPromise,
        animalsPromise,
        postsPromise,
        servicesPromise,
      ]);

    return {
      people: ((peopleRes?.data ?? []) as unknown as (PersonRow & { id?: string })[])
        .filter((r) => !r.id || !blockedIds.has(r.id))
        .map((r) => ({
          username: r.username,
          displayName: r.display_name,
          avatarUrl: r.avatar_url,
        })),
      brands: ((brandsRes?.data ?? []) as unknown as (BrandRow & { owner_id?: string })[])
        .filter((r) => !r.owner_id || !blockedIds.has(r.owner_id))
        .map((r) => ({
          slug: r.slug,
          name: r.name,
          avatarUrl: r.avatar_url,
        })),
      animals: ((animalsRes?.data ?? []) as unknown as (NamedRow & { owner_id?: string })[])
        .filter((r) => !r.owner_id || !blockedIds.has(r.owner_id))
        .map((r) => ({
          slug: r.slug,
          name: r.name,
          avatarUrl: r.avatar_url,
        })),
      listings: ((listingsRes.data ?? []) as unknown as (ListingRow & { seller_id?: string })[])
        .filter((r) => !r.seller_id || !blockedIds.has(r.seller_id))
        .map((r) => ({
          id: r.id,
          title: r.title,
          priceCents: r.price_cents,
        })),
      posts: ((postsRes?.data ?? []) as unknown as (PostRow & { author_id?: string })[])
        .filter((r) => !r.author_id || !blockedIds.has(r.author_id))
        .map((r) => ({
          id: r.id,
          body: r.body,
          contentType: r.content_type,
          mediaUrl: r.media_url,
        })),
      services: ((servicesRes?.data ?? []) as unknown as (ServiceRow & { owner_id?: string })[])
        .filter((r) => !r.owner_id || !blockedIds.has(r.owner_id))
        .map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category,
          priceCents: r.price_cents,
          mediaUrl: r.media_url,
        })),
    };
  }

  const rpcPromise =
    typeof supabase.rpc === "function"
      ? supabase.rpc("search_marketplace_by_location", {
          search_query: textSearch ? queryTerm : null,
          filter_species: filters.species?.trim() || null,
          filter_kind: filters.listingKind ?? null,
          min_price_cents: filters.minPriceCents ?? null,
          max_price_cents: filters.maxPriceCents ?? null,
          filter_state_code: stateCode ?? null,
          filter_city: city ?? null,
          filter_postal_code: postalCode ?? null,
          origin_lat: hasOriginRadius ? latitude! : null,
          origin_lon: hasOriginRadius ? longitude! : null,
          radius_miles: hasOriginRadius ? radiusMiles! : null,
          health_cleared_only: Boolean(filters.healthClearedOnly),
          max_rows: 24,
        })
      : Promise.resolve({ data: null, error: { code: "PGRST202", message: "rpc unavailable" } });

  const [rpcRes, peopleRes, brandsRes, animalsRes, postsRes] = await Promise.all([
    rpcPromise,
    peoplePromise,
    brandsPromise,
    animalsPromise,
    postsPromise,
  ]);

  let listings: SearchListingResult[] = [];
  let services: SearchServiceResult[] = [];

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    const rows = rpcRes.data as unknown as LocationRpcRow[];
    listings = rows
      .filter((r) => r.entity_kind === "listing")
      .slice(0, 12)
      .map((r) => ({
        id: r.id,
        title: r.title,
        priceCents: r.price_cents,
        city: r.city,
        stateCode: r.state_code,
        distanceMiles: r.distance_miles,
        vetAttested: r.vet_attested,
        hasHealthRecords: r.has_health_records,
      }));
    services = rows
      .filter((r) => r.entity_kind === "service")
      .slice(0, 12)
      .map((r) => ({
        id: r.id,
        name: r.title,
        category: r.category,
        priceCents: r.price_cents,
        mediaUrl: r.media_url,
        city: r.city,
        stateCode: r.state_code,
        distanceMiles: r.distance_miles,
      }));
  } else {
    // Graceful fallback when migration 20261124000004 is not yet applied in an environment.
    const selectCols = filters.species
      ? "id, title, price_cents, creature_id, city, state_code, postal_code, latitude, longitude, creatures!inner(species)"
      : "id, title, price_cents, creature_id, city, state_code, postal_code, latitude, longitude";
    let lq = supabase.from("listings").select(selectCols).is("deleted_at", null);
    if (pattern) lq = lq.ilike("title", pattern);
    if (filters.species) lq = lq.ilike("creatures.species", filters.species);
    if (filters.listingKind) lq = lq.eq("listing_kind", filters.listingKind);
    if (filters.minPriceCents != null) lq = lq.gte("price_cents", filters.minPriceCents);
    if (filters.maxPriceCents != null) lq = lq.lte("price_cents", filters.maxPriceCents);
    if (stateCode) lq = lq.ilike("state_code", stateCode);
    if (city) lq = lq.ilike("city", likePattern(city));
    if (postalCode) lq = lq.ilike("postal_code", postalCode);
    if (filters.healthClearedOnly) lq = lq.not("creature_id", "is", null);

    const { data: fallbackListingRows } = await lq.limit(40);
    const rawListings = (fallbackListingRows ?? []) as unknown as {
      id: string;
      title: string;
      price_cents: number | null;
      creature_id: string | null;
      city?: string | null;
      state_code?: string | null;
      latitude?: number | null;
      longitude?: number | null;
    }[];

    let clearedIds: Set<string> | null = null;
    const vetAttestedIds = new Set<string>();
    const creatureIds = [
      ...new Set(rawListings.map((r) => r.creature_id).filter(Boolean) as string[]),
    ];
    if (creatureIds.length > 0 && filters.healthClearedOnly) {
      const [{ data: recordsData }, { data: testsData }] = await Promise.all([
        supabase
          .from("animal_records")
          .select("creature_id, vaccinations_declared, health_notes_declared, vet_attested_at")
          .in("creature_id", creatureIds),
        supabase
          .from("genetic_tests")
          .select("creature_id, result")
          .in("creature_id", creatureIds)
          .in("result", ["clear", "normal"]),
      ]);
      clearedIds = new Set<string>();
      for (const rec of (recordsData ?? []) as {
        creature_id: string;
        vaccinations_declared: string | null;
        health_notes_declared: string | null;
        vet_attested_at: string | null;
      }[]) {
        const hasDeclared =
          Boolean(rec.vaccinations_declared?.trim()) ||
          Boolean(rec.health_notes_declared?.trim());
        if (rec.vet_attested_at) {
          vetAttestedIds.add(rec.creature_id);
          clearedIds.add(rec.creature_id);
        } else if (hasDeclared) {
          clearedIds.add(rec.creature_id);
        }
      }
      for (const test of (testsData ?? []) as { creature_id: string }[]) {
        clearedIds.add(test.creature_id);
      }
    }

    listings = rawListings
      .map((r) => {
        const dist =
          hasOriginRadius && r.latitude != null && r.longitude != null
            ? haversineMiles(latitude!, longitude!, r.latitude, r.longitude)
            : null;
        return {
          id: r.id,
          title: r.title,
          priceCents: r.price_cents,
          city: r.city ?? null,
          stateCode: r.state_code ?? null,
          distanceMiles: dist,
          vetAttested: Boolean(r.creature_id && vetAttestedIds.has(r.creature_id)),
          hasHealthRecords: Boolean(r.creature_id && clearedIds?.has(r.creature_id)),
          creatureId: r.creature_id,
        };
      })
      .filter((item) => {
        if (hasOriginRadius && (item.distanceMiles == null || item.distanceMiles > radiusMiles!)) {
          return false;
        }
        if (filters.healthClearedOnly) {
          return Boolean(item.creatureId && clearedIds?.has(item.creatureId));
        }
        return true;
      })
      .slice(0, 12)
      .map(({ creatureId: _unused, ...rest }) => {
        void _unused;
        return rest;
      });

    if (!filters.healthClearedOnly && !filters.species && !filters.listingKind) {
      let sq = supabase
        .from("services")
        .select("id, name, category, price_cents, media_url, city, state_code, postal_code, latitude, longitude")
        .eq("active", true);
      if (pattern) sq = sq.or(`name.ilike.${pattern},description.ilike.${pattern}`);
      if (stateCode) sq = sq.ilike("state_code", stateCode);
      if (city) sq = sq.or(`city.ilike.${likePattern(city)},area.ilike.${likePattern(city)}`);
      if (postalCode) sq = sq.ilike("postal_code", postalCode);
      if (filters.minPriceCents != null) sq = sq.gte("price_cents", filters.minPriceCents);
      if (filters.maxPriceCents != null) sq = sq.lte("price_cents", filters.maxPriceCents);
      const { data: fallbackServices } = await sq.limit(24);
      services = ((fallbackServices ?? []) as unknown as (ServiceRow & {
        city?: string | null;
        state_code?: string | null;
        latitude?: number | null;
        longitude?: number | null;
      })[])
        .map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category,
          priceCents: r.price_cents,
          mediaUrl: r.media_url,
          city: r.city ?? null,
          stateCode: r.state_code ?? null,
          distanceMiles:
            hasOriginRadius && r.latitude != null && r.longitude != null
              ? haversineMiles(latitude!, longitude!, r.latitude, r.longitude)
              : null,
        }))
        .filter(
          (item) =>
            !hasOriginRadius ||
            (item.distanceMiles != null && item.distanceMiles <= radiusMiles!),
        )
        .slice(0, 12);
    }
  }

  const filterByOrigin = <T extends { latitude?: number | null; longitude?: number | null }>(
    rows: T[],
  ): T[] => {
    if (!hasOriginRadius) return rows.slice(0, 10);
    return rows
      .filter(
        (r) =>
          r.latitude != null &&
          r.longitude != null &&
          haversineMiles(latitude!, longitude!, r.latitude, r.longitude) <= radiusMiles!,
      )
      .slice(0, 10);
  };

  const rawPeople = (peopleRes?.data ?? []) as unknown as PersonRow[];

  return {
    people: rawPeople.slice(0, 10).map((r) => ({
      username: r.username,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      city: r.city ?? null,
      stateCode: r.state_code ?? null,
    })),
    brands: filterByOrigin((brandsRes?.data ?? []) as unknown as BrandRow[]).map((r) => ({
      slug: r.slug,
      name: r.name,
      avatarUrl: r.avatar_url,
      city: r.city ?? null,
      stateCode: r.state_code ?? null,
    })),
    animals: ((animalsRes?.data ?? []) as unknown as NamedRow[]).map((r) => ({
      slug: r.slug,
      name: r.name,
      avatarUrl: r.avatar_url,
    })),
    listings,
    posts: ((postsRes?.data ?? []) as unknown as PostRow[]).map((r) => ({
      id: r.id,
      body: r.body,
      contentType: r.content_type,
      mediaUrl: r.media_url,
    })),
    services,
  };
}

// V2-04: saved searches. RLS is own-CRUD and the DB caps 20/user — this file
// only reads; src/lib/search/actions.ts owns the writes.
export type SavedSearch = {
  id: string;
  name: string;
  query: string;
  species: string | null;
  listingKind: "sale" | "adoption" | null;
  minPriceCents: number | null;
  maxPriceCents: number | null;
  notifyEnabled: boolean;
};

type SavedSearchRow = {
  id: string;
  name: string;
  query: string;
  species: string | null;
  listing_kind: "sale" | "adoption" | null;
  min_price_cents: number | null;
  max_price_cents: number | null;
  notify_enabled: boolean;
};

/**
 * The species filter matches exactly (case-insensitively) so a saved search's
 * results and its future alerts agree — notify_saved_search_matches compares
 * the same way. Exact matching only works if the real values are discoverable,
 * hence this list: species is free text with no DB constraint, so it is read
 * from the animals actually listed rather than a hardcoded vocabulary that
 * would silently hide geckos, parakeets and everything else.
 */
export async function listListedSpecies(): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("listings")
    .select("creatures!inner(species)")
    .is("deleted_at", null)
    .limit(500);
  const rows = (data ?? []) as unknown as { creatures: { species: string | null } | null }[];
  const seen = new Map<string, string>();
  for (const r of rows) {
    const s = r.creatures?.species?.trim();
    if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export async function listSavedSearches(profileId: string): Promise<SavedSearch[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("saved_searches")
    .select("id,name,query,species,listing_kind,min_price_cents,max_price_cents,notify_enabled")
    .eq("profile_id", profileId)
    .order("name");
  return ((data ?? []) as unknown as SavedSearchRow[]).map((r) => ({
    id: r.id,
    name: r.name,
    query: r.query,
    species: r.species,
    listingKind: r.listing_kind,
    minPriceCents: r.min_price_cents,
    maxPriceCents: r.max_price_cents,
    notifyEnabled: r.notify_enabled,
  }));
}
