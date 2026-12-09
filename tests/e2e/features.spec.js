// User journeys: search, filter, sort, cards, guide navigation, progress, feedback, generation UI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { watch, jsonBody } from "./helpers.js";

test.describe("library", () => {
  test("E2E-FT-01 cards show the key facts and open the guide", async ({ page }) => {
    const w = watch(page);
    await page.goto("/");
    const cards = page.locator(".app-card");
    await expect(cards).toHaveCount(9);
    const gh = cards.filter({ hasText: "GitHub" });
    await expect(gh.locator(".badge")).toHaveText("Easy");
    await expect(gh.locator(".facts")).toContainText("Hands-on time");
    await expect(gh.locator(".facts")).toContainText("Approval wait");
    await expect(gh.locator(".facts")).toContainText("Self-serve");
    await gh.click();
    await expect(page).toHaveURL(/\/g\/github$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("GitHub");
    w.assertClean();
  });

  test("E2E-FT-02 search, difficulty filter (with counts) and sort update the grid and the URL", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "App name or website" }).fill("slack");
    await expect(page.locator(".app-card")).toHaveCount(1);
    await expect(page).toHaveURL(/\?q=slack/);
    await page.getByRole("searchbox", { name: "App name or website" }).fill("");
    await page.getByRole("button", { name: /^Very hard/ }).click();
    await expect(page.locator(".app-card")).toHaveCount(2);
    await expect(page.getByRole("button", { name: /^Very hard/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/level=very_hard/);
    await page.getByRole("button", { name: /^All/ }).click();
    await page.getByLabel("Sort guides").selectOption("easiest");
    await expect(page.locator(".app-card .badge").first()).toHaveText("Easy");
    await page.getByLabel("Sort guides").selectOption("hardest");
    await expect(page.locator(".app-card .badge").first()).toHaveText("Very hard");
    // State survives a reload (it lives in the URL).
    await page.reload();
    await expect(page.getByLabel("Sort guides")).toHaveValue("hardest");
  });

  test("E2E-FT-03 no match offers a clear next step", async ({ page }) => {
    await page.goto("/?q=definitely-not-a-provider");
    await expect(page.locator(".empty-card")).toContainText("No guide for “definitely-not-a-provider” yet");
    await expect(page.locator(".empty-card")).toContainText("Live generation is off");
  });

  test("E2E-FT-04 pressing / focuses search; submitting an exact name opens its guide", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"), "keyboard shortcut is for desktop");
    await page.goto("/");
    await expect(page.locator(".app-card").first()).toBeVisible();
    await page.locator("body").press("/");
    await expect(page.getByRole("searchbox", { name: "App name or website" })).toBeFocused();
    await page.keyboard.type("zoom.us");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/g\/zoom$/);
  });
});

test.describe("guide", () => {
  test("E2E-FT-05 step progress is saved in the browser", async ({ page }) => {
    await page.goto("/g/github");
    const first = page.locator(".step input[type=checkbox]").first();
    await first.check();
    await expect(page.locator(".progress-row")).toContainText(/^1 of \d+ steps done|1 of \d+ steps done/);
    await page.reload();
    await expect(page.locator(".step input[type=checkbox]").first()).toBeChecked();
  });

  test("E2E-FT-06 on-this-page links and evidence badges jump to their sections", async ({ page }) => {
    await page.goto("/g/zoom");
    await page.locator(".toc").getByRole("link", { name: "Evidence" }).click();
    await expect(page).toHaveURL(/#evidence$/);
    await expect(page.locator("#evidence")).toBeInViewport();
    const badge = page.locator(".step .ev-link").first();
    const target = (await badge.getAttribute("href")).slice(1);
    await badge.click();
    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
  });

  test("E2E-FT-07 feedback is recorded once and remembered", async ({ page }) => {
    await page.goto("/g/notion");
    await page.getByRole("button", { name: "Helpful" }).click();
    await expect(page.locator(".toast")).toContainText("feedback recorded");
    await page.reload();
    await expect(page.getByRole("button", { name: "Helpful" })).toBeDisabled();
  });

  test("E2E-FT-08 Markdown export works", async ({ request }) => {
    const res = await request.get("/g/github.md");
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toContain("text/markdown");
    expect(await res.text()).toContain("# GitHub");
  });
});

test.describe("generation (mocked API: no model calls)", () => {
  const enabledConfig = { appName: "OAuth Atlas", generation: { enabled: true, reason: null, perVisitorPerDay: 3, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: false, timeoutMs: 15000 }, build: { version: "1.4.0", commit: "dev" } };

  test("E2E-FT-09 live progress streams, then the published guide opens", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabledConfig)));
    const sse = [
      ["run", { run_id: "run_abc123def456", trace_id: "0".repeat(32), slug: "github" }],
      ["step", { seq: 1, agent: "orchestrator", phase: "plan", status: "done", message: "Planned run" }],
      ["step", { seq: 2, agent: "researcher", phase: "research", status: "started", message: "Researching" }],
      ["step", { seq: 3, agent: "researcher", phase: "research", status: "done", message: "Found 12 findings", duration_ms: 1200 }],
      ["done", { slug: "github", version: 1, run_id: "run_abc123def456" }],
    ].map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
    await page.route("**/api/generate", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", headers: { "x-run-id": "run_abc123def456" }, body: sse }));
    await page.goto("/new");
    await page.getByLabel("App name or website").fill("Acme");
    await page.getByRole("button", { name: "Research and write the guide" }).click();
    await expect(page).toHaveURL(/\/g\/github$/);
    await expect(page.locator(".toast")).toContainText("Guide published");
  });

  test("E2E-FT-10 provider failure explains itself and offers retry", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabledConfig)));
    const sse = `event: run\ndata: ${JSON.stringify({ run_id: "run_x1", trace_id: "1".repeat(32) })}\n\n` +
      `event: error\ndata: ${JSON.stringify({ code: "llm_overloaded", message: "The model provider is overloaded right now.", retryable: true, refunded: true, run_id: "run_x1" })}\n\n`;
    await page.route("**/api/generate", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: sse }));
    await page.goto("/new?q=Acme"); // a link only fills in the form (v1.4.0); the visitor starts the run
    await page.getByRole("button", { name: "Research and write the guide" }).click();
    await expect(page.locator(".run-status")).toContainText("overloaded");
    await expect(page.locator(".run-status")).toContainText("didn’t count toward your daily limit");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByRole("link", { name: "View run log" })).toHaveAttribute("href", "/runs/run_x1");
  });

  test("E2E-FT-11 generation disabled: the form explains why and can't submit", async ({ page }) => {
    await page.goto("/new");
    await expect(page.locator(".callout.warn")).toContainText(/switched off|isn’t configured/);
    await expect(page.getByRole("button", { name: "Research and write the guide" })).toBeDisabled();
  });
});

