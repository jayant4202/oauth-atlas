// v1.3.0: provider logos (bundled, validated, served from this origin), comparison rows,
// gates drawn from guide data and the disclosures-only footer (rows and gates replaced cards in v2.0.0).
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

describe("TC-UI: rows, gates and footer", () => {
  it("TC-UI-08 rows: one stretched title link per provider, with nothing hidden behind a dialog", () => {
    expect(app).toMatch(/h\("li", \{ class: "row"/);
    expect(app).toMatch(/h\("a", \{ href: `\/g\/\$\{g\.slug\}`, onfocus: prefetch \}, g\.name\)/);
    expect(app).not.toMatch(/"dialog"|See more/);
    const css = ASSETS["/styles.css"].body;
    expect(css).toMatch(/\.row a::after \{[^}]*position: absolute; inset: 0/);
    expect(css).not.toMatch(/line-clamp/);
  });

  it("TC-UI-09 the footer links the licence, privacy and disclaimer pages, which keep every disclosure", async () => {
    const footer = /<footer[\s\S]*?<\/footer>/.exec(ASSETS["/index.html"].body)[0];
    expect([...footer.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/licence", "/privacy", "/disclaimer", "/about"]);
    expect(footer).toContain("AI agents");
    for (const text of ["every claim is labelled with its evidence", "affiliated with or endorsed by any provider", "trademarks of their owners", "hashed visitor ID", "without cookies", "never stored"]) expect(app).toContain(text);
    // The licence page carries the LICENSE file word for word.
    const { readFileSync } = await import("node:fs");
    const licence = readFileSync("LICENSE", "utf8");
    for (const p of licence.split("\n\n").slice(2)) expect(app).toContain(JSON.stringify(p.trim().replace(/\n\s*/g, " ")));
  });

  it("TC-LIC-01 the project is proprietary everywhere it states a licence, as on the portfolio", async () => {
    const { readFileSync } = await import("node:fs");
    const licence = readFileSync("LICENSE", "utf8");
    expect(licence).toMatch(/^OAuth Atlas — Proprietary Software Licence\n\nCopyright \(c\) \d{4} Jayant Goswami\. All rights reserved\./);
    expect(JSON.parse(readFileSync("package.json", "utf8")).license).toBe("SEE LICENSE IN LICENSE");
    expect(readFileSync("README.md", "utf8")).toContain("**Proprietary, all rights reserved.**");
    for (const text of [licence, app]) expect(text).not.toMatch(/Permission is hereby granted|is open source/i);
  });

  it("TC-UI-10 every gate type in the guide schema has a drawing, a name and an explanation; the old background is gone", () => {
    for (const type of ["self_serve", "optional_review", "required_review", "security_assessment", "partner_approval"]) {
      expect(app, type).toMatch(new RegExp(`${type}: \\["[A-Z][^"]+", "[^"]{20,}"\\]`)); // words
      expect(app, type).toMatch(new RegExp(`${type}: \\[(post|booth)\\(`)); // drawing
    }
    expect(ASSETS["/bg-agents.svg"]).toBeUndefined();
  });

  it("TC-CFG-05 release notes link is configurable, https only, and exposed to the browser", () => {
    expect(publicConfig(loadConfig({})).links.releaseNotes).toMatch(/^https:\/\/github\.com\/.+VERSION-HISTORY\.md$/);
    expect(loadConfig({ RELEASE_NOTES_URL: "https://example.com/notes" }).releaseNotesUrl).toBe("https://example.com/notes");
    expect(loadConfig({ RELEASE_NOTES_URL: "javascript:alert(1)" }).releaseNotesUrl).toMatch(/^https:\/\/github\.com/);
    expect(loadConfig({ RELEASE_NOTES_URL: "http://example.com" }).releaseNotesUrl).toMatch(/^https:\/\/github\.com/);
  });
});
