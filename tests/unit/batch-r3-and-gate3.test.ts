import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");

describe("Batch R3 & Security Gate 3 — RED -> GREEN verification suite", () => {
  it("R3.1: geocodeUsLocation resolves US ZIP codes and city/state pairs offline deterministically", async () => {
    const mod = await import("@/lib/location/geocode");
    const zipResult = await mod.geocodeUsLocation({ postalCode: "43215" });
    expect(zipResult).not.toBeNull();
    expect(zipResult!.latitude).toBeGreaterThan(39);
    expect(zipResult!.latitude).toBeLessThan(41);
    expect(zipResult!.longitude).toBeGreaterThan(-84);
    expect(zipResult!.longitude).toBeLessThan(-82);

    const cityStateResult = await mod.geocodeUsLocation({ city: "Austin", stateCode: "tx" });
    expect(cityStateResult).not.toBeNull();
    expect(cityStateResult!.latitude).toBeGreaterThan(29);
    expect(cityStateResult!.longitude).toBeLessThan(-96);

    const invalid = await mod.geocodeUsLocation({ postalCode: "not-a-zip" });
    expect(invalid).toBeNull();
  });

  it("R3.1: PostgREST .or() sanitizer neutralizes filter-injection delimiters", async () => {
    const queries = await import("@/lib/search/queries");
    expect(typeof queries.escapePostgrestOrValue).toBe("function");
    const sanitized = queries.escapePostgrestOrValue('foo%,display_name.eq.admin,id.neq."1")(');
    expect(sanitized).not.toContain(",");
    expect(sanitized).not.toContain("(");
    expect(sanitized).not.toContain(")");
    expect(sanitized).not.toContain('"');
  });

  it("R3.1: Shopify SKU fallback & per-seller Market deduplication keep distinct sellers visible", async () => {
    const shopify = await import("@/lib/brands/shopify-importer");
    const parsed = shopify.parseShopifyProductsJson(
      {
        products: [
          {
            id: 9001,
            title: "Biodegradable Waste Bags",
            handle: "biodegradable-waste-bags",
            body_html: "<p>Compostable bags.</p>",
            variants: [{ id: 1, title: "Default Title", price: "14.99", sku: "" }],
            images: [],
          },
        ],
      },
      "https://examplepetstore.com",
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.products).toHaveLength(1);
      expect(parsed.products[0]!.sku).toBe("shopify:biodegradable-waste-bags");
    }

    const dedup = await import("@/lib/shop/dedup");
    const result = dedup.deduplicateShopProducts([
      {
        id: "prod-a",
        title: "Training Treats",
        brand: { id: "brand-1", name: "Brand One", slug: "brand-one" },
        sellerUsername: "seller1",
        externalSku: "TREATS-1",
      },
      {
        id: "prod-b",
        title: "Training Treats",
        brand: { id: "brand-2", name: "Brand Two", slug: "brand-two" },
        sellerUsername: "seller2",
        externalSku: "TREATS-1",
      },
      {
        id: "prod-a-dup",
        title: "Training Treats",
        brand: { id: "brand-1", name: "Brand One", slug: "brand-one" },
        sellerUsername: "seller1",
        externalSku: "TREATS-1",
      },
    ]);
    expect(result.map((item) => item.id)).toEqual(["prod-a", "prod-b"]);
  });

  it("R3.3: hasHeifMagicBytes verifies real ISO-BMFF ftyp brands and rejects zero-byte shells", async () => {
    const upload = await import("@/lib/media/upload");
    expect(typeof upload.hasHeifMagicBytes).toBe("function");

    const zeroShell = new Uint8Array(64);
    expect(upload.hasHeifMagicBytes(zeroShell)).toBe(false);

    const heicHeader = new Uint8Array(24);
    // bytes 4..11: "ftypheic"
    heicHeader.set([0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 4);
    expect(upload.hasHeifMagicBytes(heicHeader)).toBe(true);
  });

  it("Gate 3 (SEC-L01): publishes RFC 9116 security.txt and /security Trust Center", () => {
    const secTxtPath = join(ROOT, "public/.well-known/security.txt");
    expect(existsSync(secTxtPath)).toBe(true);
    const secTxt = readFileSync(secTxtPath, "utf8");
    expect(secTxt).toContain("Contact: mailto:security@scrlpets.com");
    expect(secTxt).toContain("Expires:");
    expect(secTxt).toContain("Canonical: https://scrlpets.com/.well-known/security.txt");
    expect(secTxt).toContain("Policy: https://scrlpets.com/security");
    expect(existsSync(join(ROOT, "src/app/security/page.tsx"))).toBe(true);
  });

  it("Gate 3 (SEC-H08): CI workflows are SHA-pinned with read permissions, CODEOWNERS & dependabot exist, and allowBackup=false", () => {
    expect(existsSync(join(ROOT, ".github/CODEOWNERS"))).toBe(true);
    expect(existsSync(join(ROOT, ".github/dependabot.yml"))).toBe(true);

    for (const wfPath of [".github/workflows/web-ci.yml", ".github/workflows/mobile-release.yml"]) {
      const content = readFileSync(join(ROOT, wfPath), "utf8");
      expect(content).toContain("permissions:");
      expect(content).toContain("contents: read");
      expect(content).not.toMatch(/\bnpm\s+install\b/);
      const usesLines = [...content.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
      expect(usesLines.length).toBeGreaterThan(0);
      for (const ref of usesLines) {
        expect(ref).toMatch(/@[0-9a-f]{40}$/);
      }
    }

    const manifest = readFileSync(join(ROOT, "android/app/src/main/AndroidManifest.xml"), "utf8");
    expect(manifest).toContain('android:allowBackup="false"');
  });

  it("Gate 3 (SEC-H08): internal ops docs/seed scripts removed from public repo and raw project refs scrubbed", () => {
    const removedPaths = [
      "docs/mfa-lost-device-runbook.md",
      "docs/fee-model-decisions.md",
      "docs/domain-flip-runbook.md",
      "docs/superpowers",
      "scripts/seed-catalog.mjs",
      "scripts/seed-danu-expansion.mjs",
      "scripts/seed-feed.mjs",
      "scripts/seed-litter.mjs",
      "scripts/seed-multi-species-showcase.mjs",
      "scripts/seed-services.mjs",
    ];
    for (const rel of removedPaths) {
      expect(existsSync(join(ROOT, rel))).toBe(false);
    }

    const sensitiveTokens = [
      ["qygdix", "vmxrez", "havvnkgc"].join(""),
      ["irpayab", "loogarx", "wtjmrf"].join(""),
      ["scrlpets-v2-", "supabase-token"].join(""),
    ];
    const trackedFiles = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" })
      .trim()
      .split("\n")
      .filter(Boolean);
    for (const rel of trackedFiles) {
      if (rel === "tests/unit/batch-r3-and-gate3.test.ts") continue;
      const body = readFileSync(join(ROOT, rel), "utf8");
      for (const tok of sensitiveTokens) {
        expect(body, `Sensitive token leaked in ${rel}`).not.toContain(tok);
      }
    }
  });
});
