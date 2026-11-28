import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const from = vi.fn();
const getSessionUser = vi.fn();
const getManageableBrandIds = vi.fn();
const getFeedSocialContext = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc, from }),
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser,
}));
vi.mock("@/lib/brands/queries", () => ({
  getManageableBrandIds,
}));
vi.mock("@/lib/social/reactions", () => ({
  getFeedSocialContext,
}));

function makeRow(index: number, overrides: Partial<{
  id: string;
  kind: string;
  subtype: string | null;
  title: string;
  created_at: string;
  author_id: string;
}> = {}) {
  const day = String(30 - index).padStart(2, "0");
  return {
    id: overrides.id ?? `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    kind: overrides.kind ?? "post",
    subtype: overrides.subtype ?? null,
    author_id: overrides.author_id ?? "author-1",
    username: "breeder_jane",
    display_name: "Breeder Jane",
    avatar_url: null,
    creature_id: null,
    creature_name: null,
    creature_slug: null,
    creature_avatar: null,
    title: overrides.title ?? `Post #${index}`,
    media_url: null,
    created_at: overrides.created_at ?? `2026-10-${day}T12:00:00Z`,
    updated_at: overrides.created_at ?? `2026-10-${day}T12:00:00Z`,
    posting_as_type: "person",
    brand_id: null,
    brand_name: null,
    brand_avatar: null,
    brand_slug: null,
    group_id: null,
    group_slug: null,
    group_name: null,
  };
}

function makeChain(result: { data?: unknown; count?: number | null; error?: unknown }) {
  const promise = Promise.resolve(result);
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    is: () => chain,
    not: () => chain,
    in: () => chain,
    or: () => chain,
    ilike: () => chain,
    gte: () => chain,
    lte: () => chain,
    limit: () => promise,
    order: () => chain,
    then: promise.then.bind(promise),
  };
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: [], error: null });
  from.mockReturnValue(makeChain({ data: [], count: 0, error: null }));
  getSessionUser.mockResolvedValue(null);
  getManageableBrandIds.mockResolvedValue([]);
  getFeedSocialContext.mockResolvedValue(new Map());
});

