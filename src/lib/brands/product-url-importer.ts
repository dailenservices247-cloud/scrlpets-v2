import { parsePriceCents } from "@/lib/compose/validation";

export type ParsedExternalProduct = {
  title: string;
  description: string | null;
  priceCents: number | null;
  currency: string;
  mediaUrl: string | null;
  brandName: string | null;
  sku: string | null;
  category: string;
  externalUrl: string;
};

const LIVE_ANIMAL_SUPPLY_GUARD =
  /\b(live\s+(?:animals?|dogs?|cats?|pupp(?:y|ies)|kittens?|reptiles?|birds?|fish)|akc\s+pupp(?:y|ies)|stud\s+service|breeding\s+pair|hatchlings?|available\s+for\s+adoption)\b/i;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function resolveHttpsImageUrl(raw: string | null | undefined, sourceUrl: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const resolved = new URL(raw.trim(), sourceUrl);
    return resolved.protocol === "https:" ? resolved.toString() : null;
  } catch {
    return null;
  }
}

function extractMetaTag(html: string, keys: string[]): string | null {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) return decodeHtmlEntities(match[1]);
    }
  }
  return null;
}

function findJsonLdProducts(node: unknown, out: Record<string, unknown>[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) findJsonLdProducts(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const rawType = obj["@type"];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  if (types.some((t) => typeof t === "string" && t.toLowerCase() === "product")) {
    out.push(obj);
  }
  if (Array.isArray(obj["@graph"])) {
    findJsonLdProducts(obj["@graph"], out);
  }
}

export function parseProductHtml(
  html: string,
  sourceUrl: string,
): { ok: true; product: ParsedExternalProduct } | { ok: false; error: string } {
  const ldMatches = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  const products: Record<string, unknown>[] = [];
  for (const match of ldMatches) {
    try {
      const json = JSON.parse(match[1].trim());
      findJsonLdProducts(json, products);
    } catch {
      // Ignore malformed JSON-LD script blocks
    }
  }

  const ld = products[0];
  let title = typeof ld?.name === "string" ? decodeHtmlEntities(ld.name) : null;
  let description =
    typeof ld?.description === "string" ? decodeHtmlEntities(ld.description) : null;
  const sku = typeof ld?.sku === "string" ? decodeHtmlEntities(ld.sku) : null;

  let brandName: string | null = null;
  if (typeof ld?.brand === "string") brandName = decodeHtmlEntities(ld.brand);
  else if (ld?.brand && typeof ld.brand === "object") {
    const bName = (ld.brand as Record<string, unknown>).name;
    if (typeof bName === "string") brandName = decodeHtmlEntities(bName);
  }

  let rawImage: string | null = null;
  if (typeof ld?.image === "string") rawImage = ld.image;
  else if (Array.isArray(ld?.image) && ld.image.length > 0) {
    const first = ld.image[0];
    rawImage =
      typeof first === "string"
        ? first
        : first && typeof first === "object" && typeof (first as Record<string, unknown>).url === "string"
          ? ((first as Record<string, unknown>).url as string)
          : null;
  } else if (ld?.image && typeof ld.image === "object") {
    const u = (ld.image as Record<string, unknown>).url;
    if (typeof u === "string") rawImage = u;
  }

  let priceCents: number | null = null;
  let currency = "usd";
  const offersRaw = ld?.offers;
  const offer = Array.isArray(offersRaw) ? offersRaw[0] : offersRaw;
  if (offer && typeof offer === "object") {
    const offerObj = offer as Record<string, unknown>;
    const rawPrice = offerObj.price ?? offerObj.lowPrice;
    if (typeof rawPrice === "number" || typeof rawPrice === "string") {
      priceCents = parsePriceCents(String(rawPrice).replace(/[^0-9.]/g, ""));
    }
    if (typeof offerObj.priceCurrency === "string") {
      currency = offerObj.priceCurrency.toLowerCase();
    }
  }

  // OpenGraph / HTML fallback
  if (!title) {
    title =
      extractMetaTag(html, ["og:title", "twitter:title"]) ??
      decodeHtmlEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  }
  if (!description) {
    description = extractMetaTag(html, ["og:description", "description", "twitter:description"]);
  }
  if (!rawImage) {
    rawImage = extractMetaTag(html, ["og:image", "og:image:secure_url", "twitter:image"]);
  }
  if (!brandName) {
    brandName = extractMetaTag(html, ["og:site_name", "product:brand"]);
  }
  if (priceCents === null) {
    const ogPrice = extractMetaTag(html, ["product:price:amount", "og:price:amount"]);
    if (ogPrice) priceCents = parsePriceCents(ogPrice.replace(/[^0-9.]/g, ""));
    const ogCurr = extractMetaTag(html, ["product:price:currency", "og:price:currency"]);
    if (ogCurr) currency = ogCurr.toLowerCase();
  }

  if (!title || title.length < 2) {
    return { ok: false, error: "Could not extract product title from external URL." };
  }

  if (LIVE_ANIMAL_SUPPLY_GUARD.test(`${title} ${description ?? ""}`)) {
    return {
      ok: false,
      error: "External product importer supports supplies, food, and merch only—not live animals.",
    };
  }

  const ldCategory = typeof ld?.category === "string" ? decodeHtmlEntities(ld.category) : null;

  return {
    ok: true,
    product: {
      title: title.slice(0, 120),
      description: description ? description.slice(0, 1000) : null,
      priceCents: priceCents && priceCents > 0 ? priceCents : null,
      currency: currency || "usd",
      mediaUrl: resolveHttpsImageUrl(rawImage, sourceUrl),
      brandName: brandName ? brandName.slice(0, 80) : null,
      sku: sku ? sku.slice(0, 64) : null,
      category: ldCategory ? ldCategory.slice(0, 60) : "supplies",
      externalUrl: sourceUrl,
    },
  };
}
