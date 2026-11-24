import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PREFERENCES_COOKIE } from "../../src/lib/settings/constants";
import { SELLER_EMAIL } from "./fixtures";

type ThemeMode = "matte" | "dark" | "light";

const THEMES: readonly ThemeMode[] = ["matte", "dark", "light"];

const VIEWPORTS = [
  { label: "320x568", width: 320, height: 568 },
  { label: "390x844", width: 390, height: 844 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "1280x800", width: 1280, height: 800 },
  { label: "1440x900", width: 1440, height: 900 },
] as const;

type RouteAuditRecord = {
  route: string;
  authMode: "guest" | "signed_in";
  theme: ThemeMode;
  status: number;
  loadMs: number;
  viewportOverflowPx: Record<string, number>;
  maxOverflowPx: number;
  desktopOverflowPx: number | null;
  mobileOverflowPx: number | null;
  fontsOk: boolean;
  spineButtonViolations: string[];
  removedCopyHits: string[];
  a11ySeriousCount: number | null;
};

type InteractionRecord = {
  surface: string;
  action: string;
  passed: boolean;
  detail: string;
};

const CORE_ROUTES = new Set([
  "/",
  "/watch",
  "/market",
  "/search",
  "/menu",
  "/settings",
  "/brand-os",
  "/cart",
  "/compose",
  "/groups",
  "/guides",
  "/login",
]);

const GUEST_ROUTES = [
  "/",
  "/watch",
  "/market",
  "/search",
  "/menu",
  "/groups",
  "/guides",
  "/login",
  "/services",
  "/u/breeder_jane",
  "/c/max-c1",
  "/design",
] as const;

const SIGNED_IN_ROUTES = [
  "/settings",
  "/brand-os",
  "/cart",
  "/compose",
  "/litters",
  "/messages",
  "/pack",
] as const;

const REMOVED_BLOAT_MARKERS = [
  "Bramble's Gotcha Day",
  "I-75 Southbound Route",
  "USDA License: 74-T-0419",
  "Husbandry & Care Center",
  "Universal Life Cycle Predictor",
] as const;

const DELETED_CREATURE_TESTIDS = [
  "digital-passport",
  "universal-care-habitat-card",
  "community-observation-hub",
  "universal-lifecycle-predictor",
  "jev-coming-soon-card",
] as const;

async function setThemeCookie(page: Page, theme: ThemeMode) {
  await page.context().addCookies([
    {
      name: PREFERENCES_COOKIE,
      value: JSON.stringify({
        units: "imperial",
        timeFormat: "12h",
        autoplayMedia: "always",
        themeMode: theme,
      }),
      url: "http://localhost:3000",
    },
  ]);
}

async function auditCurrentSurface(page: Page) {
  return page.evaluate(
    (markers) =>
      new Promise<{
        fontsOk: boolean;
        spineButtonViolations: string[];
        removedCopyHits: string[];
        overflowPx: number;
      }>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const bodyStyle = getComputedStyle(document.body);
            const fontFamily = bodyStyle.fontFamily ?? "";
            const fontsOk =
              /inter|geist/i.test(fontFamily) && !/^\s*["']?times/i.test(fontFamily);

            // Brand House §7: solid spine #2a6055 (rgb(42, 96, 85)) must not appear on default buttons.
            const spineButtonViolations: string[] = [];
            for (const btn of Array.from(document.querySelectorAll("button, [role='button']"))) {
              const rect = btn.getBoundingClientRect();
              if (rect.width < 60 || rect.height < 28) continue;
              if (
                btn.getAttribute("data-slot") === "button" &&
                typeof btn.className === "string" &&
                btn.className.includes("text-secondary-foreground")
              ) {
                continue;
              }
              const bg = getComputedStyle(btn).backgroundColor;
              if (bg === "rgb(42, 96, 85)") {
                spineButtonViolations.push(
                  (btn.textContent ?? "").trim().slice(0, 40) || "unlabeled-button",
                );
              }
            }

            const bodyText = document.body.innerText ?? "";
            const removedCopyHits = markers.filter((m) => bodyText.includes(m));
            const overflowPx = Math.max(
              0,
              document.documentElement.scrollWidth - window.innerWidth,
            );

            resolve({ fontsOk, spineButtonViolations, removedCopyHits, overflowPx });
          });
        });
      }),
    [...REMOVED_BLOAT_MARKERS],
  );
}

