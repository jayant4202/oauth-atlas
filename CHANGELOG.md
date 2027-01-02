# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [2.2.0] - 2027-01-02

Fixes from five persona testers, one of them an attacker. Ready-made guides only: no guide fact changed.

### Security
- One visitor could put a public *Needs re-check* notice on any guide. It now takes three (`FEEDBACK_RECHECK_THRESHOLD`, was 1), and one IPv6 network counts as one visitor, also for daily run limits (OA-70).
- CI runs exact, checked versions of its actions, the Semgrep image and gitleaks. `ws` 8.23.4 removes four high-severity advisories in development tools (OA-78).

### Added
- Search understands other names and addresses ("Gmail API", "Microsoft Teams", `mail.google.com`), spacing and sentences, and suggests a guide after a typing mistake. The list is in `src/aliases.js` (OA-68).
- *Clear progress* on a guide. A link back to a run you left.
- Each guide link has its own title and description when shared.

### Changed
- Footer: copyright, legal links and the version number only. `RELEASE_NOTES_URL` is gone.
- "Review only to be listed" is now "Review not always needed", with when it applies. Difficulty has four dots, one per level (OA-73).
- The `/` shortcut is gone: a single-key shortcut that can't be turned off fails WCAG 2.1.4.
- The offline page cache is now `oa-shell-v4`. Saved guides are kept.

### Fixed
- Opening a guide's Markdown, or a Wi-Fi sign-in page, could replace every saved page (OA-69).
- Step progress was lost on a new guide version or with two tabs open, and damaged data stopped the page (OA-71).
- Feedback on an older version counted against the current one. *Generate* worked before the human check was passed (OA-76).
- The library waited up to 17 seconds for a slow settings request (OA-72).
- An answer that isn't the site's data showed a code error that *Try again* couldn't clear (OA-72).
- Addresses with capitals, a final slash or a missing version said "No guide". Sharing an older version shared the current one (OA-74).
- Keyboard focus, high contrast and heading problems (OA-75). Dead ends after a failed run (OA-76). Codes in the Markdown copy (OA-77).

## [2.1.1] - 2026-12-27

### Changed
- **Licence:** proprietary, all rights reserved, the same policy as the portfolio and the other prototypes. Replaces the MIT License in LICENSE, README, `package.json` and the `/licence` page (OA-66). Versions before 2.1.1 were offered under MIT.

### Fixed
- The post-deploy test LIVE-PG-02 failed on v2.1.0 although the site was right (OA-67).

## [2.1.0] - 2026-12-27

Generation is always visible, and shown switched off when it's off. The footer is one line.

### Added
- Pages for the licence, privacy and disclaimer, linked side by side in the footer.

### Changed
- When generation is off, the menu link, the form and the *Generate* buttons stay visible but switched off, with the reason. In 2.0.0 they were removed (OA-64).
- The footer's three paragraphs moved to the new pages. Footer height: 224 to 60 px on desktop, 410 to 130 px on a phone (OA-65).

## [2.0.0] - 2026-12-26

Redesigned interface, and the site no longer offers to generate guides when it can't.

### Added
- Free key check (OA-13): the site asks Anthropic to count the tokens of one word, stores only the result, and treats generation as unavailable unless a recent check passed. Migration `0003` (additive); settings `KEY_CHECK_*`. TC-KEY-01..10.
- Library: providers compared line by line with range bars and a drawing of each approval gate; sort by gate; search as you type, including pasted web addresses.
- Guide: the decision first, then the steps. Evidence opens in place under each step. Section navigation, *Share or save* menu, notice on older versions.
- States for generation unavailable, limit reached, connection dropped, page not found.
- Tests: tablet project; every state at ten sizes in both themes; the main journey; old addresses; Back and Forward; a check that every fact, claim, label and source is on the page (E2E-RD-01..18).

### Changed
- When generation is unavailable, nothing offers it: menu, search, missing guides, guide pages and `/new`.
- One term each for provider, OAuth app and guide. Claims show words such as "Evidence: 1 sourced" instead of codes such as "c3".
- An unknown page address answers with the site's own page and status 404. Other clients still get the JSON 404.
- Offline cache names are now `oa-shell-v3` and `oa-data-v3`, so nobody gets a mix of old and new files.

### Removed
- Number tiles, provider cards and the *See more* dialog, the six run boxes, `bg-agents.svg`, gradients and glows.

