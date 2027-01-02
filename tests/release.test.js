// v1.2.0: build identity, browser error reporting, storage-failure handling, production-only CSP
// directives, offline fallback page and front-end hardening. Each test maps to an ID in docs/engineering/TESTING.md → Part 2.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";
import { loadConfig, publicConfig } from "../src/config.js";
import { securityHeaders } from "../src/lib/http.js";
import { BUILD } from "../src/generated/build.js";
import { ASSETS } from "../src/generated/assets.js";

const BASE = "https://oauth-atlas.apps.jayantgoswami.com";
let env, ctx, waits;
const call = async (path, init = {}) => {
  const res = await worker.fetch(new Request(BASE + path, init), env, ctx);
  await Promise.all(waits.splice(0));
  return res;
};
const post = (path, body, headers = {}) => call(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

beforeEach(() => {
  env = { DB: makeD1(), VISITOR_HASH_KEY: "test-key" };
  waits = [];
  ctx = { waitUntil: (p) => waits.push(p) };
});

describe("TC-REL: release identity", () => {
  it("TC-REL-01 /api/health and /api/config report the build version and commit", async () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(BUILD.version).toBe(pkg.version);
    expect(BUILD.commit).toMatch(/^([0-9a-f]{7,40}|dev)$/);
    const health = await (await call("/api/health")).json();
    expect(health).toMatchObject({ ok: true, version: pkg.version, commit: BUILD.commit });
    const cfg = await (await call("/api/config")).json();
    expect(cfg.build.version).toBe(pkg.version);
    expect(cfg.client).toEqual({ errorReporting: true, timeoutMs: 15000 });
  });
});

describe("TC-ERR: browser error reporting (/api/client-error)", () => {
  it("TC-ERR-03 accepts a well-formed report, logs it redacted, and returns 204", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await post("/api/client-error", { kind: "api", message: "GET /api/guides failed for jane.doe@example.com", code: "server", status: 500, path: "/g/slack?x=1", trace: "0af7651916cd43dd8448eb211c80319c" });
    expect(res.status).toBe(204);
    const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('"client_error"'));
    warn.mockRestore();
    expect(line).toBeTruthy();
    const rec = JSON.parse(line);
    expect(rec).toMatchObject({ kind: "api", code: "server", status: 500, path: "/g/slack", client_trace: "0af7651916cd43dd8448eb211c80319c" });
    expect(rec.message).not.toContain("jane.doe@example.com");
  });

  it("TC-ERR-04 rejects bad kinds, wrong content types, oversized bodies and cross-site posts", async () => {
    expect((await post("/api/client-error", { kind: "<script>" })).status).toBe(400);
    expect((await post("/api/client-error", "x", { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("/api/client-error", { kind: "error", message: "x".repeat(5000) })).status).toBe(413);
    expect((await post("/api/client-error", { kind: "error" }, { origin: "https://evil.example" })).status).toBe(403);
    const r = await call("/api/client-error");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  it("TC-ERR-05 field validation drops malformed values instead of logging them", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await post("/api/client-error", { kind: "error", code: "DROP TABLE", status: 9999, path: "javascript:alert(1)", trace: "nothex", message: "line1\nline2\u0000" });
    const rec = JSON.parse(warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes('"client_error"')));
    warn.mockRestore();
    expect(rec.code).toBeNull();
    expect(rec.status).toBeNull();
    expect(rec.path).toBeNull();
    expect(rec.client_trace).toBeNull();
    expect(rec.message).not.toMatch(/[\u0000-\u001f]/);
  });

  it("TC-ERR-06 reporting can be switched off by configuration", async () => {
    env.CLIENT_ERROR_REPORTING = "false";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await post("/api/client-error", { kind: "error", message: "x" })).status).toBe(204);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('"client_error"'))).toBe(false);
    warn.mockRestore();
  });
});

describe("TC-ERR: storage failures", () => {
  it("TC-ERR-07 a database failure returns 503 storage_unavailable with Retry-After and a trace reference, not 500", async () => {
    const boom = () => { throw new Error("D1_ERROR: Network connection lost."); };
    env.DB = { prepare: boom, batch: boom };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("/api/guides/slack");
    vi.restoreAllMocks();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("5");
    const body = await res.json();
    expect(body.error.code).toBe("storage_unavailable");
    expect(body.error.message).toContain(res.headers.get("x-trace-id"));
    expect(body.error.message).not.toMatch(/D1_ERROR|Network connection/); // internals stay in logs
  });

  it("TC-ERR-08 the app shell still loads when the database is down", async () => {
    const boom = () => { throw new Error("D1_ERROR: unavailable"); };
    env.DB = { prepare: boom, batch: boom };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await call("/");
    vi.restoreAllMocks();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
  });

  it("TC-ERR-09 other unexpected errors stay 500 internal with a reference", async () => {
    env.DB = { prepare: () => { throw new TypeError("cannot read properties of undefined"); }, batch: () => {} };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("/api/guides/slack");
    vi.restoreAllMocks();
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("internal");
  });
});

