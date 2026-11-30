"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getBrandRole } from "./queries";
import { canManageBrandContent } from "./types";
import { parseCatalogCsv, type ParsedCatalogRow, type RowValidationError } from "./catalog-importer";
import { parseProductHtml, type ParsedExternalProduct } from "./product-url-importer";
import { normalizeShopifyProductsUrl, parseShopifyProductsJson } from "./shopify-importer";
import { safeExternalFetch } from "@/lib/security/safe-external-fetch";
import { enforceRateLimit } from "@/lib/security/rate-limit";

export type BulkImportResult = {
  ok: boolean;
  importedCount: number;
  errors: RowValidationError[];
  error?: string;
};

export async function bulkImportCatalog(
  brandId: string,
  csvContent: string,
): Promise<BulkImportResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, importedCount: 0, errors: [], error: "Authentication required" };
  }

  // Permission check: user must be an owner or admin of the brand
  const role = await getBrandRole(user.id, brandId);
  if (!role || !canManageBrandContent(role)) {
    return { ok: false, importedCount: 0, errors: [], error: "You must be a manager of this brand to import catalog products." };
  }

  const rl = await enforceRateLimit(`brand_csv:${user.id}`, 15, 3600);
  if (!rl.allowed) {
    return { ok: false, importedCount: 0, errors: [], error: "Catalog import rate limit exceeded. Try again later." };
  }

  // Lookup brand metadata
  const { data: brand } = await supabase
    .from("brands")
    .select("name, slug")
    .eq("id", brandId)
    .single();

  const brandName = brand?.name ?? "Brand";
  const { validRows, errors } = parseCatalogCsv(csvContent, brandName);

  if (validRows.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      errors,
      error: errors[0]?.message || "No valid rows found in CSV.",
    };
  }

  // Format rows for insertion into listings
  const rowsToInsert = validRows.map((r: ParsedCatalogRow) => ({
    seller_id: user.id,
    brand_id: brandId,
    posting_as_type: "brand",
    about_type: "none",
    title: r.title,
    price_cents: r.priceCents,
    category: r.category,
    listing_kind: "sale",
    creature_id: null,
    seller_source: r.sellerSource,
    merchant_name: r.merchantName,
    external_sku: r.sku,
    external_url: r.externalUrl,
    media_url: r.mediaUrl,
    description: r.description,
    sale_mode: r.saleMode,
    stock_quantity: r.stockQuantity,
    shipping_fee_cents: r.shippingFeeCents,
    deposit_bps: 0,
    inspection_hours: 24,
    availability: "available",
    currency: "usd",
  }));

  // Batch insert in chunks of 50
  const CHUNK_SIZE = 50;
  let inserted = 0;

  for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
    const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
    const { error: insertError } = await supabase.from("listings").insert(chunk);

    if (insertError) {
      return {
        ok: inserted > 0,
        importedCount: inserted,
        errors: [...errors, { rowNumber: i + 1, field: "database", message: insertError.message }],
        error: `Database error during bulk insert: ${insertError.message}`,
      };
    }
    inserted += chunk.length;
  }

  revalidatePath("/brand-os");
  revalidatePath("/market");
  if (brand?.slug) {
    revalidatePath(`/b/${brand.slug}`);
  }

  return {
    ok: true,
    importedCount: inserted,
    errors,
  };
}

export async function importProductFromUrlAction(rawUrl: string): Promise<
  | { ok: true; product: ParsedExternalProduct }
  | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Authentication required." };

  const [{ count: brandCount }, { count: programCount }, { data: prof }] = await Promise.all([
    supabase
      .from("brand_memberships")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", user.id)
      .in("role", ["owner", "admin"]),
    supabase
      .from("seller_programs")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", user.id)
      .eq("status", "approved"),
    supabase.from("profiles").select("breeds_animals").eq("id", user.id).maybeSingle(),
  ]);

  const hasSellerEligibility =
    (brandCount ?? 0) > 0 ||
    (programCount ?? 0) > 0 ||
    Boolean((prof as { breeds_animals?: boolean } | null)?.breeds_animals);

  if (!hasSellerEligibility) {
    return {
      ok: false,
      error: "Approved seller, breeder, or brand manager access is required to import external URLs.",
    };
  }

  const rl = await enforceRateLimit(`url_import:${user.id}`, 20, 3600);
  if (!rl.allowed) {
    return { ok: false, error: "URL import rate limit exceeded. Please wait before trying again." };
  }

  const fetched = await safeExternalFetch(rawUrl);
  if (!fetched.ok) {
    return { ok: false, error: fetched.error };
  }

  return parseProductHtml(fetched.text, fetched.url);
}

