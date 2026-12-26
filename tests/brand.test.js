// v1.3.0: provider logos (bundled, validated, served from this origin), consistent cards with a
// "See more" dialog, the developer/agentic background and the disclosures-only footer.
// Each test maps to an ID in docs/engineering/TESTING.md → Test case catalogue.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";
import { loadConfig, publicConfig } from "../src/config.js";
import { checkLogo, LOGO_MAX_BYTES } from "../scripts/logo-check.mjs";
import { LOGOS } from "../src/generated/logos.js";
import { ASSETS } from "../src/generated/assets.js";

const BASE = "https://oauth-atlas.apps.jayantgoswami.com";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = read("../public/app.js");
let env, ctx;
const call = (path, init = {}) => worker.fetch(new Request(BASE + path, init), env, ctx);
const fnFromApp = (name) => {
  const body = new RegExp(`const ${name} = \\(u\\) => \\(([\\s\\S]*?)\\);\\n`).exec(app)[1];
  return new Function("u", `return (${body});`);
};

beforeEach(() => {
  env = { DB: makeD1(), VISITOR_HASH_KEY: "test-key" };
  ctx = { waitUntil: () => {} };
});

describe("TC-LOGO: provider logos", () => {
  it("TC-LOGO-01 every curated guide has a bundled logo, and every bundled logo passes the safety check", () => {
    const slugs = readdirSync(new URL("../seed/guides/", import.meta.url)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
    for (const slug of slugs) expect(LOGOS[slug], slug).toMatch(new RegExp(`^/logos/${slug}\\.svg\\?v=[\\w-]{10}$`));
    for (const file of readdirSync(new URL("../public/logos/", import.meta.url)).filter((f) => f.endsWith(".svg"))) {
      expect(checkLogo(file, read(`../public/logos/${file}`)), file).toEqual([]);
    }
    expect(read("../public/logos/SOURCES.md")).toMatch(/\| github \|/); // provenance recorded
  });

  it("TC-LOGO-02 the build rejects unsafe or malformed logos", () => {
    const ok = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
    expect(checkLogo("acme.svg", ok)).toEqual([]);
    const bad = {
      script: '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>',
      handler: '<svg viewBox="0 0 1 1" onload="alert(1)"></svg>',
      external: '<svg viewBox="0 0 1 1"><use href="https://evil.example/x.svg#a"/></svg>',
      xlink: '<svg viewBox="0 0 1 1"><use xlink:href="javascript:alert(1)"/></svg>',
      cssurl: '<svg viewBox="0 0 1 1"><path fill="url(https://evil.example)"/></svg>',
      foreign: '<svg viewBox="0 0 1 1"><foreignObject/></svg>',
      image: '<svg viewBox="0 0 1 1"><image href="#x"/></svg>',
      noViewBox: '<svg width="10" height="10"></svg>',
      big: `<svg viewBox="0 0 1 1"><!--${"x".repeat(LOGO_MAX_BYTES)}--></svg>`,
    };
    for (const [why, body] of Object.entries(bad)) expect(checkLogo("acme.svg", body).length, why).toBeGreaterThan(0);
    expect(checkLogo("../etc.svg", ok).length).toBeGreaterThan(0);
    expect(checkLogo("Acme Logo.svg", ok).length).toBeGreaterThan(0);
  });

  it("TC-LOGO-03 the API returns each curated guide's hashed logo, served same-origin as immutable SVG", async () => {
    const { guides } = await (await call("/api/guides")).json();
    expect(guides.length).toBeGreaterThan(0);
    for (const g of guides) expect(g.logo).toBe(LOGOS[g.slug]);
    const res = await call(LOGOS.github);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    const detail = await (await call("/api/guides/slack")).json();
    expect(detail.logo).toBe(LOGOS.slack);
  });

  it("TC-LOGO-04 logos can be switched off (PROVIDER_LOGOS=false) and unknown providers get none", async () => {
    env.PROVIDER_LOGOS = "false";
    const { guides } = await (await call("/api/guides")).json();
    expect(guides.every((g) => g.logo === null)).toBe(true);
    expect(loadConfig({}).providerLogos).toBe(true);
  });

  it("TC-LOGO-05 the UI only renders logos from this site's bundled logo paths (regression guard for injected URLs)", () => {
    const safeLogo = fnFromApp("safeLogo");
    expect(safeLogo("/logos/github.svg?v=I5ZlboG2Wc")).toBe("/logos/github.svg?v=I5ZlboG2Wc");
    expect(safeLogo("/logos/github.svg")).toBe("/logos/github.svg");
    for (const bad of ["https://evil.example/x.svg", "//evil.example/logos/x.svg", "/logos/../api/x", "javascript:alert(1)", "data:image/svg+xml,<svg onload=alert(1)>", "/logos/x.svg?v=<script>", null, 42]) {
      expect(safeLogo(bad), String(bad)).toBeNull();
    }
    expect(app).toMatch(/img\.addEventListener\("error", \(\) => tile\.replaceWith\(monogram/); // broken logo → monogram
  });
});

describe("TC-UI: cards, dialog, background and footer", () => {
  it("TC-UI-08 cards: one stretched title link per card, a See more button outside it, and a modal dialog with the full card", () => {
    expect(app).toMatch(/h\("article", \{ class: "card app-card"/);
    expect(app).toMatch(/class: "card-link", href: `\/g\/\$\{g\.slug\}`/);
    expect(app).toMatch(/class: "see-more", hidden: true, "aria-haspopup": "dialog"/);
    expect(app).toMatch(/h\("dialog", \{ id: "card-dialog", class: "card-dialog", "aria-labelledby": "card-dialog-title" \}\)/);
    expect(app).toMatch(/dlg\.showModal\(\)/);
    expect(app).toMatch(/opener\.focus\(\)/); // focus returns to the button
    expect(app).toMatch(/getElementById\("card-dialog"\)\?\.close\(\); \/\/ a route change closes any open card/);
    const css = ASSETS["/styles.css"].body;
    expect(css).toMatch(/\.card-name \{[^}]*-webkit-line-clamp: 2/);
    expect(css).toMatch(/\.card-summary \{[^}]*-webkit-line-clamp: 3/);
  });

  it("TC-UI-09 the footer holds only the mandatory disclosures and the version link", () => {
    const html = ASSETS["/index.html"].body;
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)[0];
    for (const text of ["AI-generated content.", "No affiliation.", "trademarks of their owners", "Privacy.", "hashed visitor ID"]) expect(footer).toContain(text);
    expect([...footer.matchAll(/<a\s/g)].length).toBe(1);
    expect(footer).toMatch(/<a id="build"/);
  });

  it("TC-UI-10 the background is decorative, same-origin and safe, and is switched off for print and forced colours", () => {
    const svg = ASSETS["/bg-agents.svg"].body;
    expect(svg).not.toMatch(/<script|\son[a-z]+=|href="http|url\((?!#)/i);
    const css = ASSETS["/styles.css"].body;
    expect(css).toMatch(/body::before, body::after \{[^}]*pointer-events: none/);
    expect(css).toMatch(/url\("\/bg-agents\.svg"\)/);
    const hidden = [...css.matchAll(/body::before, body::after \{ display: none; \}/g)].length;
    expect(hidden).toBeGreaterThanOrEqual(2); // print + forced-colors
  });

  it("TC-CFG-05 release notes link is configurable, https only, and exposed to the browser", () => {
    expect(publicConfig(loadConfig({})).links.releaseNotes).toMatch(/^https:\/\/github\.com\/.+VERSION-HISTORY\.md$/);
    expect(loadConfig({ RELEASE_NOTES_URL: "https://example.com/notes" }).releaseNotesUrl).toBe("https://example.com/notes");
    expect(loadConfig({ RELEASE_NOTES_URL: "javascript:alert(1)" }).releaseNotesUrl).toMatch(/^https:\/\/github\.com/);
    expect(loadConfig({ RELEASE_NOTES_URL: "http://example.com" }).releaseNotesUrl).toMatch(/^https:\/\/github\.com/);
  });
});
