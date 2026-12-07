import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runPipeline, groundDossier, enforceEvidence, applyClaimUpdates, extractJsonBlock } from "../src/agents/orchestrator.js";
import { loadConfig } from "../src/config.js";
import { validateGuide } from "../src/lib/guide-schema.js";

const cfg = loadConfig({ USE_SERVER_FALLBACKS: "false", CHECKER_MAX_REVISIONS: "1", PROBE_MAX_TARGETS: "6" });
const seed = JSON.parse(readFileSync(fileURLToPath(new URL("../seed/guides/notion.json", import.meta.url)), "utf8"));

const DOSSIER = {
  app: { name: "Acme CRM", website: "https://acme-crm.example-provider.com", category: "CRM" },
  developer_portal_url: "https://developers.acme-crm.example-provider.com/apps",
  docs_url: "https://developers.acme-crm.example-provider.com/oauth",
  auth_hosts: ["auth.acme-crm.example-provider.com"],
  authorize_urls: [],
  findings: [
    { id: "f1", topic: "registration", fact: "Apps are created in the developer portal.", url: "https://developers.acme-crm.example-provider.com/oauth", quote: "Create an app in the portal", source_kind: "official" },
    { id: "f2", topic: "review", fact: "Marketplace listing requires review.", url: "https://developers.acme-crm.example-provider.com/marketplace", quote: "All listings are reviewed", source_kind: "official" },
    { id: "f3", topic: "timeline", fact: "Forum users report two-week reviews.", url: "https://community.acme-crm.example-provider.com/t/1", quote: "took two weeks", source_kind: "community" },
  ],
  open_questions: ["No published review SLA."],
};

function draftGuide({ bad = false } = {}) {
  return {
    app: { name: "Acme CRM", website: "https://acme-crm.example-provider.com", category: "CRM", developer_portal_url: "https://developers.acme-crm.example-provider.com/apps", docs_url: null },
    summary: "Self-serve OAuth; listing is reviewed.",
    difficulty: { level: "easy", score: 2, rationale: "No review to connect." },
    time: { hands_on: { min_hours: 1, max_hours: 2, note: "n" }, approval_wait: { min_days: 0, max_days: 0, note: "n" }, total_to_production: "Same day" },
    gate: { type: "optional_review", description: "Only listing is reviewed.", needed_when: "Listing" },
    managed_option: { available: "unknown", note: "n" },
    phases: [{ id: "build", name: "Build", goal: "g", steps: [
      { id: "s1", title: "Create app", detail: "In the portal.", owner: "you", effort: "10 min", url: "https://developers.acme-crm.example-provider.com/apps", claim_ids: ["c1"] },
      { id: "s2", title: "Read the blog", detail: "x", owner: "agent", effort: "1 min", url: "https://evil.example.net/phish", claim_ids: [] },
    ] }],
    requirements: [], scopes: { notes: "n", tiers: [] }, nuances: [], blockers: [],
    agent_assist: { can_do: ["a"], you_must: ["b"], drafts: [] },
    claims: [
      { id: "c1", text: "Apps are created in the portal.", status: "sourced", source_ids: ["s1"], note: "" },
      { id: "c2", text: "Discovery doc exists.", status: "tested", source_ids: ["p1"], note: "" },
      { id: "c3", text: "Reviews take 2 weeks.", status: bad ? "tested" : "sourced", source_ids: ["s3"], note: "" },
      { id: "c4", text: "Invented fact.", status: "sourced", source_ids: ["s9"], note: "" },
    ],
    sources: [
      { id: "s1", url: "https://developers.acme-crm.example-provider.com/oauth", title: "Docs", kind: "official", retrieved_at: "2026-12-08" },
      { id: "s3", url: "https://community.acme-crm.example-provider.com/t/1", title: "Forum", kind: "community", retrieved_at: "2026-12-08" },
      { id: "s9", url: "https://made-up.example.net/page", title: "Hallucinated", kind: "official", retrieved_at: "2026-12-08" },
      { id: "p1", url: "https://auth.acme-crm.example-provider.com/.well-known/openid-configuration", title: "probe", kind: "probe", retrieved_at: "2026-12-08" },
    ],
  };
}