export type ShopifySyncResult = {
  ok: boolean;
  importedCount: number;
  variantCount: number;
  skippedCount: number;
  error?: string;
};

export async function importShopifyStoreAction(input: {
  brandId: string;
  storeUrl: string;
}): Promise<ShopifySyncResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: "Authentication required.",
    };
  }

  const role = await getBrandRole(user.id, input.brandId);
  if (!role || !canManageBrandContent(role)) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: "You must be a manager of this brand to sync Shopify inventory.",
    };
  }

  const rl = await enforceRateLimit(`shopify_import:${user.id}`, 10, 3600);
  if (!rl.allowed) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: "Shopify sync rate limit exceeded. Try again later.",
    };
  }

  let targetUrl: string;
  let storeOrigin: string;
  try {
    targetUrl = normalizeShopifyProductsUrl(input.storeUrl);
    storeOrigin = new URL(targetUrl).origin;
  } catch (err) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: err instanceof Error ? err.message : "Invalid store URL.",
    };
  }

  const fetched = await safeExternalFetch(targetUrl);
  if (!fetched.ok) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: fetched.error,
    };
  }

  let jsonPayload: unknown;
  try {
    jsonPayload = JSON.parse(fetched.text);
  } catch {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: "Store did not return valid JSON at /products.json.",
    };
  }

  const parsed = parseShopifyProductsJson(jsonPayload, storeOrigin);
  if (!parsed.ok) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: 0,
      error: parsed.error,
    };
  }

  if (parsed.products.length === 0) {
    return {
      ok: false,
      importedCount: 0,
      variantCount: 0,
      skippedCount: parsed.skippedCount,
      error: "No importable supply or merch items found in store feed.",
    };
  }

  const { data: brand } = await supabase
    .from("brands")
    .select("name, slug")
    .eq("id", input.brandId)
    .maybeSingle();
  const brandName = (brand as { name?: string } | null)?.name ?? "Store";

  let importedCount = 0;
  let variantCount = 0;

  for (const prod of parsed.products) {
    const { data: insertedRow, error: insertError } = await supabase
      .from("listings")
      .insert({
        seller_id: user.id,
        brand_id: input.brandId,
        posting_as_type: "brand",
        about_type: "none",
        title: prod.title,
        price_cents: prod.priceCents,
        category: prod.category,
        listing_kind: "sale",
        creature_id: null,
        seller_source: "merchant",
        merchant_name: prod.vendor ?? brandName,
        external_sku: prod.sku,
        external_url: prod.externalUrl,
        media_url: prod.mediaUrl,
        description: prod.description,
        sale_mode: "direct_checkout",
        stock_quantity: prod.stockQuantity,
        shipping_fee_cents: 0,
        deposit_bps: 0,
        inspection_hours: 24,
        availability: "available",
        currency: "usd",
      })
      .select("id")
      .single();

    if (insertError || !insertedRow) {
      return {
        ok: importedCount > 0,
        importedCount,
        variantCount,
        skippedCount: parsed.skippedCount,
        error: insertError?.message ?? "Failed inserting product row.",
      };
    }

    importedCount++;

    if (prod.variants.length > 0) {
      const variantRows = prod.variants.map((v, idx) => ({
        listing_id: (insertedRow as { id: string }).id,
        title: v.title.slice(0, 80),
        sku: v.sku ? v.sku.slice(0, 64) : null,
        option_values: { option: v.title },
        price_cents: v.priceCents,
        stock_quantity: v.stockQuantity,
        sort_order: idx,
        active: true,
      }));
      const { error: varErr } = await supabase.from("listing_variants").insert(variantRows);
      if (!varErr) {
        variantCount += variantRows.length;
      }
    }
  }

  revalidatePath("/brand-os");
  revalidatePath("/shop");
  revalidatePath("/market");
  const slug = (brand as { slug?: string } | null)?.slug;
  if (slug) revalidatePath(`/b/${slug}`);

  return {
    ok: true,
    importedCount,
    variantCount,
    skippedCount: parsed.skippedCount,
  };
}
