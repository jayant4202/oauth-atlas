// Orchestration layer: runs the agent pipeline for one guide and reports every step.
//
//   1 Researcher (LLM + web_search/web_fetch)  → evidence dossier
//   2 Grounding check (code)                   → marks findings whose URL the agent really retrieved
//   3 Prober (code, live HTTP)                 → "tested" evidence: discovery docs, authorize endpoint, links
//   4 Writer  = maker (LLM, structured output) → guide JSON
//   5 Evidence gate (code)                     → schema validation + downgrades unsupported claims
//   6 Checker = checker (LLM, structured)      → pass / revise with issues; may only lower claim status
//      ↺ back to 4 while verdict = revise and revisions remain (CHECKER_MAX_REVISIONS)
//   7 Publish (code)                           → new guide version in D1
//
// The orchestrator owns control flow, budgets and persistence; agents never call each other.
// `emit(event)` streams progress to the browser; `steps` persists the same events (run_steps table).

import { runAgent, makeClient, newUsage, retrievedUrls, AgentError, classifyLlmError, usedTokens } from "./llm.js";
import { runProbes } from "./prober.js";
import {
  PROMPT_VERSION, RESEARCHER_SYSTEM, WRITER_SYSTEM, CHECKER_SYSTEM, researcherUser, writerUser, checkerUser,
} from "./prompts.js";
import { WRITER_SCHEMA, CHECKER_SCHEMA, SCHEMA_VERSION, validateGuide } from "../lib/guide-schema.js";
import { isSafeOutboundUrl, slugify } from "../lib/input.js";

const STATUS_RANK = { tested: 3, sourced: 2, uncertain: 1 };

/** Extracts the last ```json fenced block (or a bare JSON object) from the Researcher's text. */
export function extractJsonBlock(text) {
  const fences = [...String(text).matchAll(/```json\s*([\s\S]*?)```/g)];
  const candidate = fences.length ? fences[fences.length - 1][1] : String(text).slice(String(text).indexOf("{"));
  try { return JSON.parse(candidate); } catch { return null; }
}

/** Normalises the dossier and marks each finding grounded=true only if its URL was actually retrieved. */
export function groundDossier(raw, retrieved) {
  const got = new Set(retrieved.map(normUrl));
  const findings = (Array.isArray(raw?.findings) ? raw.findings : [])
    .filter((f) => f && typeof f.fact === "string" && isSafeOutboundUrl(f.url))
    .slice(0, 60)
    .map((f, i) => ({
      id: /^[a-z0-9_-]{1,12}$/i.test(f.id || "") ? f.id : `f${i + 1}`,
      topic: String(f.topic || "other").slice(0, 40),
      fact: String(f.fact).slice(0, 600),
      url: f.url,
      quote: String(f.quote || "").slice(0, 400),
      source_kind: ["official", "community", "third_party"].includes(f.source_kind) ? f.source_kind : "third_party",
      published_or_updated: String(f.published_or_updated || "unknown").slice(0, 40),
      grounded: got.has(normUrl(f.url)),
    }));
  const host = (u) => { try { return new URL(u).hostname; } catch { return null; } };
  return {
    app: {
      name: String(raw?.app?.name || "").slice(0, 120),
      website: isSafeOutboundUrl(raw?.app?.website) ? raw.app.website : null,
      category: String(raw?.app?.category || "").slice(0, 60),
    },
    developer_portal_url: isSafeOutboundUrl(raw?.developer_portal_url) ? raw.developer_portal_url : null,
    docs_url: isSafeOutboundUrl(raw?.docs_url) ? raw.docs_url : null,
    auth_hosts: (raw?.auth_hosts || []).map(String).filter((h) => isSafeOutboundUrl(`https://${h}/`)).slice(0, 4),
    authorize_urls: (raw?.authorize_urls || []).filter(isSafeOutboundUrl).slice(0, 2),
    findings,
    open_questions: (raw?.open_questions || []).map((q) => String(q).slice(0, 300)).slice(0, 10),
    retrieved_hosts: [...new Set(retrieved.map(host).filter(Boolean))].slice(0, 30),
  };
}

function normUrl(u) {
  try { const x = new URL(u); return `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/$/, "")}`; } catch { return String(u); }
}

/**
 * Deterministic evidence gate. Drops sources whose URLs no agent retrieved or probed, then lowers any
 * claim whose status its remaining sources cannot justify. Returns { guide, changes[] }.
 */
