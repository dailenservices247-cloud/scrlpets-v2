/**
 * Deduplicate supplies products strictly within the same seller or brand boundary
 * so identically named items or shared SKUs from competing sellers stay visible.
 */
export function deduplicateShopProducts<
  T extends {
    id: string;
    title: string;
    externalSku?: string | null;
    brand?: { id: string } | null;
    sellerUsername?: string | null;
  },
>(products: readonly T[]): T[] {
  const seenKeys = new Set<string>();
  return products.filter((p) => {
    const ownerScope = p.brand?.id
      ? `brand:${p.brand.id}`
      : `seller:${(p.sellerUsername ?? p.id).trim().toLowerCase()}`;
    const itemKey = p.externalSku?.trim()
      ? `sku:${p.externalSku.trim().toLowerCase()}`
      : `title:${p.title.trim().toLowerCase()}`;
    const composite = `${ownerScope}|${itemKey}`;
    if (seenKeys.has(composite)) return false;
    seenKeys.add(composite);
    return true;
  });
}
