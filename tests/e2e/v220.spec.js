// v2.2.0: one regression test for each problem the persona and attacker testing found (TESTING.md → Personas).
import { test, expect } from "@playwright/test";
import { jsonBody } from "./helpers.js";

const enabled = { generation: { enabled: true, reason: null, perVisitorPerDay: 1, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: false, timeoutMs: 15000 } };
const rows = (page) => page.locator(".row h2");
const steps = (page) => page.locator(".steps-head");

test.describe("search", () => {
  test("E2E-PS-01 finds a guide by another name, a product's address, spacing or a sentence", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("searchbox");
    for (const [typed, name] of [["gmail", "Google"], ["g mail", "Google"], ["Gmail API", "Google"], ["gmail.com", "Google"], ["https://mail.google.com/mail/u/0/", "Google"], ["git hub", "GitHub"], ["linked in", "LinkedIn"], ["Microsoft Teams", "Microsoft"], ["Microsoft Outlook", "Microsoft"], ["office 365", "Microsoft"], ["msft", "Microsoft"], ["I need gmail access for my app", "Google"], ["api.slack.com", "Slack"], ["you need Google to approve the app", "Google"]]) {
      await box.fill(typed);
      await expect(rows(page), typed).toHaveCount(1);
      await expect(rows(page), typed).toContainText(name);
    }
  });

  test("E2E-PS-02 a typing mistake or a sister product gets a suggestion, and a real miss doesn't", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("searchbox");
    for (const [typed, name] of [["gogle", "Google Workspace (Gmail)"], ["mircosoft", "Microsoft 365"], ["slak", "Slack"], ["zom", "Zoom"], ["Google Calendar", "Google Workspace (Gmail)"]]) {
      await box.fill(typed);
      await expect(page.locator(".near"), typed).toContainText(name);
    }
    for (const typed of ["airtable", "definitely-not-a-provider", "ノート", "c++"]) {
      await box.fill(typed);
      await expect(page.locator(".uncovered"), typed).toBeVisible();
      await expect(page.locator(".near"), typed).toHaveCount(0);
    }
  });
});

