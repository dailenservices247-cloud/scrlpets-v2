import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export type ListingVariant = {
  id: string;
  listingId: string;
  title: string;
  sku: string | null;
  optionValues: Record<string, string>;
  priceCents: number | null;
  stockQuantity: number | null;
  sortOrder: number;
  active: boolean;
};

export type CartItemView = {
  id: string;
  listingId: string;
  variantId: string | null;
  quantity: number;
  title: string;
  variantTitle: string | null;
  mediaUrl: string | null;
  sellerId: string;
  sellerUsername: string | null;
  brandName: string | null;
  unitPriceCents: number;
  lineTotalCents: number;
  shippingFeeCents: number;
  currency: string;
  availableStock: number | null;
  fulfillmentOptions: string[];
};

export type CartSellerGroup = {
  sellerId: string;
  sellerLabel: string;
  items: CartItemView[];
  subtotalCents: number;
  shippingCents: number;
  currency: string;
};

export type CartSummary = {
  items: CartItemView[];
  groups: CartSellerGroup[];
  staleItems?: { id: string; title: string }[];
  hasMixedCurrencies?: boolean;
  itemCount: number;
  subtotalCents: number;
  estimatedShippingCents: number;
  currency: string;
  supportsLocalPickupAll: boolean;
};

type VariantRow = {
  id: string;
  listing_id: string;
  title: string;
  sku: string | null;
  option_values: Record<string, string> | null;
  price_cents: number | null;
  stock_quantity: number | null;
  sort_order: number;
  active: boolean;
};

type CartJoinRow = {
  id: string;
  listing_id: string;
  variant_id: string | null;
  quantity: number;
  listings:
    | {
        id: string;
        title: string;
        media_url: string | null;
        price_cents: number;
        currency: string;
        stock_quantity: number | null;
        shipping_fee_cents: number | null;
        fulfillment_options: string[] | null;
        availability: string;
        deleted_at: string | null;
        creature_id: string | null;
        seller_id: string;
        profiles: { username: string } | { username: string }[] | null;
        brands: { name: string } | { name: string }[] | null;
      }
    | {
        id: string;
        title: string;
        media_url: string | null;
        price_cents: number;
        currency: string;
        stock_quantity: number | null;
        shipping_fee_cents: number | null;
        fulfillment_options: string[] | null;
        availability: string;
        deleted_at: string | null;
        creature_id: string | null;
        seller_id: string;
        profiles: { username: string } | { username: string }[] | null;
        brands: { name: string } | { name: string }[] | null;
      }[]
    | null;
  listing_variants:
    | {
        id: string;
        title: string;
        price_cents: number | null;
        stock_quantity: number | null;
        active: boolean;
      }
    | {
        id: string;
        title: string;
        price_cents: number | null;
        stock_quantity: number | null;
        active: boolean;
      }[]
    | null;
};

function unwrap<T>(v: T | T[] | null | undefined): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

export async function getListingVariants(listingId: string): Promise<ListingVariant[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("listing_variants")
    .select("id,listing_id,title,sku,option_values,price_cents,stock_quantity,sort_order,active")
    .eq("listing_id", listingId)
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error || !data) return [];

  return (data as VariantRow[]).map((r) => ({
    id: r.id,
    listingId: r.listing_id,
    title: r.title,
    sku: r.sku,
    optionValues: r.option_values ?? {},
    priceCents: r.price_cents,
    stockQuantity: r.stock_quantity,
    sortOrder: r.sort_order,
    active: r.active,
  }));
}

