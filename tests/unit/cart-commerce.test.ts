import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateCartTotals,
  groupCartItemsBySeller,
  resolveAvailableStock,
  resolveEffectiveUnitPriceCents,
} from "@/components/cart/CartDrawer";
import type { CartItemView } from "@/lib/cart/queries";

const { revalidatePath, mockGetUser, mockRpc, mockFrom } = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

function makeItem(over: Partial<CartItemView> = {}): CartItemView {
  return {
    id: "item-1",
    listingId: "listing-1",
    variantId: null,
    quantity: 1,
    title: "Harness",
    variantTitle: null,
    mediaUrl: null,
    sellerId: "seller-a",
    sellerUsername: "seller_a",
    brandName: null,
    unitPriceCents: 2500,
    lineTotalCents: 2500,
    shippingFeeCents: 600,
    currency: "usd",
    availableStock: 10,
    fulfillmentOptions: ["shipping"],
    ...over,
  };
}

describe("Cart Commerce & Variant Helpers", () => {
  it("resolves variant price override cleanly when present", () => {
    expect(resolveEffectiveUnitPriceCents(2500, null)).toBe(2500);
    expect(resolveEffectiveUnitPriceCents(2500, undefined)).toBe(2500);
    expect(resolveEffectiveUnitPriceCents(2500, 3200)).toBe(3200);
  });

  it("prefers variant stock over listing stock and clamps negatives", () => {
    expect(resolveAvailableStock(null, null)).toBeNull();
    expect(resolveAvailableStock(12, null)).toBe(12);
    expect(resolveAvailableStock(12, 3)).toBe(3);
    expect(resolveAvailableStock(12, 0)).toBe(0);
  });

  it("groups multi-seller items and uses highest flat shipping per seller when shipped", () => {
    const items = [
      makeItem({ id: "i1", sellerId: "s1", unitPriceCents: 2000, quantity: 2, shippingFeeCents: 500 }),
      makeItem({ id: "i2", sellerId: "s1", listingId: "l2", unitPriceCents: 1500, quantity: 1, shippingFeeCents: 900 }),
      makeItem({ id: "i3", sellerId: "s2", listingId: "l3", unitPriceCents: 4000, quantity: 1, shippingFeeCents: 1200 }),
    ];

    const groups = groupCartItemsBySeller(items, "shipped");
    expect(groups).toHaveLength(2);
    expect(groups[0].subtotalCents).toBe(5500);
    expect(groups[0].shippingCents).toBe(900);
    expect(groups[1].subtotalCents).toBe(4000);
    expect(groups[1].shippingCents).toBe(1200);

    const totals = calculateCartTotals(items, "shipped");
    expect(totals).toEqual({
      itemCount: 4,
      subtotalCents: 9500,
      shippingCents: 2100,
      totalBeforeFeesCents: 11600,
    });
  });

  it("zeros shipping charges when all items are picked up in person", () => {
    const items = [
      makeItem({ id: "i1", unitPriceCents: 3000, quantity: 2, shippingFeeCents: 1000 }),
    ];
    const totals = calculateCartTotals(items, "in_person");
    expect(totals.shippingCents).toBe(0);
    expect(totals.totalBeforeFeesCents).toBe(6000);
  });
});

describe("Cart Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "buyer-1" } } });
  });

  it("refuses adding live animal listings to the shopping cart", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "listings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "l-animal",
                  seller_id: "seller-1",
                  creature_id: "creature-1",
                  availability: "available",
                  deleted_at: null,
                  stock_quantity: 1,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const { addToCart } = await import("@/lib/cart/actions");
    const res = await addToCart({ listingId: "l-animal", quantity: 1 });
    expect(res).toEqual({ ok: false, error: "animal_not_cart_eligible" });
  });

  it("refuses adding more units than variant stock allows", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "listings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "l-supply",
                  seller_id: "seller-1",
                  creature_id: null,
                  availability: "available",
                  deleted_at: null,
                  stock_quantity: 10,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "listing_variants") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "v-1",
                    listing_id: "l-supply",
                    active: true,
                    stock_quantity: 2,
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "cart_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: "ci-1", quantity: 1 }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const { addToCart } = await import("@/lib/cart/actions");
    const res = await addToCart({ listingId: "l-supply", variantId: "v-1", quantity: 2 });
    expect(res).toEqual({ ok: false, error: "insufficient_stock" });
  });

  it("forwards delivery address, contact, and fulfilment mode to checkout_cart RPC", async () => {
    mockRpc.mockResolvedValueOnce({ data: ["ord-1", "ord-2"], error: null });

    const { checkoutCart } = await import("@/lib/cart/actions");
    const res = await checkoutCart({
      deliveryAddress: "100 Main St, Columbus OH 43215",
      deliveryContact: "614-555-0100",
      fulfilment: "shipped",
      notes: "Leave at side door",
    });

    expect(res).toEqual({ ok: true, orderIds: ["ord-1", "ord-2"] });
    expect(mockRpc).toHaveBeenCalledWith("checkout_cart", {
      delivery_address: "100 Main St, Columbus OH 43215",
      delivery_contact: "614-555-0100",
      fulfilment_mode: "shipped",
      notes: "Leave at side door",
    });
  });
});
