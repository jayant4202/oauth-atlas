# Architecture

## 1. Context

```
                ┌───────────────────────────── Cloudflare ─────────────────────────────┐
 Visitor ──TLS──►  Worker "oauth-atlas" (oauth-atlas.apps.jayantgoswami.com)          │
 (browser)      │   ├─ static UI (inlined assets, strict CSP)                         │
                │   ├─ JSON API  /api/*                                               │
                │   ├─ SSE run stream  POST /api/generate                             │
                │   ├─ Orchestrator ──► Researcher · Prober · Writer · Gate · Checker │
                │   └─ cron 03:17 UTC → retention purge                               │
                │        │                                                            │
                │        ▼                                                            │
                │   D1 (SQLite): apps, guide_versions, sources, runs, steps, logs …   │
                └────────┬──────────────────────────────┬─────────────────────────────┘
                         │ HTTPS (API key: Worker secret) │ HTTPS GET (SSRF-guarded)
                         ▼                                ▼
               Anthropic Messages API              Provider endpoints & docs
               (+ server web_search/web_fetch)     (discovery, authorize, links)
```

## 2. Components

| Component | File | Responsibility |
|---|---|---|
| Router / edge | `src/index.js` | Routing, security headers, tracing, per-visitor rate limit, request log, SSE stream, cron purge |
| Config | `src/config.js` | Single source of every tunable; clamps values; exposes only safe fields to the browser |
| Orchestrator | `src/agents/orchestrator.js` | Runs the stages in order, emits step events, enforces the revision bound, assembles the final guide |
| Researcher agent | `prompts.js` + `llm.js` | Claude with `web_search_20260209` and `web_fetch_20260209`. Returns a JSON dossier of findings, each with a URL and quote |
| Grounding check | `orchestrator.groundDossier` | Marks a finding `grounded` only if its URL is among the URLs the web tools actually returned |
| Prober | `src/agents/prober.js` | Deterministic HTTP checks: OIDC/OAuth discovery, an authorize request with an unregistered client_id, link liveness. Guarded against SSRF |
| Writer agent (maker) | prompts + `WRITER_SCHEMA` | Claude with structured output (`output_config.format: json_schema`) that produces the guide |
| Evidence gate | `orchestrator.enforceEvidence` | Code: drops unknown sources and off-domain step URLs, downgrades claims to what their evidence supports |
| Checker agent | prompts + `CHECKER_SCHEMA` | Independent Claude review: `pass` or `revise`, with issues and claim downgrades. Raises are ignored |
| Repo | `src/db/repo.js` | All SQL (parameterised), atomic publish/supersede, counters, retention |
| Service worker | `public/sw.js` | Offline and slow-network support: app shell and hashed assets cached; guides network-first with a 4.5 s timeout, falling back to the saved copy |
| UI | `public/*` | Vanilla JS SPA: library, guide, generate (live timeline), run log, about. DOM built with `textContent` only |

## 3. The maker–checker loop

```
dossier ─► Writer ─► Evidence gate ─► Checker ──pass──► publish
              ▲                          │
              └────── issues (≤ CHECKER_MAX_REVISIONS) ◄── revise
```

* The Writer gets the dossier, the probe results and (on revision) the Checker's issues.
* The **evidence gate runs after every Writer pass**, so the Checker always reviews a guide whose labels already obey the rules.
* The Checker's `claim_updates` are applied by `applyClaimUpdates`, which only lowers a status (tested → sourced → uncertain).
* After the last allowed revision, the guide publishes with the Checker's remaining issues listed under **Open issues** on the page. They are disclosed, not hidden.

## 4. Data flow for one run

1. `POST /api/generate {query}`. The request is checked in this order: same-origin, generation enabled, key present, JSON body ≤ cap, query validation, cache hit (return `{cached, slug}`), Turnstile (optional), reservation of the daily run budget (atomic UPSERT, fails closed), then the `generation_runs` row is created.
2. The response is an SSE stream. The pipeline runs in `ctx.waitUntil` and every step is both streamed and persisted to `run_steps` (so `/runs/:id` can replay it).
3. The guide is validated (`validateGuide`) and published as a new `guide_versions` row. The previous version becomes `superseded`, and its sources are stored row by row for querying.
4. The `done` event carries the slug, and the browser navigates to `/g/<slug>`.

## 5. Guide model (schema_version 1)

`app` · `summary` · `difficulty{level,score,rationale}` · `time{hands_on, approval_wait, total_to_production}` · `gate{type,description,needed_when}` · `managed_option` · `phases[steps{owner: agent|you|provider, effort, url, claim_ids}]` · `requirements` · `scopes{tiers}` · `nuances` · `blockers` · `agent_assist{can_do, you_must, drafts}` · `claims[{status, source_ids, note}]` · `sources[{kind}]` · `probes` · `oauth_metadata` · `review` · `meta`.

The authoritative definitions are `src/lib/guide-schema.js` (`WRITER_SCHEMA`, `validateGuide`).

## 6. Scalability

* **Stateless Worker.** It scales horizontally at the edge with no sessions. All state is in D1.
* **Reads are cheap and cacheable.** Library and guide responses send `cache-control: public, max-age=60`, and assets are content-hashed (`?v=`) with a 1 h cache.
* **Writes are bounded.** Generation is capped per visitor and globally per day. A cache hit avoids spending a run.
* **The D1 schema is additive and versioned.** Guides are JSON blobs with indexed summary columns, so new guide fields need no migration. New query needs are met with additive columns or indexes ([DATA-DICTIONARY.md](DATA-DICTIONARY.md)).
* **Next step at scale.** Move the pipeline to Cloudflare Queues or Workflows so runs survive disconnects and can be retried. See the [ROADMAP](ROADMAP.md).

## 7. Failure modes

| Failure | Behaviour |
|---|---|
| No API key / generation disabled | Library works. `/api/config` reports `not_configured` and `/new` explains. `POST /api/generate` returns 503 |
| Anthropic API failure (bad key 401/403, rate limit 429, overload 5xx/529, timeout, network) | `classifyLlmError` maps it to `llm_auth`, `llm_rate_limited`, `llm_overloaded`, `llm_timeout` or `llm_unreachable`, with a visitor-safe message (provider error bodies go only to logs). The run is marked failed, **the visitor's daily run is refunded**, and the UI offers *Try again* when the error is retryable |
| Model refusal / truncation / no JSON | `AgentError` with code `refusal`, `truncated` or `bad_output`. The run is marked failed and the SSE `error` event carries the message and the run-log link |
| Research finds nothing | Code `no_findings`. Nothing is published |
| Rate-limit store unavailable | Fails closed (`limiter_unavailable`, 429) |
| Probe target blocked, unreachable or slow | That probe is recorded as `fail` or `inconclusive`. The run continues, and no claim can become `tested` from it |
| Visitor's connection drops mid-run | The UI detects a stalled stream (no heartbeat for 45 s) or a closed stream, then polls `GET /api/runs/:id` and finishes the same way |
| Visitor disconnects mid-run | The run continues in `waitUntil` while the platform allows. Stale `running` rows are marked `abandoned` by the cron after 1 h |