describe("cursor-paginated feed", () => {
  it("computes nextCursor from the chronological tail before for_you hash sorting", async () => {
    const { sliceAndShapeFeedPage } = await import("@/lib/feed/query");
    const rows = [
      makeRow(1, { id: "ffff0000-0000-4000-8000-000000000001", created_at: "2026-10-29T12:00:00Z" }),
      makeRow(2, { id: "aaaa0000-0000-4000-8000-000000000002", created_at: "2026-10-28T12:00:00Z" }),
      makeRow(3, { id: "11110000-0000-4000-8000-000000000003", created_at: "2026-10-27T12:00:00Z" }),
    ];

    const page = sliceAndShapeFeedPage(rows, "for_you", 2, false);
    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(2);
    // Tail of the 2-item SQL page is row #2 (created_at 2026-10-28), regardless
    // of how hashId reordered items inside the page.
    expect(page.nextCursor).toEqual({
      createdAt: "2026-10-28T12:00:00Z",
      id: "aaaa0000-0000-4000-8000-000000000002",
    });
  });

  it("drops listings when excludeListings is true while preserving cursor", async () => {
    const { sliceAndShapeFeedPage } = await import("@/lib/feed/query");
    const rows = [
      makeRow(1, { kind: "post", created_at: "2026-10-29T12:00:00Z" }),
      makeRow(2, { kind: "listing", created_at: "2026-10-28T12:00:00Z" }),
      makeRow(3, { kind: "post", created_at: "2026-10-27T12:00:00Z" }),
    ];

    const page = sliceAndShapeFeedPage(rows, "following", 2, true);
    expect(page.hasMore).toBe(true);
    expect(page.items.map((i) => i.type)).toEqual(["post"]);
    expect(page.nextCursor?.createdAt).toBe("2026-10-28T12:00:00Z");
  });

  it("getFeedPage invokes feed_rows_paginated with cursor and page_size + 1", async () => {
    const rows = [makeRow(1), makeRow(2), makeRow(3)];
    rpc.mockResolvedValue({ data: rows, error: null });
    from.mockReturnValue(makeChain({ count: 4, error: null }));

    const { getFeedPage } = await import("@/lib/feed/query");
    const res = await getFeedPage({
      tab: "following",
      viewerId: "viewer-1",
      cursor: { createdAt: "2026-10-30T00:00:00Z", id: "cursor-0" },
      pageSize: 2,
    });

    expect(rpc).toHaveBeenCalledWith("feed_rows_paginated", {
      following_only: true,
      hide_fixtures: false,
      cursor_created_at: "2026-10-30T00:00:00Z",
      cursor_id: "cursor-0",
      page_size: 3,
    });
    expect(res.hasMore).toBe(true);
    expect(res.items).toHaveLength(2);
    expect(res.nextCursor).toEqual({
      createdAt: rows[1].created_at,
      id: rows[1].id,
    });
  });

  it("loadMoreFeedPage rejects invalid cursors and enriches valid pages", async () => {
    const { loadMoreFeedPage } = await import("@/lib/feed/pagination-actions");

    const bad = await loadMoreFeedPage({ tab: "for_you", cursor: null });
    expect(bad).toEqual({ ok: false, error: "invalid_cursor" });

    getSessionUser.mockResolvedValue({ id: "author-1" });
    getManageableBrandIds.mockResolvedValue([]);
    const row1 = makeRow(1, { author_id: "author-1" });
    const row2 = makeRow(2, { author_id: "other-author" });
    rpc.mockResolvedValue({ data: [row1, row2], error: null });
    from.mockReturnValue(
      makeChain({
        data: [{ id: row1.id, pinned_at: null, comments_enabled: true }],
        error: null,
      }),
    );

    const ok = await loadMoreFeedPage({
      tab: "for_you",
      cursor: { createdAt: "2026-10-30T00:00:00Z", id: "cursor-0" },
      pageSize: 24,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.viewerSignedIn).toBe(true);
      expect(ok.hasMore).toBe(false);
      expect(ok.entries).toHaveLength(2);
      expect(ok.entries[0].canManage).toBe(true);
      expect(ok.entries[1].canManage).toBe(false);
    }
  });

  it("excludes E2E fixture listings while keeping seeded listings and E2E posts when excludeListings is false", async () => {
    const { sliceAndShapeFeedPage } = await import("@/lib/feed/query");
    const rows = [
      makeRow(1, { kind: "listing", title: "Champion pup" }),
      makeRow(2, { kind: "listing", title: "E2E listing 1" }),
      makeRow(3, { kind: "post", title: "E2E post 1" }),
    ];

    const page = sliceAndShapeFeedPage(rows, "following", 10, false);
    expect(page.items.map((i) => i.title)).toEqual(["Champion pup", "E2E post 1"]);
  });
});

