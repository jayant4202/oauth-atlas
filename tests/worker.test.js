// End-to-end tests of the Worker's fetch handler against a real SQLite database (D1 shim) with the
// real migrations and seed data.
import { describe, it, expect, beforeEach } from "vitest";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";
import { makeRepo } from "../src/db/repo.js";

let env, ctx, waits;
const BASE = "https://oauth-atlas.apps.jayantgoswami.com";
const call = async (path, init = {}) => {
  const res = await worker.fetch(new Request(BASE + path, init), env, ctx);
  await Promise.all(waits.splice(0));
  return res;
};

beforeEach(() => {
  env = { DB: makeD1(), VISITOR_HASH_KEY: "test-key" };
  waits = [];
  ctx = { waitUntil: (p) => waits.push(p) };
});

describe("TC-API: HTTP API and pages", () => {
  it("TC-API-01 serves the app shell for SPA routes with security headers and a trace id", async () => {
    for (const path of ["/", "/g/slack", "/new", "/about", "/licence", "/privacy", "/disclaimer"]) {
      const res = await call(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/text\/html/);
      const csp = res.headers.get("content-security-policy");
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe-inline");
      expect(res.headers.get("strict-transport-security")).toMatch(/max-age=63072000/);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-trace-id")).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it("TC-API-02 continues a caller's W3C trace", async () => {
    const res = await call("/api/health", { headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" } });
    expect(res.headers.get("x-trace-id")).toBe("0af7651916cd43dd8448eb211c80319c");
  });

  it("TC-API-03 lists the curated library", async () => {
    const res = await call("/api/guides");
    const { guides } = await res.json();
    expect(guides.length).toBe(9);
    expect(guides.map((g) => g.slug)).toEqual(expect.arrayContaining(["github", "google-gmail", "slack", "linkedin"]));
    expect(guides[0]).toHaveProperty("difficulty");
    expect(guides[0]).toHaveProperty("summary");
  });

  it("TC-API-04 returns a guide, 404s unknown apps, and rejects malformed slugs", async () => {
    const ok = await call("/api/guides/google-gmail");
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.guide.gate.type).toBe("security_assessment");
    expect(body.version).toBe(1);
    expect((await call("/api/guides/not-a-real-app")).status).toBe(404);
    expect((await call("/api/guides/..%2Fetc")).status).toBe(404);
  });

  it("TC-API-05 exports Markdown", async () => {
    const res = await call("/g/zoom.md");
    expect(res.headers.get("content-type")).toMatch(/text\/markdown/);
    expect(await res.text()).toMatch(/^# Zoom: OAuth app setup and approval/);
  });

  it("TC-API-06 generation is disabled cleanly when no model key is configured", async () => {
    expect((await (await call("/api/config")).json()).generation).toMatchObject({ enabled: false, reason: "not_configured" });
    const res = await call("/api/generate", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ query: "Airtable" }) });
    expect(res.status).toBe(503);
  });

  it("TC-API-07 generation rejects cross-site requests, bad content types and bad queries", async () => {
    env.ANTHROPIC_API_KEY = "test";
    const post = (body, headers = {}) => call("/api/generate", { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...headers }, body });
    expect((await post(JSON.stringify({ query: "Airtable" }), { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("query=x", { "content-type": "application/x-www-form-urlencoded" })).status).toBe(415);
    expect((await post("{not json")).status).toBe(400);
    expect((await post(JSON.stringify({ query: "<b>x</b>" }))).status).toBe(400);
    expect((await post("x".repeat(5000))).status).toBe(413);
  });

  it("TC-API-08 generation returns the cached library guide instead of spending a run", async () => {
    env.ANTHROPIC_API_KEY = "test";
    const res = await call("/api/generate", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ query: "Slack" }) });
    expect(await res.json()).toEqual({ cached: true, slug: "slack" });
  });

  it("TC-API-09 records feedback and every request in request_log (no raw IP)", async () => {
    const res = await call("/api/guides/github/feedback", { method: "POST", headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify({ kind: "outdated" }) });
    expect(res.status).toBe(201);
    const rows = env.DB.raw.prepare("SELECT * FROM request_log").all();
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain("203.0.113.7");
    expect(rows.at(-1)).toMatchObject({ route: "feedback", status: 201 });
    expect(env.DB.raw.prepare("SELECT kind FROM feedback").all()[0].kind).toBe("outdated");
  });

  it("TC-API-10 rate-limits API calls per visitor", async () => {
    env.API_REQUESTS_PER_VISITOR_PER_MINUTE = "3";
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await call("/api/health", { headers: { "cf-connecting-ip": "198.51.100.1" } })).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });

  it("TC-API-11 unknown paths 404 with JSON and security headers", async () => {
    const res = await call("/wp-admin");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });
});

