import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * §6 motion rules, as the parts that can be checked without a browser. The
 * rendered values — 180ms UI feedback on one curve, the 320ms morph, and the
 * reduced-motion override — are measured in tests/e2e/design-system.spec.ts and
 * tests/e2e/realm-morph.spec.ts, because a computed value is the only honest
 * proof of those.
 */
const css = readFileSync("src/app/globals.css", "utf8");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

const SUSPENSE_SKELETON_FILE = "src/components/ui/RouteSkeleton.tsx";
function isSuspenseSkeletonFile(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/");
  return normalized === SUSPENSE_SKELETON_FILE || normalized.endsWith("/loading.tsx");
}

describe("motion tokens are defined once", () => {
  it.each(["--duration-ui", "--duration-morph", "--ease-realm"])(
    "%s is declared exactly once",
    (token) => {
      // "One easing curve, defined once" is the rule a second declaration
      // breaks, and a second declaration is exactly how two curves got into
      // the app in the first place.
      const declarations = css.match(new RegExp(`${token}\\s*:`, "g")) ?? [];
      expect(declarations).toHaveLength(1);
    },
  );

  it("Tailwind's transition defaults read those tokens rather than repeating them", () => {
    expect(css).toMatch(/--default-transition-duration:\s*var\(--duration-ui\)/);
    expect(css).toMatch(/--default-transition-timing-function:\s*var\(--ease-realm\)/);
  });
});

describe("no entry animation on static mount", () => {
  /**
   * §6: "Entry animations only where content genuinely arrives (Suspense
   * reveals), never on static mount."
   *
   * Narrowed from zero to Suspense fallbacks only: `animate-pulse` is allowed
   * inside `src/components/ui/RouteSkeleton.tsx` and route `loading.tsx` files,
   * and remains forbidden everywhere else.
   */
  it("animate-* utilities appear only inside RouteSkeleton.tsx and loading.tsx fallbacks", () => {
    const offenders = tsxFiles("src").filter((file) => {
      if (isSuspenseSkeletonFile(file)) return false;
      return /\banimate-[a-z0-9-]+/.test(readFileSync(file, "utf8"));
    });
    expect(offenders).toEqual([]);
  });

  it("Suspense skeleton fallbacks only use animate-pulse", () => {
    const skeletonFiles = tsxFiles("src").filter(isSuspenseSkeletonFile);
    expect(skeletonFiles.length).toBeGreaterThanOrEqual(10);

    const nonPulseOffenders: string[] = [];
    for (const file of skeletonFiles) {
      const matches = readFileSync(file, "utf8").match(/\banimate-[a-z0-9-]+/g) ?? [];
      for (const match of matches) {
        if (match !== "animate-pulse") {
          nonPulseOffenders.push(`${file}:${match}`);
        }
      }
    }
    expect(nonPulseOffenders).toEqual([]);
  });
});
