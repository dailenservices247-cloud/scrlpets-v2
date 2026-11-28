import { describe, expect, it } from "vitest";
import {
  assertSafeExternalUrl,
  isBlockedIpAddress,
  safeExternalFetch,
} from "@/lib/security/safe-external-fetch";
import { parseProductHtml } from "@/lib/brands/product-url-importer";
import {
  normalizeShopifyProductsUrl,
  parseShopifyProductsJson,
} from "@/lib/brands/shopify-importer";

describe("SSRF-safe external fetch & supply importers", () => {
  it("blocks private, loopback, link-local metadata, http://, and credentialed URLs", async () => {
    expect(isBlockedIpAddress("127.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("10.0.0.5")).toBe(true);
    expect(isBlockedIpAddress("172.16.4.1")).toBe(true);
    expect(isBlockedIpAddress("192.168.1.2")).toBe(true);
    expect(isBlockedIpAddress("169.254.169.254")).toBe(true);
    expect(isBlockedIpAddress("::1")).toBe(true);
    expect(isBlockedIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("93.184.216.34")).toBe(false);

    expect(() => assertSafeExternalUrl("http://example.com/item")).toThrow();
    expect(() => assertSafeExternalUrl("https://user:pass@example.com/item")).toThrow();
    expect(() => assertSafeExternalUrl("https://localhost/admin")).toThrow();
    expect(() => assertSafeExternalUrl("https://169.254.169.254/latest/meta-data")).toThrow();

    const dnsBypass = await safeExternalFetch("https://evil.example/store", {
      resolver: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(dnsBypass.ok).toBe(false);
  });

  it("extracts Schema.org JSON-LD product data and rejects live animal URLs", () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Biothane Waterproof Dog Collar",
            "description": "Heavy-duty brass hardware collar for working dogs.",
            "image": "https://cdn.example.com/collar.jpg",
            "sku": "BIO-01",
            "brand": { "name": "TrailPaws" },
            "offers": { "price": "34.95", "priceCurrency": "USD" }
          }
        </script>
      </head></html>
    `;

    const parsed = parseProductHtml(html, "https://store.example.com/collar");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.product.title).toBe("Biothane Waterproof Dog Collar");
      expect(parsed.product.priceCents).toBe(3495);
      expect(parsed.product.brandName).toBe("TrailPaws");
      expect(parsed.product.sku).toBe("BIO-01");
      expect(parsed.product.mediaUrl).toBe("https://cdn.example.com/collar.jpg");
    }

    const ogOnly = parseProductHtml(
      `<html><head>
        <meta property="og:title" content="Stainless Slow-Feed Bowl" />
        <meta property="product:price:amount" content="19.50" />
        <meta property="og:image" content="/images/bowl.png" />
      </head></html>`,
      "https://petgear.example/bowl",
    );
    expect(ogOnly.ok).toBe(true);
    if (ogOnly.ok) {
      expect(ogOnly.product.title).toBe("Stainless Slow-Feed Bowl");
      expect(ogOnly.product.priceCents).toBe(1950);
      expect(ogOnly.product.mediaUrl).toBe("https://petgear.example/images/bowl.png");
    }

    const rejected = parseProductHtml(
      `<html><head><title>AKC Puppy Available Now</title></head></html>`,
      "https://kennel.example/pup",
    );
    expect(rejected.ok).toBe(false);
  });

  it("normalizes Shopify storefront URLs and maps multi-variant products", () => {
    expect(normalizeShopifyProductsUrl("pawsgear.myshopify.com/collections/all")).toBe(
      "https://pawsgear.myshopify.com/products.json?limit=50",
    );

    const parsed = parseShopifyProductsJson(
      {
        products: [
          {
            title: "Tactical Braided Leash",
            handle: "tactical-leash",
            body_html: "<p>Brass clip <strong>6ft</strong> leash.</p>",
            product_type: "Leashes",
            vendor: "PackWorks",
            images: [{ src: "https://cdn.shopify.com/leash.jpg" }],
            variants: [
              { title: "6ft Coyote", sku: "LSH-6", price: "28.00", inventory_quantity: 12 },
              { title: "10ft Black", sku: "LSH-10", price: "34.00", inventory_quantity: 4 },
            ],
          },
        ],
      },
      "https://pawsgear.myshopify.com",
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.products).toHaveLength(1);
      expect(parsed.products[0].priceCents).toBe(2800);
      expect(parsed.products[0].variants).toHaveLength(2);
      expect(parsed.products[0].externalUrl).toBe(
        "https://pawsgear.myshopify.com/products/tactical-leash",
      );
    }
  });
});
