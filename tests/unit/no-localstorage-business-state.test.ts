import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const SRC = join(ROOT, "src");

function walkTs(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walkTs(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

const STORAGE_RE = /\b(?:localStorage|sessionStorage)\b/;

/**
 * Device-local UI conveniences permitted to live in Web Storage (ADR 0006).
 * Cross-user, financial, breeder, or transport data is strictly forbidden here.
 */
const ALLOWED_UI_STORAGE = new Set([
  "src/components/privacy/AnalyticsConsent.tsx",
  "src/components/auth/LoginForm.tsx",
  "src/components/feed/UpdatesMomentsRail.tsx",
  "src/components/feed/ReelRealm.tsx",
]);

/**
 * Tracked migration debt queued for Phase 1 Postgres + RLS replacement.
 * The ratchet fails if a migrated file is left on this list after its
 * localStorage calls are deleted, ensuring debt shrinks monotonically.
 */
const TRACKED_MIGRATION_DEBT = new Set([
  "src/components/litters/LitterGrowthTracker.tsx",
  "src/components/orders/TransportDispatchTimeline.tsx",
]);

describe("ADR 0006 — Postgres-only business state ratchet", () => {
  const srcFiles = walkTs(SRC);
  const filesUsingStorage = srcFiles
    .filter((file) => STORAGE_RE.test(readFileSync(file, "utf8")))
    .map((file) => relative(ROOT, file).replaceAll("\\", "/"));

  it("blocks unauthorized localStorage or sessionStorage usage in src/", () => {
    const unauthorized = filesUsingStorage.filter(
      (file) => !ALLOWED_UI_STORAGE.has(file) && !TRACKED_MIGRATION_DEBT.has(file),
    );
    expect(unauthorized).toEqual([]);
  });

  it("forces removal of tracked debt entries once migrated to Postgres", () => {
    const present = new Set(filesUsingStorage);
    const staleAllowlistEntries = [
      ...[...ALLOWED_UI_STORAGE].filter((file) => !present.has(file)),
      ...[...TRACKED_MIGRATION_DEBT].filter((file) => !present.has(file)),
    ];
    expect(staleAllowlistEntries).toEqual([]);
  });
});