test.describe("addresses and versions", () => {
  test("E2E-PS-03 untidy addresses and other names open the guide", async ({ page }) => {
    for (const [from, to] of [["/g/Slack", "/g/slack"], ["/g/slack/", "/g/slack"], ["/g/gmail", "/g/google-gmail"], ["/new/", "/new"]]) {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to}$`));
      await expect(page.getByRole("heading", { level: 1 })).not.toContainText("No guide");
    }
  });

  test("E2E-PS-04 a version that doesn't exist opens the current one and says so", async ({ page }) => {
    await page.goto("/g/slack?version=99");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Slack");
    await expect(page.locator(".toast")).toContainText("That version doesn’t exist");
    await expect(page).toHaveURL(/\/g\/slack$/);
  });
});

test.describe("progress", () => {
  const withVersion = (page, version) => page.route("**/api/guides/slack*", async (r) => {
    const body = await (await r.fetch()).json();
    await r.fulfill(jsonBody({ ...body, version, versions: [{ version, status: "published", origin: "curated", created_at: "2026-12-20" }] }));
  });

  test("E2E-PS-05 a new version of the guide keeps the ticks", async ({ page }) => {
    await page.goto("/g/slack");
    await page.locator(".step .check").nth(0).check();
    await page.locator(".step .check").nth(1).check();
    await withVersion(page, 2);
    await page.reload();
    await expect(steps(page)).toContainText("2 of 6 steps done");
    await expect(steps(page)).toContainText("Carried over from version 1");
  });

  test("E2E-PS-06 two tabs don't wipe each other's ticks", async ({ page, context }) => {
    await page.goto("/g/slack");
    await expect(steps(page)).toContainText("0 of 6");
    const other = await context.newPage();
    await other.goto("/g/slack");
    await expect(steps(other)).toContainText("0 of 6");
    await page.locator(".step .check").nth(0).check();
    await other.locator(".step .check").nth(4).check();
    await expect(steps(other)).toContainText("2 of 6");
    await page.reload();
    await expect(steps(page)).toContainText("2 of 6");
  });

  test("E2E-PS-07 damaged saved progress doesn't stop the guide, and unsaved progress is admitted", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("progress:slack:v1", '{"a":1}');
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k.startsWith("progress:")) throw new Error("full"); return set.call(this, k, v); };
    });
    await page.goto("/g/slack");
    await expect(steps(page)).toContainText("0 of 6");
    await page.locator(".step .check").first().check();
    await expect(steps(page)).toContainText("isn’t saving it");
  });

  test("E2E-PS-16 with storage blocked, the page says so before anything is ticked", async ({ page }) => {
    await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("blocked"); }; });
    await page.goto("/g/slack");
    await expect(steps(page)).toContainText("isn’t saving it");
  });

  test("E2E-PS-08 progress can be cleared in one go", async ({ page }) => {
    await page.goto("/g/slack");
    await expect(page.getByRole("button", { name: "Clear progress" })).toBeHidden();
    await page.locator(".step .check").first().check();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Clear progress" }).click();
    await expect(steps(page)).toContainText("0 of 6");
  });
});

test.describe("bad connections", () => {
  test("E2E-PS-09 a Wi-Fi sign-in page in place of the data is explained, and Try again works", async ({ page }) => {
    let bad = true;
    const portal = (r) => (bad ? r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Accept the terms</h1>" }) : r.continue());
    await page.route("**/api/guides", portal);
    await page.route("**/api/guides/slack", portal);
    for (const [path, heading] of [["/", "How hard is your OAuth approval?"], ["/g/slack", "Slack"]]) {
      bad = true;
      await page.goto(path);
      await expect(page.locator("main")).toContainText("If you’re on public Wi-Fi", { timeout: 15_000 });
      bad = false;
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    }
  });

});

test.describe("slow settings and the human check", () => {
  test("E2E-PS-14 the library doesn't wait for the settings", async ({ page }) => {
    await page.route("**/api/config", () => {}); // never answers
    await page.goto("/?q=airtable");
    await expect(page.locator(".uncovered")).toContainText("Checking whether", { timeout: 5000 });
    await page.getByRole("searchbox").fill("");
    await expect(rows(page)).toHaveCount(9);
  });

  test("E2E-PS-15 Generate waits until the human check is passed", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody({ ...enabled, generation: { ...enabled.generation, turnstileSiteKey: "test-key" } })));
    // The page's CSP blocks the real address here, so the script is replaced before the page asks for it.
    await page.addInitScript(() => {
      window.turnstile = { render: (_, o) => { window.passCheck = o.callback; return "1"; }, getResponse: () => "token", reset() {} };
      const append = Element.prototype.append;
      Element.prototype.append = function (...kids) { const s = kids.find((k) => k.src?.includes("turnstile")); if (s) { setTimeout(() => s.onload()); return undefined; } return append.apply(this, kids); };
    });
    await page.goto("/new?q=Airtable");
    const button = page.getByRole("button", { name: "Generate guide" });
    await expect.poll(() => page.evaluate(() => typeof window.passCheck)).toBe("function");
    await expect(button).toBeDisabled();
    await page.evaluate(() => window.passCheck());
    await expect(button).toBeEnabled();
  });
});

test.describe("saved copies", () => {
  test.use({ serviceWorkers: "allow" });

  test("E2E-PS-10 opening a guide's Markdown never replaces the saved pages, and the first guide is readable offline", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "service worker and offline emulation: Chromium");
    await page.goto("/g/slack");
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/api/guides/slack")))).toBe(true);
    await page.goto("/g/slack.md");
    await context.setOffline(true);
    await page.goto("/g/slack");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Slack");
    await context.setOffline(false);
  });

  test("E2E-PS-17 a Wi-Fi sign-in page in place of the data brings up the saved guide, and never replaces it", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "service worker requests can be replaced in Chromium only");
    await page.goto("/g/slack");
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/api/guides/slack")))).toBe(true);
    let replaced = 0;
    await context.route("**/api/**", (r) => { replaced++; return r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Hotel Wi-Fi</h1>" }); });
    const answer = await page.evaluate(async () => { const r = await fetch("/api/guides/slack", { cache: "no-store" }); return { saved: r.headers.get("x-oa-offline"), slug: (await r.json()).slug }; });
    expect(replaced).toBeGreaterThan(0);
    expect(answer).toEqual({ saved: "1", slug: "slack" });
  });
});

test.describe("generation", () => {
  test("E2E-PS-11 a run that was left can be found again, and every failure has a way forward", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabled)));
    await page.addInitScript(() => { if (!localStorage.getItem("run:last")) localStorage.setItem("run:last", JSON.stringify({ id: "run_abc123", query: "airtable", at: Date.now() })); });
    await page.goto("/new");
    await expect(page.getByRole("link", { name: "See how it’s going" })).toHaveAttribute("href", "/runs/run_abc123");
    await page.route("**/api/generate", (r) => r.fulfill(jsonBody({ error: { code: "bad_query", message: "Use the app's name." } }, 400)));
    await page.getByLabel("Provider name or website").fill("x y");
    await page.getByRole("button", { name: "Generate guide" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The guide wasn’t finished");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.getByRole("button", { name: "Change the provider" }).click();
    await expect(page.getByLabel("Provider name or website")).toBeFocused();
  });
});

test.describe("keyboard and contrast", () => {
  test("E2E-PS-12 focus is never lost: first Tab, phone menu, section list, feedback and Back", async ({ page }, testInfo) => {
    test.skip(!["chromium", "firefox"].includes(testInfo.project.name), "keyboard flow on desktop");
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/");
    await expect(rows(page)).toHaveCount(9);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#nav a").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await rows(page).getByRole("link", { name: "LinkedIn" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#steps")).toBeVisible();
    const jump = page.getByLabel("Jump to a section");
    await jump.focus();
    await jump.selectOption("scopes");
    await expect(page.locator("#scopes")).toBeInViewport();
    await expect(jump).toBeFocused();
    await page.route("**/feedback", (r) => r.fulfill(jsonBody({ ok: true, queued: false }, 201)));
    await page.getByRole("button", { name: "Helpful" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".thanks")).toBeFocused();
    await page.goBack();
    await page.goBack();
    await expect(rows(page).getByRole("link", { name: "LinkedIn" })).toBeFocused();
  });

  test("E2E-PS-13 fields have a visible edge, also in high contrast, and dots agree with the word", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "one engine is enough");
    for (const forcedColors of ["none", "active"]) {
      await page.emulateMedia({ forcedColors });
      await page.goto("/");
      await expect(rows(page)).toHaveCount(9);
      for (const el of await page.locator("#q, .tools select").all()) expect(await el.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("1px");
    }
    const levels = await page.locator(".row .level").evaluateAll((els) => els.map((e) => `${e.querySelector(".v").textContent} ${e.querySelector(".pips").getAttribute("aria-label")}`));
    expect(new Set(levels)).toEqual(new Set(["Easy 1 of 4", "Moderate 2 of 4", "Hard 3 of 4", "Very hard 4 of 4"]));
  });
});