describe("location, radius & health-clearance search", () => {
  it("computes accurate Haversine distances and normalizes search parameters", async () => {
    const {
      haversineMiles,
      normalizeStateCode,
      parseCoordinate,
      parseRadiusMiles,
      hasActiveFilters,
      hasLocationOrHealthFilters,
    } = await import("@/lib/search/queries");

    expect(haversineMiles(39.9612, -82.9988, 39.9612, -82.9988)).toBe(0);
    // Columbus, OH -> Cincinnati, OH (~100 miles)
    const cbusToCincy = haversineMiles(39.9612, -82.9988, 39.1031, -84.512);
    expect(cbusToCincy).toBeGreaterThan(95);
    expect(cbusToCincy).toBeLessThan(110);

    expect(normalizeStateCode(" oh ")).toBe("OH");
    expect(normalizeStateCode("")).toBeUndefined();
    expect(parseCoordinate("39.9612", "lat")).toBe(39.9612);
    expect(parseCoordinate("95", "lat")).toBeUndefined();
    expect(parseCoordinate("-185", "lon")).toBeUndefined();
    expect(parseRadiusMiles("50")).toBe(50);
    expect(parseRadiusMiles("0")).toBeUndefined();
    expect(parseRadiusMiles("5000")).toBe(1000);

    expect(hasActiveFilters({ stateCode: "OH" })).toBe(true);
    expect(hasActiveFilters({ city: "Columbus" })).toBe(true);
    expect(hasActiveFilters({ healthClearedOnly: true })).toBe(true);
    expect(hasLocationOrHealthFilters({ radiusMiles: 50 })).toBe(false);
    expect(
      hasLocationOrHealthFilters({ radiusMiles: 50, latitude: 39.96, longitude: -82.99 }),
    ).toBe(true);
  });

  it("calls search_marketplace_by_location RPC when location or health filters are active", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          entity_kind: "listing",
          id: "listing-1",
          title: "Health-cleared Cane Corso puppy",
          price_cents: 180000,
          category: null,
          media_url: null,
          city: "Columbus",
          state_code: "OH",
          distance_miles: 12.4,
          vet_attested: true,
          has_health_records: true,
        },
        {
          entity_kind: "service",
          id: "service-1",
          title: "Mobile Grooming",
          price_cents: 8500,
          category: "grooming",
          media_url: null,
          city: "Columbus",
          state_code: "OH",
          distance_miles: 14.2,
          vet_attested: false,
          has_health_records: false,
        },
      ],
      error: null,
    });

    const { search } = await import("@/lib/search/queries");
    const res = await search("", {
      stateCode: "oh",
      city: "Columbus",
      latitude: 39.9612,
      longitude: -82.9988,
      radiusMiles: 50,
      healthClearedOnly: true,
    });

    expect(rpc).toHaveBeenCalledWith("search_marketplace_by_location", {
      search_query: null,
      filter_species: null,
      filter_kind: null,
      min_price_cents: null,
      max_price_cents: null,
      filter_state_code: "OH",
      filter_city: "Columbus",
      filter_postal_code: null,
      origin_lat: 39.9612,
      origin_lon: -82.9988,
      radius_miles: 50,
      health_cleared_only: true,
      max_rows: 24,
    });
    expect(res.listings).toEqual([
      {
        id: "listing-1",
        title: "Health-cleared Cane Corso puppy",
        priceCents: 180000,
        city: "Columbus",
        stateCode: "OH",
        distanceMiles: 12.4,
        vetAttested: true,
        hasHealthRecords: true,
      },
    ]);
    expect(res.services).toHaveLength(1);
    expect(res.services[0].city).toBe("Columbus");
  });

  it("falls back to animal_records / genetic_tests filtering if location RPC is absent", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find function" },
    });

    from.mockImplementation((table: string) => {
      if (table === "listings") {
        return makeChain({
          data: [
            {
              id: "l-cleared",
              title: "Cleared Puppy",
              price_cents: 120000,
              creature_id: "c-cleared",
              city: "Columbus",
              state_code: "OH",
            },
            {
              id: "l-uncleared",
              title: "Uncleared Puppy",
              price_cents: 90000,
              creature_id: "c-uncleared",
              city: "Columbus",
              state_code: "OH",
            },
          ],
          error: null,
        });
      }
      if (table === "animal_records") {
        return makeChain({
          data: [
            {
              creature_id: "c-cleared",
              vaccinations_declared: "DHPP complete",
              health_notes_declared: null,
              vet_attested_at: "2026-10-01T00:00:00Z",
            },
          ],
          error: null,
        });
      }
      if (table === "genetic_tests") {
        return makeChain({ data: [], error: null });
      }
      return makeChain({ data: [], error: null });
    });

    const { search } = await import("@/lib/search/queries");
    const res = await search("", { healthClearedOnly: true, stateCode: "OH" });
    expect(res.listings).toHaveLength(1);
    expect(res.listings[0].id).toBe("l-cleared");
    expect(res.listings[0].vetAttested).toBe(true);
    expect(res.listings[0].hasHealthRecords).toBe(true);
  });
});