describe("TC-DB: repository", () => {
  it("TC-DB-01 publishing a new version supersedes the old one and keeps history", async () => {
    const repo = makeRepo(env.DB);
    const cur = await repo.getGuide("notion");
    const g = { ...cur.guide, summary: "Updated summary", meta: { ...cur.guide.meta, origin: "generated" } };
    const pub = await repo.publishGuide(g, { origin: "generated" });
    expect(pub.version).toBe(2);
    const now = await repo.getGuide("notion");
    expect(now.guide.summary).toBe("Updated summary");
    expect(now.versions.map((v) => v.status)).toEqual(["published", "superseded"]);
    expect((await repo.getGuide("notion", 1)).guide.summary).not.toBe("Updated summary");
  });

  it("TC-DB-02 runs and steps persist; stored query text is PII-redacted", async () => {
    const repo = makeRepo(env.DB);
    const id = await repo.createRun({ traceId: "t".repeat(32), query: "acme.com for jane@acme.com", kind: "name", slug: "acme", visitorHash: "v", config: {} });
    await repo.addStep(id, 1, { agent: "researcher", phase: "research", status: "done", message: "ok", detail: { n: 1 } }, "s");
    await repo.finishRun(id, { status: "failed", errorCode: "x", errorMessage: "boom 10.0.0.1" });
    const run = await repo.getRun(id);
    expect(run.steps[0]).toMatchObject({ agent: "researcher", detail: { n: 1 } });
    expect(run.error_message).toBe("boom [ip]");
    expect(env.DB.raw.prepare("SELECT query_redacted FROM generation_runs").get().query_redacted).toBe("acme.com for [email]");
  });

  it("TC-DB-03 schema CHECK constraints reject invalid data", () => {
    expect(() => env.DB.raw.prepare("INSERT INTO feedback (id, guide_version_id, kind, created_at) VALUES ('f','gv_seed_github_1','spam','x')").run()).toThrow();
    expect(() => env.DB.raw.prepare("INSERT INTO run_steps (id, run_id, seq, agent, phase, status, message, created_at) VALUES ('s','nope',1,'a','b','done','m','x')").run()).toThrow(); // FK
  });

  it("TC-DB-04 retention purge removes expired counters and old logs", async () => {
    const repo = makeRepo(env.DB);
    env.DB.raw.prepare("INSERT INTO usage_counters (bucket, count, expires_at, updated_at) VALUES ('old', 1, '2000-01-01', 'x')").run();
    env.DB.raw.prepare("INSERT INTO request_log (id, trace_id, span_id, method, route, path, status, duration_ms, created_at) VALUES ('r','t','s','GET','x','/',200,1,'2000-01-01T00:00:00Z')").run();
    await repo.purge(30);
    expect(env.DB.raw.prepare("SELECT COUNT(*) n FROM usage_counters WHERE bucket='old'").get().n).toBe(0);
    expect(env.DB.raw.prepare("SELECT COUNT(*) n FROM request_log WHERE id='r'").get().n).toBe(0);
  });
});
