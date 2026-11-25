import { test, expect } from "@playwright/test";
import { SELLER_EMAIL } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(SELLER_EMAIL);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByTestId("auth-submit").click();
  await expect(page).toHaveURL("http://localhost:3000/", { timeout: 15_000 });
});

test("feed shows all 5 content types + creature awareness", async ({ page }) => {
  await expect(page.getByTestId("compose-cta")).toContainText("Share an animal update");
  await expect(page.getByTestId("updates-moments")).toBeVisible();
  await expect(page.getByTestId("create-moment")).toBeVisible();
  for (const t of ["post", "reel", "long_video", "listing", "promo"]) {
    await expect(page.getByTestId(`tile-${t}`).first()).toBeVisible();
    // Plain posts render FB-style with no type badge (punch list A2), and reels
    // no longer carry one either: §3.3 moved them to the Immersive register,
    // which sheds the shell the badge lived in. A full-bleed portrait video
    // with a right rail and a scrim says "reel" without a chip, which is what
    // the reel realm — the register's reference implementation — has always
    // done. The tile is still identified below, by its surface instead.
    if (t !== "post" && t !== "reel") {
      await expect(page.getByTestId(`content-type-${t}`).first()).toBeVisible();
    }
  }
  // What identifies a reel now that the badge is gone: the immersive surface.
  const reel = page.getByTestId("tile-reel").first();
  await expect(reel.getByTestId("reel-scrim")).toBeVisible();
  await expect(reel.getByTestId("reel-open")).toBeVisible();
  await expect(page.getByTestId("creature-name").first()).toBeVisible();
  await expect(page.getByTestId("listing-summary").first()).toBeVisible();
  await expect(page.getByTestId("product-summary").first()).toBeVisible();
});

test("each feed type opens its destination surface", async ({ page }) => {
  // Five destination routes × dev-mode first-compile exceeds the default 30s.
  test.setTimeout(120_000);
  const cases = [
    ["post", /\/post\//],
    ["reel", /\/watch\/reel\//],
    ["long_video", /\/watch\//],
    ["listing", /\/listing\//],
    ["promo", /\/shop\/product\//],
  ] as const;

  for (const [type, url] of cases) {
    await page.goto("/");
    // Posts read inline (A2/A17); the destination deep link is the timestamp.
    // Bind to SEEDED content, never `.first()` outright: marker rows are
    // created and soft-deleted by other spec files throughout the run, so a
    // plain first-match can vanish between the click and the navigation. The
    // demo seed rows carry no "E2E " marker and no spec deletes them.
    const stable = (testId: string) =>
      page.getByTestId(testId).filter({ hasNotText: "E2E " });
    if (type === "post") {
      await stable("tile-post").first().getByTestId("post-permalink").click();
    } else if (type === "reel") {
      // F6/A19: no CTA — tapping the reel media itself opens the realm.
      await stable("tile-reel").first().getByTestId("reel-open").click();
    } else {
      await stable(`tile-${type}`).first().getByTestId(`tile-destination-${type}`).click();
    }
    // Tolerant: first hit of each destination route pays dev-mode compile;
    // the URL only commits when the compiled response lands.
    await expect(page).toHaveURL(url, { timeout: 20_000 });
    // F4: the reel destination IS the swipe realm, not the generic shell.
    if (type === "reel") {
      await expect(page.getByTestId("reel-realm")).toBeVisible();
      continue;
    }
    await expect(page.getByTestId(`destination-${type}`)).toBeVisible();
    await expect(page.getByTestId("destination-heading")).toBeVisible();
    await expect(page.getByTestId(`content-type-${type}`)).toBeVisible();
    if (type === "listing") {
      await expect(page.getByTestId("listing-detail-summary")).toBeVisible();
    }
    if (type === "promo") {
      await expect(page.getByTestId("product-detail-summary")).toBeVisible();
    }
  }
});

test("Following / For-You query parameter updates the url", async ({ page }) => {
  await page.goto("/?tab=following");
  await expect(page).toHaveURL(/tab=following/);
  await page.goto("/?tab=for_you");
  await expect(page).toHaveURL(/tab=for_you/);
});

test("tiles render media images", async ({ page }) => {
  await expect(page.locator('[data-testid="tile-media"]').first()).toBeVisible();
});

test("For You ordering differs from Following", async ({ page }) => {
  const sequence = async () =>
    (await page.locator('[data-testid="feed-list"] > *').allInnerTexts()).join("|");
  await page.goto("/?tab=following");
  await page.waitForLoadState("networkidle");
  const following = await sequence();
  await page.goto("/?tab=for_you");
  await expect(page).toHaveURL(/tab=for_you/);
  await page.waitForLoadState("networkidle");
  const forYou = await sequence();
  expect(forYou).not.toEqual(following);
});