test.describe("cards, logos and footer (v1.3.0)", () => {
  test("E2E-FT-12 every card shows its provider logo, and cards in a row line up", async ({ page }, testInfo) => {
    const w = watch(page);
    await page.goto("/");
    const cards = page.locator(".app-card");
    await expect(cards).toHaveCount(9);
    const logos = page.locator(".app-card .logo-tile img");
    await expect(logos).toHaveCount(9);
    for (let i = 0; i < 9; i++) { // logos are lazy-loaded, so bring each into view first
      await logos.nth(i).scrollIntoViewIfNeeded();
      await expect.poll(() => logos.nth(i).evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    if (!testInfo.project.name.startsWith("mobile")) {
      // Same row → same height, and the facts block starts at the same offset in every card.
      const boxes = await cards.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), facts: Math.round(el.querySelector(".facts").getBoundingClientRect().top - r.top) }; }));
      const rows = Object.values(boxes.reduce((m, b) => ((m[b.top] ||= []).push(b), m), {}));
      expect(rows.length).toBeGreaterThan(1);
      const spread = (xs) => Math.max(...xs) - Math.min(...xs); // ≤ 1px allows sub-pixel rounding
      for (const row of rows) {
        expect(spread(row.map((b) => b.h)), JSON.stringify(row)).toBeLessThanOrEqual(1);
        expect(spread(row.map((b) => b.facts)), JSON.stringify(row)).toBeLessThanOrEqual(1);
      }
    }
    w.assertClean();
  });

  test("E2E-FT-13 'See more' opens the whole card in a dialog; Esc, the close button and the backdrop close it", async ({ page }, testInfo) => {
    await page.goto("/");
    const card = page.locator(".app-card").filter({ hasText: "Microsoft 365" });
    const more = card.getByRole("button", { name: /^See more/ });
    await expect(more).toBeVisible();
    const summary = await card.locator(".card-summary").textContent();
    await more.click();
    const dlg = page.getByRole("dialog", { name: /Microsoft 365/ });
    await expect(dlg).toBeVisible();
    await expect(dlg.locator(".dialog-summary")).toHaveText(summary);
    expect(await dlg.locator(".dialog-summary").evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1); // nothing cut off
    await expect(dlg).toContainText("Hands-on time");
    await expect(dlg.getByRole("link", { name: "View guide" })).toHaveAttribute("href", "/g/microsoft-365");
    if (!testInfo.project.name.startsWith("mobile")) {
      const results = await new AxeBuilder({ page }).include("#card-dialog").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => v.id)).toEqual([]);
    }
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#card-dialog")).toHaveCount(0);
    await more.click();
    await page.mouse.click(5, 5); // backdrop
    await expect(page.locator("#card-dialog")).toHaveCount(0);
    // View guide inside the dialog navigates and the dialog goes away.
    await more.click();
    await page.getByRole("dialog").getByRole("link", { name: "View guide" }).click();
    await expect(page).toHaveURL(/\/g\/microsoft-365$/);
    await expect(page.locator("#card-dialog")).toHaveCount(0);
    await expect(page.locator(".guide-head .logo-tile img")).toBeVisible();
  });

  test("E2E-FT-14 a logo that fails to load falls back to the monogram", async ({ page }) => {
    await page.route("**/logos/github.svg*", (r) => r.abort("failed"));
    await page.goto("/");
    const gh = page.locator(".app-card").filter({ hasText: "GitHub" });
    await expect(gh.locator(".mono")).toHaveText("G");
    await expect(gh.locator(".logo-tile")).toHaveCount(0);
  });

  test("E2E-FT-15 the footer shows only the disclosures and the version, which links to the release notes", async ({ page }) => {
    await page.goto("/about");
    const footer = page.locator("footer");
    await expect(footer).toContainText("AI-generated content.");
    await expect(footer).toContainText("No affiliation.");
    await expect(footer).toContainText("Privacy.");
    await expect(footer.getByRole("link")).toHaveCount(1);
    const v = footer.locator("#build");
    await expect(v).toHaveText(/^v\d+\.\d+\.\d+/);
    await expect(v).toHaveAttribute("href", /^https:\/\/.+VERSION-HISTORY\.md$/);
    await expect(v).toHaveAttribute("target", "_blank");
    await expect(v).toHaveAttribute("rel", /noopener/);
  });
});
