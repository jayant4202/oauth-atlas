import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateGuide, evidenceSummary, WRITER_SCHEMA, CHECKER_SCHEMA } from "../src/lib/guide-schema.js";
import { toMarkdown } from "../src/lib/markdown.js";

const dir = fileURLToPath(new URL("../seed/guides/", import.meta.url));
const seeds = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f, JSON.parse(readFileSync(dir + f, "utf8"))]);
const clone = (x) => JSON.parse(JSON.stringify(x));

describe("TC-SCH: guide schema", () => {
  it("TC-SCH-01 every curated seed guide passes the same validator the live pipeline uses", () => {
    expect(seeds.length).toBeGreaterThanOrEqual(8);
    for (const [f, g] of seeds) expect(validateGuide(g, { requireMeta: true }), f).toEqual([]);
  });

  it("TC-SCH-02 seeds cover every difficulty level and several gate types", () => {
    const levels = new Set(seeds.map(([, g]) => g.difficulty.level));
    const gates = new Set(seeds.map(([, g]) => g.gate.type));
    expect([...levels].sort()).toEqual(["easy", "hard", "moderate", "very_hard"]);
    expect(gates.size).toBeGreaterThanOrEqual(4);
  });

  it("TC-SCH-03 seeds contain all three evidence statuses, and 'tested' claims cite a probe source", () => {
    const all = seeds.flatMap(([, g]) => g.claims.map((c) => [g, c]));
    for (const s of ["tested", "sourced", "uncertain"]) expect(all.some(([, c]) => c.status === s)).toBe(true);
    for (const [g, c] of all.filter(([, c]) => c.status === "tested")) {
      const kinds = c.source_ids.map((id) => g.sources.find((s) => s.id === id)?.kind);
      expect(kinds, `${g.app.slug}/${c.id}`).toContain("probe");
    }
  });

  it("TC-SCH-04 rejects a claim that cites an unknown source", () => {
    const g = clone(seeds[0][1]);
    g.claims[0].source_ids = ["nope"];
    g.claims[0].status = "sourced";
    expect(validateGuide(g).join(" ")).toMatch(/unknown source "nope"/);
  });

  it("TC-SCH-05 rejects a sourced/tested claim with no sources (evidence discipline)", () => {
    const g = clone(seeds[0][1]);
    g.claims[0].status = "sourced";
    g.claims[0].source_ids = [];
    expect(validateGuide(g).join(" ")).toMatch(/needs a source/);
  });

  it("TC-SCH-06 rejects non-https URLs, bad ranges and dangling claim references", () => {
    const g = clone(seeds[0][1]);
    g.app.website = "http://insecure.example.com";
    g.time.approval_wait = { min_days: 5, max_days: 1, note: "x" };
    g.phases[0].steps[0].claim_ids = ["missing"];
    g.phases[0].steps[0].url = "javascript:alert(1)";
    const errs = validateGuide(g).join(" | ");
    expect(errs).toMatch(/app.website/);
    expect(errs).toMatch(/approval_wait/);
    expect(errs).toMatch(/unknown claim "missing"/);
    expect(errs).toMatch(/url: must be null or https/);
  });

  it("TC-SCH-07 structured-output schemas only use features the API supports (additionalProperties:false everywhere)", () => {
    const walk = (s, path) => {
      if (s.type === "object") {
        expect(s.additionalProperties, path).toBe(false);
        expect(s.required.sort(), path).toEqual(Object.keys(s.properties).sort());
        for (const [k, v] of Object.entries(s.properties)) walk(v, `${path}.${k}`);
      }
      if (s.type === "array") walk(s.items, `${path}[]`);
      for (const k of ["minimum", "maximum", "minLength", "maxLength"]) expect(s[k], `${path}.${k}`).toBeUndefined();
      (s.anyOf || []).forEach((x, i) => walk(x, `${path}|${i}`));
    };
    walk(WRITER_SCHEMA, "writer");
    walk(CHECKER_SCHEMA, "checker");
  });

  it("TC-SCH-08 evidenceSummary counts statuses", () => {
    const g = seeds.find(([f]) => f === "slack.json")[1];
    const s = evidenceSummary(g);
    expect(s.tested + s.sourced + s.uncertain).toBe(g.claims.length);
  });
});

describe("TC-MD: markdown export", () => {
  it("TC-MD-01 renders every seed with the decision table, steps, evidence and status key", () => {
    for (const [f, g] of seeds) {
      const md = toMarkdown(g, { url: `https://x.test/g/${g.app.slug}` });
      expect(md, f).toMatch(/^# .+: OAuth app setup and approval/);
      expect(md).toMatch(/\| Difficulty \|/);
      expect(md).toMatch(/- \[ \] \*\*/);
      expect(md).toMatch(/## Evidence/);
      expect(md).toMatch(/Status key/);
    }
  });
  it("TC-MD-02 escapes table pipes and newlines from agent text", () => {
    const g = clone(seeds[0][1]);
    g.summary = "a | b\nc";
    const md = toMarkdown(g);
    expect(md).toContain("> a \\| b c");
  });
  it("TC-MD-03 escapes backslashes before other characters, so an escape can't be undone (CodeQL #1)", () => {
    const g = clone(seeds[0][1]);
    g.summary = "a \\| b \\\\| c";
    const md = toMarkdown(g);
    expect(md).toContain("> a \\\\\\| b \\\\\\\\\\| c");
    // every | in the summary line is preceded by an odd number of backslashes (escaped), never an even number
    const line = md.split("\n").find((l) => l.startsWith("> "));
    for (const m of line.matchAll(/(\\*)\|/g)) expect(m[1].length % 2, line).toBe(1);
  });
  it("TC-MD-04 agent text can't inject links, HTML, code-fence breakouts or non-https URLs", () => {
    const g = clone(seeds[0][1]);
    g.summary = "<img src=x onerror=alert(1)> [click](javascript:alert(1))";
    g.agent_assist.drafts = [{ title: "x", content: "line\n```\n# injected heading\n```" }];
    g.sources[0].url = "https://example.com/a)b<c> d";
    g.phases[0].steps[0].url = "javascript:alert(1)";
    const md = toMarkdown(g);
    expect(md).not.toMatch(/<img/);
    expect(md).toContain("&lt;img");
    expect(md).toContain("\\[click\\](javascript:alert(1))");
    expect(md).not.toMatch(/(?<!\\)\]\(javascript:/); // only the escaped, inert form remains
    expect(md).toMatch(/^````text$/m); // fence longer than the ``` inside the draft
    expect(md).toContain("(<https://example.com/a%29b%3Cc%3E%20d>)");
  });
});
