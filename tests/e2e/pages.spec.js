// Every page in every browser project (Chromium, Firefox, WebKit, Android and iPhone sizes): renders,
// no console errors or CSP violations, no horizontal overflow, and no serious/critical axe violations.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { ROUTES, watch, noHorizontalOverflow } from "./helpers.js";

for (const path of ROUTES) {
  test(`E2E-PG-01 ${path} renders cleanly`, async ({ page }) => {
    const w = watch(page);
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.locator("main .boot")).toHaveCount(0); // app.js took over
    await noHorizontalOverflow(page);
    w.assertClean();
  });

  test(`E2E-A11Y-01 ${path} has no serious or critical accessibility violations`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"), "desktop projects cover axe; mobile covers layout");
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const bad = results.violations.filter((v) => ["serious", "critical"].includes(v.impact));
    expect(bad.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
  });
}

test("E2E-PG-02 unknown pages show a helpful 404 view", async ({ page }) => {
  const res = await page.goto("/g/zz-not-a-real-provider");
  expect(res.status()).toBe(200); // SPA shell; the view explains
  await expect(page.getByRole("heading", { name: "No guide for this app yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the library" })).toBeVisible();
});

test("E2E-PG-03 the footer shows the build version", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("#build")).toHaveText(/^v\d+\.\d+\.\d+/);
});