describe("TC-SEC: release security checks", () => {
  it("TC-SEC-01 production CSP upgrades insecure requests; local/test environments don't (WebKit + http://localhost)", async () => {
    expect(securityHeaders()["Content-Security-Policy"]).toContain("upgrade-insecure-requests");
    expect(securityHeaders({ upgradeInsecure: false })["Content-Security-Policy"]).not.toContain("upgrade-insecure-requests");

    env.ENVIRONMENT = "production";
    expect((await call("/")).headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
    env.ENVIRONMENT = "test";
    expect((await call("/")).headers.get("content-security-policy")).not.toContain("upgrade-insecure-requests");
  });

  it("TC-SEC-06 CSP allows the Cloudflare Web Analytics beacon only when WEB_ANALYTICS is on", () => {
    const off = securityHeaders()["Content-Security-Policy"];
    expect(off).not.toContain("cloudflareinsights.com");
    const on = securityHeaders({ webAnalytics: true })["Content-Security-Policy"];
    expect(on).toMatch(/script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
    expect(on).toMatch(/connect-src 'self' https:\/\/cloudflareinsights\.com;/);
    expect(on).not.toMatch(/unsafe-inline|unsafe-eval/);
  });

  it("TC-SEC-02 public config exposes no secret values even when secrets are set", () => {
    const cfg = loadConfig({ ANTHROPIC_API_KEY: "sk-ant-api03-secret", TURNSTILE_SECRET: "ts-secret", VISITOR_HASH_KEY: "hk-secret" });
    const out = JSON.stringify(publicConfig(cfg));
    expect(out).not.toMatch(/sk-ant|ts-secret|hk-secret/);
  });

  it("TC-SEC-03 the offline fallback page has no scripts, inline styles or event handlers (CSP-safe)", () => {
    const sw = ASSETS["/sw.js"].body;
    const page = /const OFFLINE_HTML = `([\s\S]*?)`;/.exec(sw)?.[1];
    expect(page).toBeTruthy();
    expect(page).not.toMatch(/<script|<style|style=|\son[a-z]+=/i);
  });

  it("TC-SEC-04 index.html has a <noscript> fallback, preloads the hashed module and has no inline script", () => {
    const html = ASSETS["/index.html"].body;
    expect(html).toContain("<noscript>");
    expect(html).toMatch(/rel="modulepreload" href="\/app\.js\?v=[\w-]{10}"/);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+="/i);
  });

  it("TC-SEC-05 external links opened by the UI use rel=noopener noreferrer, and only https/same-site hrefs are allowed", () => {
    const src = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
    for (const m of src.matchAll(/target: "_blank"[^}]*\}/g)) expect(m[0]).toMatch(/rel: "noopener/);
    expect(src).toMatch(/u\.protocol === "https:"/);
  });
});

describe("TC-UI: front-end resilience (static checks)", () => {
  it("TC-UI-05 every view renders through a render-scoped show(), so a superseded view can't overwrite a newer one", () => {
    const src = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
    for (const fn of ["viewHome(show)", "viewGuide(slug, show)", "viewNew(show)", "viewRun(id, show)", "viewAbout(show)"]) expect(src).toContain(`function ${fn}`);
    expect(src).toMatch(/if \(current\(\)\) showNow/);
  });

  it("TC-UI-06 every network call in the UI has a timeout", () => {
    const src = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
    const fetches = [...src.matchAll(/\bfetch\(/g)].length;
    const guarded = [...src.matchAll(/signal: (?:ctrl\.signal|AbortSignal\.timeout\()|keepalive: true/g)].length;
    expect(guarded).toBeGreaterThanOrEqual(fetches);
  });
});

describe("TC-UI: link safety (regression for OA-15)", () => {
  it("TC-UI-07 safeHref allows in-page anchors, same-site paths and https only", async () => {
    const src = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
    const body = /function safeHref\(v\) \{([\s\S]*?)\n\}/.exec(src)[1];
    const safeHref = new Function("v", body);
    expect(safeHref("#evidence")).toBe("#evidence");
    expect(safeHref("#claim-c1")).toBe("#claim-c1");
    expect(safeHref("/g/github")).toBe("/g/github");
    expect(safeHref("https://example.com/x")).toBe("https://example.com/x");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "http://example.com", "//evil.example", "#<script>", "vbscript:x"]) expect(safeHref(bad), bad).toBeNull();
  });
});