export async function getMyCart(): Promise<CartSummary> {
  const empty: CartSummary = {
    items: [],
    groups: [],
    staleItems: [],
    hasMixedCurrencies: false,
    itemCount: 0,
    subtotalCents: 0,
    estimatedShippingCents: 0,
    currency: "usd",
    supportsLocalPickupAll: false,
  };

  const user = await getSessionUser();
  if (!user) return empty;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cart_items")
    .select(
      "id,listing_id,variant_id,quantity," +
        "listings(id,title,media_url,price_cents,currency,stock_quantity,shipping_fee_cents,fulfillment_options,availability,deleted_at,creature_id,seller_id,profiles!listings_seller_id_fkey(username),brands(name))," +
        "listing_variants(id,title,price_cents,stock_quantity,active)",
    )
    .eq("buyer_id", user.id)
    .order("created_at", { ascending: true });

  if (error || !data) return empty;

  const items: CartItemView[] = [];
  const staleItems: { id: string; title: string }[] = [];
  for (const row of data as unknown as CartJoinRow[]) {
    const listing = unwrap(row.listings);
    if (!listing || listing.deleted_at || listing.creature_id || listing.availability !== "available") {
      staleItems.push({ id: row.id, title: listing?.title ?? "Unavailable listing" });
      continue;
    }

    const variant = unwrap(row.listing_variants);
    if (row.variant_id && (!variant || !variant.active)) {
      staleItems.push({ id: row.id, title: `${listing.title} (unavailable option)` });
      continue;
    }

    const profile = unwrap(listing.profiles);
    const brand = unwrap(listing.brands);
    const unitPriceCents = variant?.price_cents ?? listing.price_cents;
    const availableStock =
      variant?.stock_quantity !== undefined && variant?.stock_quantity !== null
        ? variant.stock_quantity
        : (listing.stock_quantity ?? null);

    items.push({
      id: row.id,
      listingId: listing.id,
      variantId: variant?.id ?? null,
      quantity: row.quantity,
      title: listing.title,
      variantTitle: variant?.title ?? null,
      mediaUrl: listing.media_url,
      sellerId: listing.seller_id,
      sellerUsername: profile?.username ?? null,
      brandName: brand?.name ?? null,
      unitPriceCents,
      lineTotalCents: unitPriceCents * row.quantity,
      shippingFeeCents: listing.shipping_fee_cents ?? 0,
      currency: listing.currency ?? "usd",
      availableStock,
      fulfillmentOptions: listing.fulfillment_options ?? ["shipping"],
    });
  }

  const bySeller = new Map<string, CartSellerGroup>();
  let hasMixedCurrencies = false;
  for (const item of items) {
    const existing = bySeller.get(item.sellerId);
    if (!existing) {
      bySeller.set(item.sellerId, {
        sellerId: item.sellerId,
        sellerLabel:
          item.brandName ?? (item.sellerUsername ? `@${item.sellerUsername}` : "Merchant"),
        items: [item],
        subtotalCents: item.lineTotalCents,
        shippingCents: item.shippingFeeCents,
        currency: item.currency,
      });
    } else {
      if (existing.currency.toLowerCase() !== item.currency.toLowerCase()) {
        hasMixedCurrencies = true;
      }
      existing.items.push(item);
      existing.subtotalCents += item.lineTotalCents;
      existing.shippingCents = Math.max(existing.shippingCents, item.shippingFeeCents);
    }
  }

  const groups = [...bySeller.values()];
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotalCents = groups.reduce((sum, g) => sum + g.subtotalCents, 0);
  const estimatedShippingCents = groups.reduce((sum, g) => sum + g.shippingCents, 0);
  const supportsLocalPickupAll =
    items.length > 0 && items.every((i) => i.fulfillmentOptions.includes("local_pickup"));

  return {
    items,
    groups,
    staleItems,
    hasMixedCurrencies,
    itemCount,
    subtotalCents,
    estimatedShippingCents,
    currency: items[0]?.currency ?? "usd",
    supportsLocalPickupAll,
  };
}

export async function getCartItemCount(): Promise<number> {
  const user = await getSessionUser();
  if (!user) return 0;
  const supabase = await createClient();
  const { data } = await supabase
    .from("cart_items")
    .select("quantity")
    .eq("buyer_id", user.id);
  return ((data ?? []) as { quantity: number }[]).reduce((sum, r) => sum + r.quantity, 0);
}
