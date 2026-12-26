// The guide format (schema v1). One definition is used three ways:
//   1. WRITER_SCHEMA is sent to Claude as a structured-output JSON schema, so the Writer agent can
//      only return this shape.
//   2. validateGuide() enforces what JSON schema can't express for structured outputs (ranges,
//      lengths, https URLs, and that every claim/source reference resolves). It runs on agent output
//      before publishing AND on the curated seed guides in tests, so both pass the same gate.
//   3. docs/engineering/DATA-DICTIONARY.md documents each field for humans.

export const SCHEMA_VERSION = 1;

export const DIFFICULTY = ["easy", "moderate", "hard", "very_hard"];
export const GATES = [
  "self_serve", // create an app and go; no provider review for normal use
  "optional_review", // works for any user without review; review only for a directory/marketplace listing
  "required_review", // provider must approve before other users/orgs can connect
  "security_assessment", // review + independent security assessment (e.g. Google restricted scopes / CASA)
  "partner_approval", // access to the API itself is gated by a partner program or application
];
export const OWNERS = ["agent", "you", "provider"];
export const CLAIM_STATUS = ["tested", "sourced", "uncertain"];
export const SOURCE_KINDS = ["official", "community", "third_party", "probe"];
export const REQUIRED_FOR = ["development", "production", "listing"];
export const MANAGED = ["yes", "no", "unknown"];

const S = { type: "string" };
const I = { type: "integer" };
const strArr = { type: "array", items: S };
const nullableStr = { anyOf: [S, { type: "null" }] };
const obj = (properties) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

/** JSON schema for the Writer agent's structured output (probes/review/meta are added by code). */
export const WRITER_SCHEMA = obj({
  app: obj({ name: S, website: S, category: S, developer_portal_url: nullableStr, docs_url: nullableStr }),
  summary: S,
  difficulty: obj({ level: { type: "string", enum: DIFFICULTY }, score: I, rationale: S }),
  time: obj({
    hands_on: obj({ min_hours: { type: "number" }, max_hours: { type: "number" }, note: S }),
    approval_wait: obj({ min_days: { type: "number" }, max_days: { type: "number" }, note: S }),
    total_to_production: S,
  }),
  gate: obj({ type: { type: "string", enum: GATES }, description: S, needed_when: S }),
  managed_option: obj({ available: { type: "string", enum: MANAGED }, note: S }),
  phases: {
    type: "array",
    items: obj({
      id: S,
      name: S,
      goal: S,
      steps: {
        type: "array",
        items: obj({
          id: S,
          title: S,
          detail: S,
          owner: { type: "string", enum: OWNERS },
          effort: S,
          url: nullableStr,
          claim_ids: strArr,
        }),
      },
    }),
  },
  requirements: {
    type: "array",
    items: obj({ item: S, required_for: { type: "string", enum: REQUIRED_FOR }, detail: S, claim_ids: strArr }),
  },
  scopes: obj({
    notes: S,
    tiers: { type: "array", items: obj({ tier: S, examples: strArr, review_impact: S }) },
  }),
  nuances: { type: "array", items: obj({ title: S, detail: S, claim_ids: strArr }) },
  blockers: { type: "array", items: obj({ symptom: S, cause: S, fix: S, claim_ids: strArr }) },
  agent_assist: obj({
    can_do: strArr,
    you_must: strArr,
    drafts: { type: "array", items: obj({ title: S, content: S }) },
  }),
  claims: {
    type: "array",
    items: obj({ id: S, text: S, status: { type: "string", enum: CLAIM_STATUS }, source_ids: strArr, note: S }),
  },
  sources: {
    type: "array",
    items: obj({ id: S, url: S, title: S, kind: { type: "string", enum: SOURCE_KINDS }, retrieved_at: S }),
  },
});

/** JSON schema for the Checker agent's verdict. */
export const CHECKER_SCHEMA = obj({
  verdict: { type: "string", enum: ["pass", "revise"] },
  summary: S,
  issues: {
    type: "array",
    items: obj({
      severity: { type: "string", enum: ["blocker", "major", "minor"] },
      location: S,
      problem: S,
      fix: S,
    }),
  },
  claim_updates: {
    type: "array",
    items: obj({ claim_id: S, status: { type: "string", enum: CLAIM_STATUS }, note: S }),
  },
});

// ---------------- validation ----------------
const LIMITS = { short: 200, text: 2000, long: 6000 };
const ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;

function isHttpsUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.username && !x.password;
  } catch {
    return false;
  }
}

/**
 * Validates a complete guide (writer output + code-added fields optional). Returns an array of
 * human-readable error strings; empty means valid.
 */