### Fixed
- The 18 issues of the interface audit (OA-45 to OA-61, and OA-13's invitations).
- Run pages no longer scroll sideways on a 320 px screen with a wide system font (OA-62).

## [1.4.2] - 2026-12-26

Documentation release. Nothing visible changes except where the footer's version link points.

### Added
- `docs/README.md` and an index for each section, `PRIVACY.md` and `SOURCES.md`.
- `npm run check:docs`, also in CI: links, indexes, record order and rollback plans.
- Rollback plans for 1.0.0 to 1.2.0, which had none.

### Fixed
- TC-FR-02 failed on every CI run after 10 December 2026, because it used a fixed date while the database stamps the real one. This is why every dependency update failed CI (OA-44).

### Changed
- Documents moved to `docs/product/` and `docs/engineering/`, the layout every project now shares. All links, code comments and the footer's version link follow.

## [1.4.1] - 2026-12-10

Security patch: fixes the code-scanning alert raised on the v1.4.0 commit. No change for visitors.

### Security
- **Fixed CodeQL alert #2 (`js/regex-injection`, high) in `scripts/add-logo.mjs` (OA-43).** `logo:add --force` built a regular expression from the slug given on the command line. The slug was already restricted to `a-z`, `0-9` and `-`, and the script runs only on a maintainer's machine (it is not part of the deployed Worker), so it was not exploitable; the row is now matched by comparing the table cell as text. TC-LOGO-08.

### Operations
- Production deploy command is now `npm run deploy:ci`: migrations are applied on every deploy, and a failed migration stops it (OA-25). Branch previews use `npx wrangler versions upload` (OA-22). Dashboard settings, set by the owner.

### Changed
- The Markdown export finds the longest backtick run with a plain loop instead of a dynamic regular expression spread into `Math.max`, which could exceed the argument limit on very large text. Same output (TC-MD-03/04).

## [1.4.0] - 2026-12-10

"Trust at scale": guides now re-check themselves, readers can flag them for re-research, every run has a cost ceiling, plus a theme picker, a spacing fix and a security fix.

### Security
- **Fixed CodeQL alert #1 (`js/incomplete-sanitization`, CWE-116) in the Markdown export.** `esc()` escaped `|` but not the backslash, so agent text ending in `\` could undo the escape and break a table. Markdown is now escaped by context: text escapes the backslash first, then `| [ ] \` * _` and `< >`; inline code and fenced drafts use a fence longer than any backtick run inside; links accept only `https` URLs and percent-encode characters that could end the link. TC-MD-03/04.
- **A link to `/new?q=…` no longer starts a paid run.** Opening the page from a pasted or cross-site link only fills in the form; the run starts when the visitor presses the button (or uses the search box / "Generate" buttons inside the app). Before, anyone could make a visitor's browser use their daily run by sending them a link. E2E-GN-01.
- **Probe timeouts now cover the response body**, so a provider that trickles bytes can't hold a probe (and the run) open. TC-FIX-04.

### Added
- **Freshness job (N1).** The daily cron re-runs the stored live checks of guides not checked for 7 days (3 guides per run; no model calls, no cost). A check that moves between pass and fail opens a *needs re-check* item; moves to or from "inconclusive" (rate limits, bot walls) are ignored; if the checks recover, the item closes itself. Results are kept in the new `freshness_checks` table. Config `FRESHNESS_ENABLED`, `FRESHNESS_INTERVAL_DAYS`, `FRESHNESS_GUIDES_PER_RUN`, `FRESHNESS_PROBES_PER_GUIDE`. TC-FR-01..05.
- **Feedback → re-check queue (N2).** "Something's wrong" or "Outdated" from `FEEDBACK_RECHECK_THRESHOLD` distinct visitors (default 1) queues the guide in the new `recheck_queue` table. The guide shows a **Needs re-check** notice and its library card a *needs re-check* tag until a new version is published. TC-FB-01..03, E2E-RC-01.
- **Per-run token budget (N3, closes OA-L2).** `RUN_TOKEN_BUDGET` (default 500,000 input + output tokens, clamped 20,000–5,000,000) is checked before every model call, including `pause_turn` continuations, and no call asks for more output than the budget has left. A run that hits it stops with `budget_exceeded` and the visitor's run is refunded. Tokens used are recorded in the guide's `meta.tokens_used`. TC-BUD-01..03.
- **Logos for promoted guides (N4).** `npm run logo:add -- <slug> <file.svg> --source "…" --licence <licence>` validates the SVG, accepts only MIT, CC0-1.0, Public domain, Apache-2.0 or CC-BY-4.0, and records it in `public/logos/SOURCES.md`. The build now fails if a logo has no SOURCES row (or an unlisted licence), or a row has no file. TC-LOGO-06/07.
- **Colour themes: Dark (default), Light and System.** A theme button in the header opens a three-option menu (keyboard: arrows, Home/End, Esc). The choice is stored on this device only and applied before first paint by a small same-origin script (`/theme.js`), so there's no flash and the CSP stays strict. Print is always light. E2E-TH-01..04, E2E-A11Y-02 (axe in the light theme).
- Migration `0002_freshness_and_recheck.sql` (additive: two tables, three indexes).
- Tests: 20 unit (98 total) and 11 end-to-end tests (55 runs across 5 browser projects; 290 in total).

### Changed
- **Footer version shows the semantic version only** (`v1.4.0`); the commit moved to the tooltip and stays in `/api/health`.
- **Spacing.** Fixed `.wrap` overriding `main`'s padding, which left content flush under the header and against the footer; spacing now follows one scale (4–64 px tokens) across the hero, stats, filters, cards and footer. E2E-LY-01.
- `/api/guides` adds `needs_recheck`; `/api/guides/:slug` adds `recheck` (`{ reasons, since }` or `null`); feedback responses add `queued`.
- Re-running the seed is now an upsert: it keeps feedback, freshness history and re-check items, and never unpublishes a newer (generated) version. Before, it deleted and re-inserted version 1, which cascaded and deleted its feedback. TC-FIX-02.
- `npm run dev:e2e` starts from an empty local database every time, so end-to-end runs don't depend on leftovers.
- The default theme is now dark for everyone (it followed the OS before).

### Fixed
- `HEAD` on `/api/guides`, `/api/guides/:slug`, `/api/config` and `/api/runs/:id` answered 405 although the `Allow` header listed it. TC-FIX-01.
- A withdrawn guide version could still be served by asking for its version number. TC-FIX-03.
- A malformed anchor (e.g. `/g/github#%E0`) threw in the router, showed the error view and was reported as a client error; the page now renders normally.
- The library's "Longest approval wait" showed "≤ 1 day" when the library was empty (`Math.max()` of nothing).
- Labels with several underscores (`third_party`, phases) only had the first one replaced.
- A Checker reply without an `issues` list could crash the revision loop.
- After feedback queues a re-check, the guide reloads fresh instead of showing a copy from the 60-second HTTP cache.
- Opening the theme menu while a page was still loading lost keyboard focus when the load finished (the router moved focus to the content). Focus now stays in the menu or an open dialog (OA-42).

## [1.3.1] - 2026-12-09

Listed on jayantgoswami.com, with post-deploy testing and a rollback plan for every release.

### Added
- **Post-deploy live browser suite** (`tests/live/`, `npm run test:live`, `playwright.live.config.js`): every page on the deployed Worker in Chromium, Firefox, WebKit, iPad, Pixel 7 and iPhone 14, plus a throttled slow-mobile network. Checks rendering, console and CSP errors, overflow, consistent header/footer, logos and card alignment, *See more*, Markdown export, security headers and trace IDs, API health, refusals, and axe. Read-only (never starts a paid run) and paced under the per-visitor API rate limit. Runs in `smoke.yml` after the smoke test on every deploy and daily (LIVE-PG/FT/SEC/A11Y/NET).
- **Rollback plan** ([docs/engineering/ROLLBACK.md](docs/engineering/ROLLBACK.md)): when to roll back, Worker rollback, kill switches, what a rollback doesn't undo (D1, secrets, dashboard settings), verification and record-keeping. Every release's notes in VERSION-HISTORY now carry a *Rollback* section.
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
- **[Version history](docs/engineering/VERSION-HISTORY.md)**: product-style release notes per version, linked from the footer version (`RELEASE_NOTES_URL`, https only).
- Smoke test checks a provider logo is served (33 checks; 34 with TLS).
- Tests: TC-LOGO-01..05, TC-UI-08..10, TC-CFG-05 (77 unit), E2E-FT-12..15 (200 end-to-end runs).

### Changed
- **Consistent cards:** same anatomy and fixed-height regions (title ≤ 2 lines, summary ≤ 3 lines) so cards in a row match and their facts line up; the card is an `<article>` whose title link covers it, so clicking anywhere still opens the guide.
- **Footer** shows only the mandatory disclosures (AI-generated content, no affiliation/trademarks, privacy) and the version.
- **Documentation:** `TESTING.md`, `TESTCASES.md` and `TEST-RESULTS.md` merged into one [TESTING.md](docs/engineering/TESTING.md) (strategy, catalogue, results). The [roadmap](docs/product/ROADMAP.md) is rewritten as a product roadmap (vision, metrics, Now/Next/Later, enhancements, bug fixes, risks).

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
- Tests: 16 unit (68 total), 43 end-to-end scenarios (180 runs across browsers), `scripts/smoke.sh` (32 checks), [TESTING.md](docs/engineering/TESTING.md) with the release testing policy.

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
