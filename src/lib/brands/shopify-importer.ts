import { parsePriceCents } from "@/lib/compose/validation";

export type ShopifyParsedVariant = {
  title: string;
  sku: string | null;
  priceCents: number;
  stockQuantity: number | null;
};

export type ShopifyParsedProduct = {
  title: string;
  description: string | null;
  category: string;
  vendor: string | null;
  priceCents: number;
  sku: string | null;
  stockQuantity: number | null;
  mediaUrl: string | null;
  externalUrl: string;
  variants: ShopifyParsedVariant[];
};

const LIVE_ANIMAL_FILTER =
  /\b(live\s+(?:animals?|dogs?|cats?|pupp(?:y|ies)|kittens?|reptiles?|birds?|fish)|akc\s+pupp(?:y|ies)|stud\s+service|breeding\s+pair|hatchlings?|available\s+for\s+adoption)\b/i;

function stripHtmlTags(html: string | null | undefined): string | null {
  if (!html) return null;
  const plain = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain ? plain.slice(0, 1500) : null;
}

export function normalizeShopifyProductsUrl(rawStoreUrl: string): string {
  const trimmed = rawStoreUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== "https:") {
    throw new Error("Only https:// Shopify store URLs are supported.");
  }
  return `${parsed.origin}/products.json?limit=50`;
}

export function parseShopifyProductsJson(
  payload: unknown,
  storeOrigin: string,
): { ok: true; products: ShopifyParsedProduct[]; skippedCount: number } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { products?: unknown }).products)) {
    return { ok: false, error: "Response is not a valid Shopify /products.json catalog." };
  }

  const rawProducts = (payload as { products: unknown[] }).products;
  const products: ShopifyParsedProduct[] = [];
  let skippedCount = 0;

  for (const raw of rawProducts.slice(0, 50)) {
    if (!raw || typeof raw !== "object") {
      skippedCount++;
      continue;
    }
    const item = raw as {
      title?: unknown;
      handle?: unknown;
      body_html?: unknown;
      product_type?: unknown;
      vendor?: unknown;
      variants?: unknown;
      images?: unknown;
    };

    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) {
      skippedCount++;
      continue;
    }
    const description = stripHtmlTags(typeof item.body_html === "string" ? item.body_html : null);

    if (LIVE_ANIMAL_FILTER.test(`${title} ${description ?? ""}`)) {
      skippedCount++;
      continue;
    }

    const rawVariants = Array.isArray(item.variants) ? item.variants : [];
    const parsedVariants: ShopifyParsedVariant[] = [];
    for (const rv of rawVariants) {
      if (!rv || typeof rv !== "object") continue;
      const v = rv as {
        title?: unknown;
        sku?: unknown;
        price?: unknown;
        inventory_quantity?: unknown;
        available?: unknown;
      };
      const cents =
        typeof v.price === "string" || typeof v.price === "number"
          ? parsePriceCents(String(v.price).replace(/[^0-9.]/g, ""))
          : null;
      if (!cents || cents <= 0) continue;

      let stock: number | null = null;
      if (typeof v.inventory_quantity === "number" && Number.isFinite(v.inventory_quantity)) {
        stock = Math.max(0, Math.round(v.inventory_quantity));
      } else if (v.available === false) {
        stock = 0;
      }

      parsedVariants.push({
        title: typeof v.title === "string" && v.title.trim() ? v.title.trim() : "Default Title",
        sku: typeof v.sku === "string" && v.sku.trim() ? v.sku.trim() : null,
        priceCents: cents,
        stockQuantity: stock,
      });
    }

    const lead = parsedVariants[0];
    if (!lead) {
      skippedCount++;
      continue;
    }

    let mediaUrl: string | null = null;
    if (Array.isArray(item.images) && item.images.length > 0) {
      const firstImg = item.images[0] as { src?: unknown };
      if (typeof firstImg?.src === "string" && firstImg.src.startsWith("https://")) {
        mediaUrl = firstImg.src;
      }
    }

    const handle = typeof item.handle === "string" && item.handle.trim() ? item.handle.trim() : "";
    const externalUrl = handle ? `${storeOrigin}/products/${handle}` : storeOrigin;
    const resolvedSku = lead.sku || (handle ? `shopify:${handle}` : null);
    const meaningfulVariants =
      parsedVariants.length === 1 && parsedVariants[0].title === "Default Title"
        ? []
        : parsedVariants;

    products.push({
      title: title.slice(0, 120),
      description,
      category:
        typeof item.product_type === "string" && item.product_type.trim()
          ? item.product_type.trim().slice(0, 60)
          : "supplies",
      vendor:
        typeof item.vendor === "string" && item.vendor.trim()
          ? item.vendor.trim().slice(0, 80)
          : null,
      priceCents: lead.priceCents,
      sku: resolvedSku,
      stockQuantity: lead.stockQuantity,
      mediaUrl,
      externalUrl,
      variants: meaningfulVariants,
    });
  }

  return { ok: true, products, skippedCount };
}