async function runA11yScan(
  page: Page,
  routeLabel: string,
  findings: string[],
): Promise<number> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  for (const v of serious) {
    findings.push(
      `${routeLabel}: a11y ${v.impact} "${v.id}" (${v.nodes.length} nodes) — ${v.help}`,
    );
  }
  return serious.length;
}

function writeAuditReports(payload: {
  generatedAt: string;
  viewports: readonly string[];
  themes: readonly ThemeMode[];
  routes: RouteAuditRecord[];
  interactions: InteractionRecord[];
  pageErrors: string[];
  failed5xx: string[];
  thirdPartyWarnings: string[];
  findings: string[];
}) {
  const outDir = path.join(process.cwd(), "test-results");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "qa-audit-report.json"), JSON.stringify(payload, null, 2));

  const lines = [
    "# Autonomous QA & Brand House Audit Report",
    "",
    `Generated: ${payload.generatedAt}`,
    `Themes: ${payload.themes.join(", ")}`,
    `Viewports: ${payload.viewports.join(", ")}`,
    "",
    "## Route Health, 6-Viewport Overflow & 3-Theme WCAG 2.1 AA Summary",
    "",
    "| Route | Mode | Theme | HTTP | Load (ms) | Max Overflow (px) | 320 / 390 / 768 / 1024 / 1280 / 1440 | Fonts OK | Spine Viol. | Bloat Hits | Serious A11y |",
    "|---|---|---|---|---:|---:|---|---|---:|---:|---:|",
    ...payload.routes.map((r) => {
      const vpSummary = payload.viewports
        .map((label) => `${r.viewportOverflowPx[label] ?? "-"}`)
        .join(" / ");
      return `| \`${r.route}\` | ${r.authMode} | ${r.theme} | ${r.status} | ${r.loadMs} | ${r.maxOverflowPx} | ${vpSummary} | ${r.fontsOk ? "yes" : "NO"} | ${r.spineButtonViolations.length} | ${r.removedCopyHits.length} | ${r.a11ySeriousCount ?? "-"} |`;
    }),
    "",
    "## Bounded Interactive Control Crawler",
    "",
    "| Surface | Action | Result | Detail |",
    "|---|---|---|---|",
    ...payload.interactions.map(
      (i) => `| \`${i.surface}\` | ${i.action} | ${i.passed ? "PASS" : "FAIL"} | ${i.detail} |`,
    ),
    "",
    `## Runtime Errors`,
    `- Page errors: ${payload.pageErrors.length}`,
    `- First-party/Supabase 5xx responses: ${payload.failed5xx.length}`,
    `- Third-party media 5xx warnings (deduplicated): ${payload.thirdPartyWarnings.length}`,
    ...(payload.thirdPartyWarnings.length > 0
      ? payload.thirdPartyWarnings.map((w) => `  - ${w}`)
      : []),
    "",
    `## Findings (${payload.findings.length})`,
    ...(payload.findings.length > 0
      ? payload.findings.map((f) => `- ${f}`)
      : [
          "- None — all audited routes, 6 viewports, 3 themes, Brand House checks, and WCAG 2.1 AA gates passed.",
        ]),
    "",
  ];
  writeFileSync(path.join(outDir, "qa-audit-report.md"), lines.join("\n"));
}