export function enforceEvidence(guide, dossier, probes) {
  const changes = [];
  const grounded = new Set(dossier.findings.filter((f) => f.grounded).map((f) => normUrl(f.url)));
  const anyFinding = new Set(dossier.findings.map((f) => normUrl(f.url)));
  const probePass = new Set(probes.filter((p) => p.outcome === "pass").map((p) => normUrl(p.target)));
  const probeAny = new Set(probes.map((p) => normUrl(p.target)));

  const keep = [];
  const byId = new Map();
  for (const s of guide.sources || []) {
    const n = normUrl(s.url);
    const known = s.kind === "probe" ? probeAny.has(n) : anyFinding.has(n) || grounded.has(n);
    if (!known) { changes.push(`Removed source ${s.id} (${s.url}): not retrieved or probed by an agent.`); continue; }
    keep.push(s);
    byId.set(s.id, { ...s, n });
  }
  guide.sources = keep;

  for (const c of guide.claims || []) {
    const before = c.status;
    c.source_ids = (c.source_ids || []).filter((id) => byId.has(id));
    const srcs = c.source_ids.map((id) => byId.get(id));
    const hasProbe = srcs.some((s) => s.kind === "probe" && probePass.has(s.n));
    const hasGrounded = srcs.some((s) => s.kind !== "probe" && grounded.has(s.n));
    let allowed = hasProbe ? "tested" : hasGrounded ? "sourced" : "uncertain";
    if (STATUS_RANK[c.status] > STATUS_RANK[allowed]) {
      c.status = allowed;
      c.note = [c.note, `Lowered from ${before} by the evidence gate: ${allowed === "uncertain" ? "no retrieved source supports it" : "no passing probe backs it"}.`].filter(Boolean).join(" ");
      changes.push(`Claim ${c.id}: ${before} → ${allowed}.`);
    }
  }

  // Step links must come from evidence (dossier, probes or the same host as one of them).
  const knownHosts = new Set([...dossier.findings.map((f) => hostOf(f.url)), ...probes.map((p) => hostOf(p.target)), hostOf(dossier.developer_portal_url), hostOf(dossier.docs_url)].filter(Boolean));
  for (const p of guide.phases || []) for (const s of p.steps || []) {
    if (s.url && !knownHosts.has(hostOf(s.url))) { changes.push(`Removed unverified link from step "${s.title}".`); s.url = null; }
  }
  for (const k of ["developer_portal_url", "docs_url"]) {
    const v = guide.app?.[k];
    if (v && !knownHosts.has(hostOf(v))) { guide.app[k] = null; changes.push(`Removed unverified app.${k}.`); }
  }
  return { guide, changes };
}

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return null; } }

/** Applies the Checker's claim downgrades (never upgrades). */
export function applyClaimUpdates(guide, updates) {
  const applied = [];
  const map = new Map((guide.claims || []).map((c) => [c.id, c]));
  for (const u of updates || []) {
    const c = map.get(u.claim_id);
    if (!c || STATUS_RANK[u.status] == null || STATUS_RANK[u.status] >= STATUS_RANK[c.status]) continue;
    applied.push(`Claim ${c.id}: ${c.status} → ${u.status} (checker).`);
    c.status = u.status;
    c.note = [c.note, `Checker: ${String(u.note || "").slice(0, 300)}`].filter(Boolean).join(" ");
  }
  return applied;
}

/**
 * Runs the whole pipeline. Returns { guide, slug } on success; throws AgentError on failure.
 * deps: { env, cfg, emit(evt), now(), client? (injected in tests) }
 */
