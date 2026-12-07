# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [1.1.1] - 2026-12-08

### Fixed
- CI smoke test failed with 403 after a successful deploy: the custom domain's bot protection blocks GitHub runner IPs. The smoke test now checks the workers.dev URL (configurable `SMOKE_BASE_URL`), and a non-200 from the custom domain is a warning only (OA-14).

### Changed
- Continuous deployment is live: the `CLOUDFLARE_API_TOKEN` secret is set, so every push to `oauth-atlas-main` migrates, deploys and smoke-tests.

## [1.1.0] - 2026-12-08

### Added
- **Offline and slow-network support:** service worker caches the app shell, hashed assets and every guide opened. Network-first with a 4.5 s timeout, falling back to the saved copy (marked as such). Offline banner. Web app manifest (installable).
- **Resilient API client:** request timeouts; GET retries with backoff on network errors and 408/429/5xx; clear connection-specific messages.
- **Live-run recovery:** a stalled stream (no heartbeat for 45 s) or a dropped stream falls back to polling the run status, so a network blip no longer loses the result. The run log page auto-refreshes while a run is in progress.
- **Error screens** with *Try again*, plus loading skeletons.
- **CI/CD:** a GitHub Actions workflow tests every PR and push, and on the default branch applies D1 migrations, deploys and smoke-tests production. Dependabot for npm and Actions.
- Tests: TC-ERR-01/02, TC-RL-02, TC-API-12, TC-UI-04 (52 total).

### Changed
- **Anthropic API failures are classified** (`llm_auth`, `llm_rate_limited`, `llm_overloaded`, `llm_timeout`, `llm_unreachable`, `llm_bad_request`), with visitor-safe messages; provider error bodies go only to logs. Stage errors never expose raw exception text.
- **Failed runs that aren't the visitor's fault no longer use up their daily allowance** (refund), and a database failure when starting a run returns 503 with the allowance intact.
- Wrong HTTP methods on API endpoints return **405 with `Allow`**, not 404. `HEAD` works on health.
- Hashed assets are cached for 1 year (`immutable`); the shell and service worker revalidate on every load. CSP `worker-src 'self'` for the service worker.
- **Mobile layout:** the header stays on one line, the search stacks, the toolbar becomes a 2-column grid, at-a-glance cards are 2-up, touch targets are ≥44 px, long URLs wrap, tables get a scroll hint, and safe-area insets are respected. Support for `forced-colors` and reduced motion.
- Copy: "Up to N weeks" when there is no minimum wait; "No approval wait" on cards; the guide meta line no longer starts with a stray separator.
- Production `RUNS_PER_VISITOR_PER_DAY` is 3.

### Fixed
- Nav label "Generatea guide" (flex whitespace), and "null" printed in the run error line.

## [1.0.0] - 2026-12-08

### Added
- Multi-agent guide generation: Researcher (Claude with web search/fetch) → grounding check → Prober (deterministic HTTP checks) → Writer (maker, JSON-schema output) → evidence gate → Checker (can only lower claim status), with a bounded revision loop.
- Live run progress over SSE and a persistent, shareable run log (`/runs/:id`).
- Curated library of 9 providers: GitHub, Google Workspace (Gmail), HubSpot, LinkedIn, Microsoft 365, Notion, Salesforce, Slack and Zoom.
- Guide pages: difficulty, hands-on time vs. approval wait, approval gate, step checklist with agent/you ownership (progress saved locally), requirements, scope tiers, nuances, blockers, drafts, evidence table, probes, sources, open issues and feedback.
- Markdown export (`/g/:slug.md`), copy link, print.
- Evidence labels (`tested` / `sourced` / `uncertain`) enforced in code.
- Security: strict CSP and headers, SSRF-guarded prober, same-origin POSTs, fail-closed daily run caps, per-minute rate limit, optional Turnstile, PII redaction, daily-rotating visitor pseudonyms.
- Observability: W3C trace context, a child span per agent step, structured redacted logs, a `request_log` table and retention cron.
- D1 schema with CHECK and FK constraints, versioned guides, data dictionary.
- 47 automated tests; full documentation set (`docs/`).

### Fixed (during the release cycle)
- Authorize probe passed a 404 (OA-1) and misread echoed client ids (OA-2).
- Query validation accepted localhost and IP targets (OA-3).
- Blank UI from a syntax error plus long asset caching (OA-5); conditional guide sections not rendering (OA-6).
- Corrected Google and Zoom timelines and a stale Salesforce date after a source spot-check (OA-7). See `docs/VERIFICATION.md`.