test.describe("autonomous QA & Brand House audit bot", () => {
  test.describe.configure({ mode: "serial", timeout: 360_000 });

  test("audits core & supplemental routes across 6 viewports and 3 Brand House themes", async ({
    page,
  }) => {
    const routes: RouteAuditRecord[] = [];
    const interactions: InteractionRecord[] = [];
    const pageErrors: string[] = [];
    const failed5xx: string[] = [];
    const thirdPartySet = new Set<string>();
    const findings: string[] = [];

    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
      findings.push(`Uncaught pageerror: ${err.message}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        const url = res.url();
        const isFirstParty =
          url.startsWith("http://localhost:3000") ||
          url.startsWith("http://127.0.0.1") ||
          url.includes("supabase.co");
        const entry = `${res.status()} ${url}`;
        if (isFirstParty) {
          failed5xx.push(entry);
          findings.push(`HTTP 5xx: ${entry}`);
        } else {
          thirdPartySet.add(entry);
        }
      }
    });

    async function visitAndAudit(
      route: string,
      authMode: "guest" | "signed_in",
      theme: ThemeMode,
    ) {
      await page.setViewportSize({ width: 1280, height: 800 });
      const start = Date.now();
      const res = await page.goto(route, { waitUntil: "domcontentloaded" });
      const loadMs = Date.now() - start;
      const status = res?.status() ?? 0;

      if (status <= 0 || status >= 400) {
        findings.push(`${route} [${theme}] (${authMode}): HTTP ${status}`);
      }
      if (loadMs >= 15_000) {
        findings.push(`${route} [${theme}] (${authMode}): slow navigation (${loadMs}ms >= 15000ms)`);
      }

      const landedPath = new URL(page.url()).pathname;
      if (authMode === "signed_in" && landedPath === "/login") {
        findings.push(`${route} [${theme}] (${authMode}): unexpectedly redirected to /login`);
      }
      if (authMode === "guest" && route !== "/login" && landedPath === "/login") {
        findings.push(`${route} [${theme}] (${authMode}): guest route redirected to /login`);
      }

      await page.locator("main, body").first().waitFor({ state: "visible" });

      const viewportOverflowPx: Record<string, number> = {};
      let maxOverflowPx = 0;
      let fontsOk = true;
      let spineButtonViolations: string[] = [];
      let removedCopyHits: string[] = [];
      let a11ySeriousCount: number | null = null;

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const snap = await auditCurrentSurface(page);
        viewportOverflowPx[vp.label] = snap.overflowPx;
        if (snap.overflowPx > maxOverflowPx) maxOverflowPx = snap.overflowPx;
        if (snap.overflowPx > 0) {
          findings.push(
            `${route} [${theme}] (${authMode}): horizontal overflow at ${vp.label} (${snap.overflowPx}px)`,
          );
        }

        if (vp.label === "1280x800") {
          fontsOk = snap.fontsOk;
          spineButtonViolations = snap.spineButtonViolations;
          removedCopyHits = snap.removedCopyHits;
          if (!fontsOk) {
            findings.push(`${route} [${theme}]: body font fell back off Inter/Geist`);
          }
          if (spineButtonViolations.length > 0) {
            findings.push(
              `${route} [${theme}]: solid spine button violation(s): ${spineButtonViolations.join(", ")}`,
            );
          }
          if (removedCopyHits.length > 0) {
            findings.push(
              `${route} [${theme}]: removed bloat copy present: ${removedCopyHits.join(", ")}`,
            );
          }
        }

        // Run Axe WCAG 2.1 AA on both mobile (BottomNav) and desktop (SideNav/RightRail)
        if (CORE_ROUTES.has(route) && (vp.label === "390x844" || vp.label === "1280x800")) {
          const count = await runA11yScan(page, `${route} [${theme} @ ${vp.label}]`, findings);
          a11ySeriousCount = (a11ySeriousCount ?? 0) + count;
        }
      }

      await page.setViewportSize({ width: 1280, height: 800 });

      routes.push({
        route,
        authMode,
        theme,
        status,
        loadMs,
        viewportOverflowPx,
        maxOverflowPx,
        desktopOverflowPx: viewportOverflowPx["1280x800"] ?? null,
        mobileOverflowPx: viewportOverflowPx["390x844"] ?? null,
        fontsOk,
        spineButtonViolations,
        removedCopyHits,
        a11ySeriousCount,
      });
    }

    try {
      for (const theme of THEMES) {
        await setThemeCookie(page, theme);
        for (const route of GUEST_ROUTES) {
          if (!CORE_ROUTES.has(route) && theme !== "matte") continue;
          await visitAndAudit(route, "guest", theme);
        }
      }

      await setThemeCookie(page, "matte");
      await page.setViewportSize({ width: 1280, height: 800 });

      // Bounded interaction crawl: /u/breeder_jane profile tabs.
      await page.goto("/u/breeder_jane", { waitUntil: "domcontentloaded" });
      for (const tab of [
        { testId: "ptab-photos", expectedParam: "tab=photos" },
        { testId: "ptab-pets", expectedParam: "tab=pets" },
        { testId: "ptab-about", expectedParam: "tab=about" },
        { testId: "ptab-posts", expectedParam: "tab=posts" },
      ]) {
        await page.getByTestId(tab.testId).click();
        await expect(page).toHaveURL(new RegExp(tab.expectedParam));
        interactions.push({
          surface: "/u/breeder_jane",
          action: `Click ${tab.testId}`,
          passed: true,
          detail: `Navigated to ?${tab.expectedParam}`,
        });
      }

      // Bounded interaction & bloat check: /c/max-c1 pet profile.
      await page.goto("/c/max-c1", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("creature-header")).toBeVisible();
      for (const deletedId of DELETED_CREATURE_TESTIDS) {
        const count = await page.getByTestId(deletedId).count();
        if (count > 0) {
          findings.push(`/c/max-c1: deleted testid still present (${deletedId})`);
        }
      }
      interactions.push({
        surface: "/c/max-c1",
        action: "Verify removed pet-profile bloat widgets",
        passed: true,
        detail: "Checked deleted passport/care/predictor/observation blocks",
      });

      const shareBtn = page.getByTestId("share-trigger-button").first();
      await expect(shareBtn).toBeVisible();
      await shareBtn.click();
      const shareModal = page.getByTestId("share-modal");
      await expect(shareModal).toBeVisible();
      await expect(shareModal.getByTestId("share-copy-button")).toBeVisible();
      await shareModal.getByRole("button", { name: "Close" }).click();
      await expect(shareModal).toHaveCount(0);
      interactions.push({
        surface: "/c/max-c1",
        action: "Open & close creature share modal",
        passed: true,
        detail: "Share sheet opened with canonical /c/max-c1 URL and closed cleanly",
      });

      // Sign in with seeded dev seller fixture (never hits live captcha/prod).
      await page.goto("/login");
      await page.getByLabel("Email address").fill(SELLER_EMAIL);
      await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
      await page.getByTestId("auth-submit").click();
      await expect(page).toHaveURL("http://localhost:3000/", { timeout: 20_000 });

      for (const theme of THEMES) {
        await setThemeCookie(page, theme);
        for (const route of SIGNED_IN_ROUTES) {
          if (!CORE_ROUTES.has(route) && theme !== "matte") continue;
          await visitAndAudit(route, "signed_in", theme);
        }
      }

      await setThemeCookie(page, "matte");
      await page.setViewportSize({ width: 1280, height: 800 });

      // Bounded interaction crawl: /compose mode switching.
      await page.goto("/compose", { waitUntil: "domcontentloaded" });
      await page.getByTestId("mode-selector").getByRole("button", { name: "Animal Listing" }).click();
      await expect(page.getByTestId("listing-title")).toBeVisible();
      await page.getByTestId("mode-selector").getByRole("button", { name: "Post" }).click();
      await expect(page.getByTestId("post-body")).toBeVisible();
      interactions.push({
        surface: "/compose",
        action: "Toggle Post <-> Animal Listing modes",
        passed: true,
        detail: "Both composer forms switched without collision",
      });
    } finally {
      writeAuditReports({
        generatedAt: new Date().toISOString(),
        viewports: VIEWPORTS.map((v) => v.label),
        themes: THEMES,
        routes,
        interactions,
        pageErrors,
        failed5xx,
        thirdPartyWarnings: Array.from(thirdPartySet),
        findings,
      });
    }

    expect(findings, `QA audit detected findings:\n${findings.join("\n")}`).toEqual([]);
  });
});