export async function runPipeline(input, deps) {
  const { env, cfg, emit } = deps;
  const now = deps.now || (() => new Date());
  const today = now().toISOString().slice(0, 10);
  const client = deps.client || makeClient(env, cfg);
  const usage = deps.usage || newUsage();
  const step = async (agent, phase, message, fn) => {
    const t0 = Date.now();
    await emit({ agent, phase, status: "started", message });
    try {
      const out = await fn();
      await emit({ agent, phase, status: "done", message: out?.summary || message, detail: out?.detail, duration_ms: Date.now() - t0 });
      return out?.value;
    } catch (e) {
      const err = e instanceof AgentError ? e : classifyLlmError(e);
      await emit({ agent, phase, status: "failed", message: err.message, detail: { code: err.code }, duration_ms: Date.now() - t0 });
      throw err;
    }
  };

  // 1 + 2 Research and grounding
  const dossier = await step("researcher", "research", "Searching the provider's docs, policies and developer forums", async () => {
    const system = RESEARCHER_SYSTEM.replace("{maxSearches}", cfg.researchMaxSearches).replace("{maxFetches}", cfg.researchMaxFetches);
    const r = await runAgent(client, cfg, usage, {
      model: cfg.models.researcher, effort: cfg.effort.researcher, system,
      user: researcherUser({ query: input.query, kind: input.kind, today }),
      tools: [
        { type: "web_search_20260209", name: "web_search", max_uses: cfg.researchMaxSearches },
        { type: "web_fetch_20260209", name: "web_fetch", max_uses: cfg.researchMaxFetches, max_content_tokens: 12000 },
      ],
    });
    const raw = extractJsonBlock(r.text);
    if (!raw) throw new AgentError("bad_output", "The Researcher didn’t return its findings. Please try again.", { retryable: true, ourFault: true });
    const d = groundDossier(raw, retrievedUrls(r.content));
    if (!d.findings.length) {
      throw new AgentError("no_findings", d.open_questions[0] || "Could not find OAuth documentation for this app.");
    }
    const g = d.findings.filter((f) => f.grounded).length;
    return {
      value: d,
      summary: `Collected ${d.findings.length} findings from ${new Set(d.findings.map((f) => hostOf(f.url))).size} sites; ${g} grounded in pages the agent actually retrieved`,
      detail: { findings: d.findings.length, grounded: g, open_questions: d.open_questions },
    };
  });

  // 3 Probes
  const probeOut = await step("prober", "probe", "Testing OAuth discovery, the authorize endpoint and cited links", async () => {
    const links = [
      dossier.developer_portal_url && { url: dossier.developer_portal_url, label: "developer console" },
      dossier.docs_url && { url: dossier.docs_url, label: "docs" },
      ...dossier.findings.filter((f) => f.source_kind === "official").map((f) => ({ url: f.url, label: f.topic })),
    ].filter(Boolean);
    const r = await runProbes({ authHosts: dossier.auth_hosts, authorizeUrls: dossier.authorize_urls, links }, cfg, { fetchImpl: deps.fetchImpl || fetch });
    r.probes = r.probes.map((p, i) => ({ id: `p${i + 1}`, ...p }));
    const pass = r.probes.filter((p) => p.outcome === "pass").length;
    return { value: r, summary: `${r.probes.length} live checks: ${pass} passed, ${r.probes.length - pass} failed or inconclusive`, detail: { probes: r.probes.length, passed: pass } };
  });

  // 4–6 Maker / checker loop
  let checkerIssues = null;
  let guide = null;
  let review = null;
  const evidenceChanges = [];
  for (let round = 0; round <= cfg.checkerMaxRevisions; round++) {
    guide = await step("writer", "write", round === 0 ? "Drafting the guide from the evidence" : `Revising the guide (round ${round + 1})`, async () => {
      const r = await runAgent(client, cfg, usage, {
        model: cfg.models.writer, effort: cfg.effort.writer, system: WRITER_SYSTEM, schema: WRITER_SCHEMA,
        user: writerUser({ dossier, probes: probeOut.probes, today, checkerIssues }),
      });
      return { value: r.json, summary: `Draft has ${r.json.claims?.length || 0} claims and ${(r.json.phases || []).reduce((n, p) => n + (p.steps?.length || 0), 0)} steps` };
    });

    await step("gate", "evidence_gate", "Validating structure and checking every claim against retrieved evidence", async () => {
      const { changes } = enforceEvidence(guide, dossier, probeOut.probes);
      evidenceChanges.push(...changes);
      const errs = validateGuide(guide);
      if (errs.length && round === cfg.checkerMaxRevisions) throw new AgentError("invalid_guide", `The draft guide failed validation: ${errs.slice(0, 3).join("; ")}`, { retryable: true, ourFault: true });
      if (errs.length) checkerIssues = errs.map((e) => ({ severity: "blocker", location: e.split(":")[0], problem: e, fix: "Fix to match the schema rules." }));
      return { summary: `${changes.length} automatic corrections; ${errs.length} schema problems`, detail: { changes, errors: errs } };
    });
    if (validateGuide(guide).length) continue;

    review = await step("checker", "check", "Independent review of claims, gates and time estimates", async () => {
      const r = await runAgent(client, cfg, usage, {
        model: cfg.models.checker, effort: cfg.effort.checker, system: CHECKER_SYSTEM, schema: CHECKER_SCHEMA,
        user: checkerUser({ dossier, probes: probeOut.probes, guide }),
      });
      const v = r.json;
      const applied = applyClaimUpdates(guide, v.claim_updates);
      const majors = (v.issues || []).filter((i) => i.severity !== "minor");
      return { value: { ...v, applied }, summary: `Verdict: ${v.verdict}. ${majors.length} blocking/major and ${(v.issues || []).length - majors.length} minor issues; ${applied.length} claims downgraded`, detail: { verdict: v.verdict, issues: v.issues } };
    });
    if (review.verdict === "pass") break;
    checkerIssues = (review.issues || []).filter((i) => i.severity !== "minor");
    if (round === cfg.checkerMaxRevisions) {
      await emit({ agent: "orchestrator", phase: "check", status: "done", message: "Revision budget used; publishing with the Checker's open issues shown on the guide." });
    }
  }

  // 7 Assemble
  const slug = slugify(input.slug || guide.app.name);
  const finalGuide = {
    ...guide,
    app: { ...guide.app, slug },
    probes: probeOut.probes,
    oauth_metadata: probeOut.metadata,
    open_questions: dossier.open_questions,
    review: {
      verdict: review?.verdict || "not_run",
      summary: review?.summary || "",
      open_issues: (review?.issues || []).map((i) => ({ severity: i.severity, problem: i.problem })),
      evidence_gate_changes: evidenceChanges.slice(0, 30),
      checker_changes: review?.applied || [],
    },
    meta: {
      schema_version: SCHEMA_VERSION,
      origin: "generated",
      generated_at: now().toISOString(),
      last_verified: today,
      prompt_version: PROMPT_VERSION,
      models: cfg.models,
      tested_by: "agents",
      tokens_used: usedTokens(usage),
    },
  };
  return { guide: finalGuide, slug, usage };
}