/** Fake Anthropic client: routes by system prompt to scripted researcher/writer/checker turns. */
function fakeClient(script) {
  const calls = [];
  const respond = async (params) => {
    const who = params.system.includes("Researcher agent") ? "researcher" : params.system.includes("Writer agent") ? "writer" : "checker";
    calls.push({ who, params });
    const n = calls.filter((c) => c.who === who).length;
    return script[who](n, params);
  };
  const stream = (params) => ({ finalMessage: () => respond(params) });
  return { calls, messages: { stream }, beta: { messages: { stream } } };
}
const text = (t, extra = []) => ({ stop_reason: "end_turn", content: [...extra, { type: "text", text: t }], usage: { input_tokens: 100, output_tokens: 50 } });

const fetchImpl = async (url) => {
  if (url.includes("/.well-known/openid-configuration")) return new Response(JSON.stringify({ authorization_endpoint: "https://auth.acme-crm.example-provider.com/authorize", token_endpoint: "https://auth.acme-crm.example-provider.com/token" }), { status: 200 });
  if (url.includes("/authorize")) return new Response('{"error":"invalid_client"}', { status: 400 });
  return new Response("ok", { status: 200 });
};

describe("TC-ORC: orchestrator & maker–checker", () => {
  it("TC-ORC-01 extractJsonBlock takes the last fenced JSON block", () => {
    expect(extractJsonBlock('notes ```json {"a":1}``` more ```json {"b":2}```')).toEqual({ b: 2 });
    expect(extractJsonBlock("no json here")).toBeNull();
  });

  it("TC-ORC-02 groundDossier marks only retrieved URLs as grounded and drops unsafe URLs", () => {
    const d = groundDossier({ ...DOSSIER, findings: [...DOSSIER.findings, { fact: "x", url: "http://insecure.example.com" }] }, ["https://developers.acme-crm.example-provider.com/oauth/"]);
    expect(d.findings).toHaveLength(3);
    expect(d.findings.find((f) => f.id === "f1").grounded).toBe(true);
    expect(d.findings.find((f) => f.id === "f2").grounded).toBe(false);
  });

  it("TC-ORC-03 evidence gate removes unknown sources/links and downgrades unsupported claims", () => {
    const d = groundDossier(DOSSIER, ["https://developers.acme-crm.example-provider.com/oauth", "https://community.acme-crm.example-provider.com/t/1"]);
    const probes = [{ id: "p1", check: "discovery", target: "https://auth.acme-crm.example-provider.com/.well-known/openid-configuration", outcome: "pass", result: "ok" }];
    const { guide, changes } = enforceEvidence(draftGuide({ bad: true }), d, probes);
    const c = Object.fromEntries(guide.claims.map((x) => [x.id, x]));
    expect(c.c1.status).toBe("sourced");
    expect(c.c2.status).toBe("tested");
    expect(c.c3.status).toBe("sourced"); // claimed "tested" with only a forum source → lowered
    expect(c.c4.status).toBe("uncertain"); // hallucinated source removed
    expect(guide.sources.map((s) => s.id)).not.toContain("s9");
    expect(guide.phases[0].steps[1].url).toBeNull();
    expect(changes.length).toBeGreaterThanOrEqual(3);
  });

  it("TC-ORC-04 checker can lower but never raise a claim's status", () => {
    const g = { claims: [{ id: "a", status: "uncertain", note: "" }, { id: "b", status: "sourced", note: "" }] };
    const applied = applyClaimUpdates(g, [{ claim_id: "a", status: "tested", note: "x" }, { claim_id: "b", status: "uncertain", note: "conflict" }, { claim_id: "zzz", status: "uncertain", note: "" }]);
    expect(g.claims[0].status).toBe("uncertain");
    expect(g.claims[1].status).toBe("uncertain");
    expect(applied).toHaveLength(1);
  });

  it("TC-ORC-05 full pipeline: research → probe → write → gate → check(revise) → write → check(pass)", async () => {
    const client = fakeClient({
      researcher: () => text("Findings below.\n```json\n" + JSON.stringify(DOSSIER) + "\n```", [
        { type: "web_fetch_tool_result", content: { url: "https://developers.acme-crm.example-provider.com/oauth" } },
        { type: "web_search_tool_result", content: [{ url: "https://community.acme-crm.example-provider.com/t/1" }] },
      ]),
      writer: () => text(JSON.stringify(draftGuide())),
      checker: (n) => text(JSON.stringify(n === 1
        ? { verdict: "revise", summary: "Gate unclear", issues: [{ severity: "major", location: "gate", problem: "needed_when vague", fix: "be specific" }], claim_updates: [] }
        : { verdict: "pass", summary: "OK", issues: [{ severity: "minor", location: "summary", problem: "terse", fix: "expand" }], claim_updates: [{ claim_id: "c3", status: "uncertain", note: "community only" }] })),
    });
    const events = [];
    const out = await runPipeline({ query: "Acme CRM", kind: "name", slug: "acme-crm" }, { env: {}, cfg, client, fetchImpl, emit: async (e) => events.push(e) });

    expect(client.calls.map((c) => c.who)).toEqual(["researcher", "writer", "checker", "writer", "checker"]);
    // the revision round passes the checker's issues back to the writer
    expect(client.calls[3].params.messages[0].content).toContain("needed_when vague");
    // structured output + server tools wired as documented
    expect(client.calls[0].params.tools.map((t) => t.type)).toEqual(["web_search_20260209", "web_fetch_20260209"]);
    expect(client.calls[1].params.output_config.format.type).toBe("json_schema");
    expect(client.calls[1].params.thinking).toEqual({ type: "adaptive" });

    const g = out.guide;
    expect(out.slug).toBe("acme-crm");
    expect(validateGuide(g)).toEqual([]);
    expect(g.claims.find((c) => c.id === "c3").status).toBe("uncertain");
    expect(g.claims.find((c) => c.id === "c4").status).toBe("uncertain");
    expect(g.review.verdict).toBe("pass");
    expect(g.meta.origin).toBe("generated");
    expect(g.probes.some((p) => p.check === "discovery" && p.outcome === "pass")).toBe(true);
    expect(events.filter((e) => e.status === "done").map((e) => e.agent)).toEqual(["researcher", "prober", "writer", "gate", "checker", "writer", "gate", "checker"]);
    expect(out.usage.calls).toBe(5);
  });

  it("TC-ORC-06 stops with a clear error when research finds nothing", async () => {
    const client = fakeClient({ researcher: () => text('```json\n{"app":{},"findings":[],"open_questions":["Not an OAuth provider"]}\n```'), writer: () => {}, checker: () => {} });
    await expect(runPipeline({ query: "Qwertyuiop", kind: "name" }, { env: {}, cfg, client, fetchImpl, emit: async () => {} })).rejects.toMatchObject({ code: "no_findings", message: "Not an OAuth provider" });
  });

  it("TC-ORC-07 surfaces model refusals and truncation as agent errors", async () => {
    for (const [stop, code] of [["refusal", "refusal"], ["max_tokens", "truncated"]]) {
      const client = fakeClient({ researcher: () => ({ stop_reason: stop, content: [], usage: {} }), writer: () => {}, checker: () => {} });
      await expect(runPipeline({ query: "X", kind: "name" }, { env: {}, cfg, client, fetchImpl, emit: async () => {} })).rejects.toMatchObject({ code });
    }
  });

  it("TC-ORC-08 a seed guide round-trips through the evidence gate unchanged when evidence matches", () => {
    const g = JSON.parse(JSON.stringify(seed));
    const d = { findings: g.sources.filter((s) => s.kind !== "probe").map((s) => ({ url: s.url, grounded: true })), developer_portal_url: g.app.developer_portal_url, docs_url: g.app.docs_url };
    const { changes } = enforceEvidence(g, d, g.probes);
    expect(changes).toEqual([]);
  });
});