export function validateGuide(g, { requireMeta = false } = {}) {
  const errs = [];
  const need = (cond, msg) => { if (!cond) errs.push(msg); };
  const text = (v, path, max = LIMITS.text, allowEmpty = false) =>
    need(typeof v === "string" && (allowEmpty || v.trim().length > 0) && v.length <= max, `${path}: expected non-empty string ≤ ${max} chars`);

  if (!g || typeof g !== "object") return ["guide: not an object"];
  text(g.app?.name, "app.name", LIMITS.short);
  need(isHttpsUrl(g.app?.website), "app.website: must be an https URL");
  for (const k of ["developer_portal_url", "docs_url"]) {
    const v = g.app?.[k];
    need(v == null || isHttpsUrl(v), `app.${k}: must be null or an https URL`);
  }
  text(g.summary, "summary", 800);
  need(DIFFICULTY.includes(g.difficulty?.level), "difficulty.level: invalid");
  need(Number.isInteger(g.difficulty?.score) && g.difficulty.score >= 1 && g.difficulty.score <= 5, "difficulty.score: integer 1–5");
  text(g.difficulty?.rationale, "difficulty.rationale");

  const h = g.time?.hands_on, w = g.time?.approval_wait;
  need(h && h.min_hours >= 0 && h.max_hours >= h.min_hours && h.max_hours <= 2000, "time.hands_on: 0 ≤ min ≤ max ≤ 2000");
  need(w && w.min_days >= 0 && w.max_days >= w.min_days && w.max_days <= 730, "time.approval_wait: 0 ≤ min ≤ max ≤ 730");
  text(g.time?.total_to_production, "time.total_to_production", LIMITS.short);
  need(GATES.includes(g.gate?.type), "gate.type: invalid");
  text(g.gate?.description, "gate.description");
  need(MANAGED.includes(g.managed_option?.available), "managed_option.available: invalid");

  const sourceIds = new Set();
  need(Array.isArray(g.sources) && g.sources.length >= 1 && g.sources.length <= 40, "sources: 1–40 entries");
  for (const [i, s] of (g.sources || []).entries()) {
    need(ID.test(s?.id || ""), `sources[${i}].id: invalid id`);
    need(!sourceIds.has(s?.id), `sources[${i}].id: duplicate`);
    sourceIds.add(s?.id);
    need(s?.kind === "probe" || isHttpsUrl(s?.url), `sources[${i}].url: must be https`);
    need(SOURCE_KINDS.includes(s?.kind), `sources[${i}].kind: invalid`);
    text(s?.title, `sources[${i}].title`, 300);
  }

  const claimIds = new Set();
  need(Array.isArray(g.claims) && g.claims.length >= 1 && g.claims.length <= 80, "claims: 1–80 entries");
  for (const [i, c] of (g.claims || []).entries()) {
    need(ID.test(c?.id || ""), `claims[${i}].id: invalid id`);
    need(!claimIds.has(c?.id), `claims[${i}].id: duplicate`);
    claimIds.add(c?.id);
    text(c?.text, `claims[${i}].text`);
    need(CLAIM_STATUS.includes(c?.status), `claims[${i}].status: invalid`);
    need(Array.isArray(c?.source_ids), `claims[${i}].source_ids: array`);
    for (const sid of c?.source_ids || []) need(sourceIds.has(sid), `claims[${i}]: unknown source "${sid}"`);
    // Evidence discipline: a claim marked tested/sourced must cite at least one source.
    if (c?.status !== "uncertain") need((c?.source_ids || []).length > 0, `claims[${i}]: ${c?.status} claim needs a source`);
  }
  const refs = (arr, path) => {
    for (const cid of arr || []) need(claimIds.has(cid), `${path}: unknown claim "${cid}"`);
  };

  need(Array.isArray(g.phases) && g.phases.length >= 1 && g.phases.length <= 6, "phases: 1–6 entries");
  let stepCount = 0;
  for (const [pi, p] of (g.phases || []).entries()) {
    text(p?.name, `phases[${pi}].name`, LIMITS.short);
    need(Array.isArray(p?.steps) && p.steps.length >= 1, `phases[${pi}].steps: at least one`);
    for (const [si, s] of (p?.steps || []).entries()) {
      stepCount++;
      const path = `phases[${pi}].steps[${si}]`;
      text(s?.title, `${path}.title`, LIMITS.short);
      text(s?.detail, `${path}.detail`);
      need(OWNERS.includes(s?.owner), `${path}.owner: invalid`);
      need(s?.url == null || isHttpsUrl(s.url), `${path}.url: must be null or https`);
      refs(s?.claim_ids, path);
    }
  }
  need(stepCount <= 40, "phases: at most 40 steps in total");
  for (const [i, r] of (g.requirements || []).entries()) {
    need(REQUIRED_FOR.includes(r?.required_for), `requirements[${i}].required_for: invalid`);
    refs(r?.claim_ids, `requirements[${i}]`);
  }
  for (const [i, n] of (g.nuances || []).entries()) refs(n?.claim_ids, `nuances[${i}]`);
  for (const [i, b] of (g.blockers || []).entries()) refs(b?.claim_ids, `blockers[${i}]`);
  need(Array.isArray(g.agent_assist?.can_do) && Array.isArray(g.agent_assist?.you_must), "agent_assist: can_do and you_must arrays");

  if (requireMeta) {
    need(g.meta?.schema_version === SCHEMA_VERSION, "meta.schema_version: mismatch");
    need(["curated", "generated"].includes(g.meta?.origin), "meta.origin: curated|generated");
    need(typeof g.meta?.last_verified === "string", "meta.last_verified: required");
  }
  return errs;
}

/** Counts claims by evidence status, for the "evidence" badge. */
export function evidenceSummary(g) {
  const out = { tested: 0, sourced: 0, uncertain: 0 };
  for (const c of g.claims || []) if (out[c.status] != null) out[c.status]++;
  return out;
}
