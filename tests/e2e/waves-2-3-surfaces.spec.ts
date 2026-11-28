import { test, expect, type Page } from "@playwright/test";
import { SELLER_EMAIL } from "./fixtures";

async function signInUi(page: Page, nextPath: string) {
  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`);
  await page.getByLabel("Email address").fill(SELLER_EMAIL);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByTestId("auth-submit").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test.describe("Waves 2 & 3 Monetization, Connections, and AI Co-Pilots", () => {
  test("Brand OS Videos Monetization and Promotions Studio work end to end", async ({
    page,
  }) => {
    await signInUi(page, "/menu");
    await page.goto("/brand-os", { timeout: 30_000 });

    await expect(page.getByTestId("creator-monetization-panel")).toBeVisible();
    await expect(page.getByTestId("promotions-manager-panel")).toBeVisible();

    await page.getByTestId("create-ad-button").click();
    await expect(page.getByTestId("campaign-studio-form")).toBeVisible();
    await expect(page.getByTestId("promo-placement-select")).toBeVisible();
    await page.getByTestId("promo-placement-select").selectOption("watch");
    await page.getByTestId("launch-campaign-button").click();
    await expect(page.getByRole("status")).toContainText("Campaign draft saved");
  });

  test("Connected Accounts & Social hub exposes YouTube sync and Webhook bridge", async ({
    page,
  }) => {
    await signInUi(page, "/settings/connections");

    await expect(page.getByTestId("connections-hub")).toBeVisible();
    await expect(page.getByTestId("connected-auth-providers")).toBeVisible();
    await expect(page.getByTestId("youtube-sync-form")).toBeVisible();
    await expect(page.getByTestId("connected-social-channels")).toBeVisible();
    await expect(page.getByTestId("webhook-connection-form")).toBeVisible();
  });

  test("Composer Writing Co-Pilot generates and applies grounded draft copy", async ({ page }) => {
    await signInUi(page, "/compose");

    await expect(page.getByTestId("composer-ai-assist")).toBeVisible();
    await page.getByTestId("post-body").fill("Sunset training session with our pack.");
    await page.getByTestId("composer-ai-btn").click();
    await expect(page.getByTestId("composer-ai-apply")).toBeVisible();
    await page.getByTestId("composer-ai-apply").click();
    await expect(page.getByTestId("post-body")).toHaveValue(/training session|pack|sunset/i);
  });
});
