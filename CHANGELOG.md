# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [1.3.1] - 2026-12-09

Listed on jayantgoswami.com, with post-deploy testing and a rollback plan for every release.

### Added
- **Post-deploy live browser suite** (`tests/live/`, `npm run test:live`, `playwright.live.config.js`): every page on the deployed Worker in Chromium, Firefox, WebKit, iPad, Pixel 7 and iPhone 14, plus a throttled slow-mobile network. Checks rendering, console and CSP errors, overflow, consistent header/footer, logos and card alignment, *See more*, Markdown export, security headers and trace IDs, API health, refusals, and axe. Read-only (never starts a paid run) and paced under the per-visitor API rate limit. Runs in `smoke.yml` after the smoke test on every deploy and daily (LIVE-PG/FT/SEC/A11Y/NET).
- **Rollback plan** ([docs/ROLLBACK.md](docs/ROLLBACK.md)): when to roll back, Worker rollback, kill switches, what a rollback doesn't undo (D1, secrets, dashboard settings), verification and record-keeping. Every release's notes in VERSION-HISTORY now carry a *Rollback* section.
- `docs/SUBMISSION.md`: reviewer guide, mapping of the brief to evidence, and a demo script.
- Config `WEB_ANALYTICS` (default `false`, production `true`).
- Test TC-SEC-06.

### Changed
- Production run caps lowered for the review period: `RUNS_PER_VISITOR_PER_DAY` 3 → 1, `RUNS_PER_DAY_GLOBAL` 40 → 10. Worst-case API spend is about $10–30 a day.
- The generation page says "1 new guide" instead of "1 new guides".
- Privacy disclosure in the footer now mentions cookieless Cloudflare Web Analytics.

### Fixed
- **Cloudflare Web Analytics beacon blocked by the CSP on every page (OA-27).** Cloudflare injects the beacon at the edge on the custom domain; the strict CSP blocked it and logged a console error on every page. With `WEB_ANALYTICS` on, the CSP allows exactly `https://static.cloudflareinsights.com` (script) and `https://cloudflareinsights.com` (connect), as on the portfolio. Found by the new live suite.

## [1.3.0] - 2026-12-08

### Added
- **Provider logos** on library cards and guide headers, on a uniform white tile; monogram fallback for guides without a logo or when a logo fails to load. Logos are bundled SVGs (`public/logos/`, provenance and licences in `SOURCES.md`), validated at build time and served same-origin with immutable caching. `logo` field on `/api/guides` and `/api/guides/:slug`. Config `PROVIDER_LOGOS`.
- **See more** on cards whose title, category or summary is cut off: opens the whole card in an accessible modal dialog (Esc, close button, backdrop; focus returns).
- **Background with a developer/agentic feel** on every page (dot grid, soft glows, agent-workflow graph), hidden for print and forced colours.
- **[Version history](docs/VERSION-HISTORY.md)**: product-style release notes per version, linked from the footer version (`RELEASE_NOTES_URL`, https only).
- Smoke test checks a provider logo is served (33 checks; 34 with TLS).
- Tests: TC-LOGO-01..05, TC-UI-08..10, TC-CFG-05 (77 unit), E2E-FT-12..15 (200 end-to-end runs).

### Changed
- **Consistent cards:** same anatomy and fixed-height regions (title ≤ 2 lines, summary ≤ 3 lines) so cards in a row match and their facts line up; the card is an `<article>` whose title link covers it, so clicking anywhere still opens the guide.
- **Footer** shows only the mandatory disclosures (AI-generated content, no affiliation/trademarks, privacy) and the version.
- **Documentation:** `TESTING.md`, `TESTCASES.md` and `TEST-RESULTS.md` merged into one [TESTING.md](docs/TESTING.md) (strategy, catalogue, results). The [roadmap](docs/ROADMAP.md) is rewritten as a product roadmap (vision, metrics, Now/Next/Later, enhancements, bug fixes, risks).

### Fixed
- Generated Lighthouse and Playwright reports were still tracked in git; removed from the repository (OA-23).
- Long provider names wrapped to four lines and pushed card facts out of line; cut-off summaries couldn't be read from the card (OA-24).

## [1.2.0] - 2026-12-08

### Added
- **Redesigned UI.** Library cards show hands-on time, approval wait, gate and a difficulty meter at a glance, plus an evidence bar and a clear "View guide" action. Hero search with stats, filter chips with counts, sort (name, easiest, hardest, wait, verified), filters kept in the URL, a `/` shortcut and a helpful empty state. Guide pages get an "On this page" menu, copy link, copy/download Markdown, print, numbered phases and a progress bar. Icons, monograms and refreshed light/dark themes. Build version in the footer.
- **Error handling and fallbacks:** configurable request timeouts (`CLIENT_TIMEOUT_MS`), a "connection seems slow" hint, specific messages for offline, timeout, network, rate limit, not found, unavailable and server errors, each with *Try again* and a reference id; Cloudflare HTML error pages handled; a 30 s guard when generation gets no response; an offline page for routes never opened.
- **Browser error reporting** (`POST /api/client-error`, `CLIENT_ERROR_REPORTING`): validated, PII-redacted, logs only.
- **Build identity:** `/api/health` and `/api/config` report version and commit.
- **Release pipeline like the portfolio:** commits from GitHub Desktop with a pre-commit hook (secrets + tests); Cloudflare Workers Builds deploys; `ci.yml` runs gitleaks, `npm audit`, Semgrep, unit, Playwright (Chromium, Firefox, WebKit, Pixel 7, iPhone 14) with axe, and Lighthouse budgets; `smoke.yml` checks the deployed commit and runs daily; a manual deploy fallback.
- Tests: 16 unit (68 total), 43 end-to-end scenarios (180 runs across browsers), `scripts/smoke.sh` (32 checks), [TESTING.md](docs/TESTING.md) with the release testing policy.

### Changed
- **Cloudflare observability:** Workers Logs and traces enabled for 100% of requests and persisted, invocation logs and Workers Issues on, query strings kept.
- A database failure returns 503 `storage_unavailable` with `Retry-After` instead of 500.
- Hover/focus prefetch of guides; `modulepreload` of the app script; reserved layout height (CLS 0).
- `upgrade-insecure-requests` is sent only in production.
- Service worker caches renamed (`v2`) so visitors pick up the new UI.

### Fixed
- In-page and evidence links had no `href` (OA-15); nested links inside `<summary>` (OA-16); a slow page could overwrite a newer one (OA-17); offline navigation to an unopened page showed JSON (OA-18); a hung request took ~47 s to fail (OA-19); database outages looked like crashes (OA-20). Mobile filter chips caused horizontal scrolling; the nav showed both mobile and desktop labels.

### Security
- Security testing on every release: gitleaks (commit + CI history), Semgrep, production dependency audit, security unit and end-to-end suites in all browser engines, smoke checks on headers and refusals (see [SECURITY.md](SECURITY.md#security-testing-on-every-release)). New threat T15 (client error endpoint).
- Normal deploys no longer need a Cloudflare token in GitHub.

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
