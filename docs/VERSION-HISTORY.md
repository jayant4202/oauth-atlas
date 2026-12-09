# Version history

Release notes written for people who use, run or decide on OAuth Atlas. Each version explains **why** it shipped, **what changed for users**, what changed for operators, the quality evidence behind it and what was still open at release.

[CHANGELOG.md](../CHANGELOG.md) is the terse, line-per-change record (Keep a Changelog format) that engineers scan. This document is the narrative companion and the target of the version link in the site footer. Both are updated in the same commit as every release.

**Versioning:** [Semantic Versioning](https://semver.org/). MAJOR for breaking API or data changes, MINOR for new user-visible capabilities, PATCH for fixes only. Each release is tagged `vX.Y.Z` on `oauth-atlas-main`; production reports its version and commit at `/api/health` and in the site footer.

## Release index

| Version | Date | Theme | Type | Code | Test results |
|---|---|---|---|---|---|
| [1.3.1](#131--on-the-portfolio-tested-after-every-deploy) | 2026-12-09 | On the portfolio, tested after every deploy | Patch | pending your commit | [Part 3 → v1.3.1](TESTING.md#v131-2026-12-09) |
| [1.3.0](#130--brand-clarity-and-readability) | 2026-12-08 | Brand clarity and readability | Minor | `eb7b7a0` | [Part 3 → v1.3.0](TESTING.md#v130-2026-12-08) |
| [1.2.0](#120--polished-ui-resilience-and-a-real-release-pipeline) | 2026-12-08 | Polished UI, resilience, release pipeline | Minor | PR #4 (`3d14663`) | [v1.2.0](TESTING.md#v120-2026-12-08) |
| [1.1.1](#111--fix-the-post-deploy-smoke-test) | 2026-12-08 | Fix post-deploy smoke test | Patch | PR #3 (`e0ce306`) | covered by v1.2.0 run |
| [1.1.0](#110--works-on-bad-networks-and-phones) | 2026-12-08 | Works on bad networks and phones | Minor | `74a1dd6` | [v1.1.0](TESTING.md#v110-2026-12-08) |
| [1.0.0](#100--first-public-release) | 2026-12-08 | First public release | Major | `2042536`, deploy `e4d5d18` | [v1.0.0](TESTING.md#v100-2026-12-08) |

---

## 1.3.1 — On the portfolio, tested after every deploy

**Why this release.** OAuth Atlas is now featured on jayantgoswami.com (portfolio v1.7.0: a case study, a demo card and a home-page card), and it is being submitted for review. A reviewer may arrive from any browser, device or network, so a passing local test run is no longer enough: the deployed site itself has to be checked after every deploy, and every release needs a written way back.

**What changed for users**
- Nothing visible changes in the library or guides. The privacy disclosure in the footer now says that Cloudflare Web Analytics counts visits without cookies, which was already happening.
- The generation page reads "Limit: 1 new guide per visitor per day" (the review-period cap).

**What changed for operators**
- **Live browser suite after every deploy.** `smoke.yml` now runs a second job that drives the deployed Worker in six browser and device profiles and on a throttled slow-mobile connection (LIVE-* tests). It never starts a generation run, so it costs nothing, and it is paced to stay under the per-visitor API rate limit instead of bypassing it.
- **Run caps** for the review period: 1 run per visitor per day, 10 per day site-wide (was 3 and 40), roughly $10–30 a day at most.
- **New config** `WEB_ANALYTICS` (production `true`): lets Cloudflare's cookieless analytics beacon through the CSP, and nothing else.
- **[ROLLBACK.md](ROLLBACK.md)**: the standing rollback procedure. Each release below now has its own rollback section.
- No database migration; no new secrets.

**Security and privacy.** The CSP change is the narrowest possible: one script host and one connect host, only when `WEB_ANALYTICS` is on, with no `unsafe-inline` or `unsafe-eval` (TC-SEC-06). The live suite also found that Cloudflare's bot-detection snippet (Bot Fight Mode) is injected inline on the custom domain and blocked by the CSP; that is expected and harmless, because its content changes per request and can't be allowed by hash (OA-26, accepted). Cloudflare Web Analytics sets no cookies and stores no IP addresses.

**Quality.** Unit 78/78 (1 new); end-to-end 200 passed, 0 failed across 5 browser projects; live suite 68 passed, 0 failed against the release build (6 profiles + slow network), and against production before release it failed only on the beacon issue this release fixes (OA-27); Lighthouse 100 on all 4 audited pages, CLS 0; `npm audit --omit=dev` 0. Details: [TESTING.md → v1.3.1](TESTING.md#v131-2026-12-09).

**Known issues at release.** OA-13, OA-22, OA-25 unchanged; OA-26 accepted. Live generation still hasn't been run end to end in production (TC-M-05).

**Rollback.** Return to **1.3.0** (Workers & Pages → oauth-atlas → Deployments → the 1.3.0 version, commit `eb7b7a0` → Rollback), then revert the 1.3.1 commit in GitHub Desktop. Effects: the beacon is blocked again (console error only), the run caps return to 3 per visitor and 40 a day, and the footer wording reverts. Nothing in D1 changes. The live-suite workflow job lives in the repository, so it stays until the revert is pushed; against 1.3.0 it fails on OA-27, which is expected. See [ROLLBACK.md](ROLLBACK.md).

---

## 1.3.0 — Brand clarity and readability

**Why this release.** Visitors scan the library to find one provider fast. Text-only monograms ("M3") made that slower than it needed to be. Long provider names wrapped to four lines and pushed the facts out of line, and a summary cut off after three lines could only be read by opening the full guide. The footer mixed navigation with legal text, and adding real logos made a trademark disclosure mandatory.

**What changed for users**
- **Provider logos** on every card and guide header, on a uniform white tile so every card looks the same in light and dark themes. Guides without a logo, including newly generated ones, keep the coloured monogram, and a logo that fails to load falls back to it automatically.
- **Consistent cards.** Every card has the same anatomy and fixed-height regions (title up to 2 lines, summary up to 3), so cards in a row are the same height and their facts line up.
- **See more.** When a title, category or summary is cut off, a *See more* button opens the whole card in a dialog: full name, full summary, facts, evidence counts and *View guide*. Esc, the close button or a click outside closes it and returns focus to the button. Clicking anywhere else on the card still opens the guide, as before.
- **Background with a developer / agentic feel** on every page: a faint dot grid, soft glows and an agent-workflow graph, faded behind text so contrast is unchanged. It's switched off for print and Windows high-contrast mode.
- **A clean footer** with only the mandatory disclosures (AI-generated content, no affiliation and trademarks, privacy) and the version, which opens these release notes.

**What changed for operators**
- New config: `PROVIDER_LOGOS` (default `true`) and `RELEASE_NOTES_URL` (https only; defaults to this file on GitHub).
- New assets: `public/logos/<guide-slug>.svg` with provenance and licences in `public/logos/SOURCES.md` (public domain, MIT or CC0), and `public/bg-agents.svg`. The build validates every logo (no scripts, handlers, external references or `url()`, viewBox required, ≤ 12 KB) and fails on a bad file.
- API: `GET /api/guides` items and `GET /api/guides/:slug` now include `logo` (a hashed same-origin path, or `null`). This is additive and backward compatible.
- Documentation: the three testing documents are merged into [TESTING.md](TESTING.md) (strategy, catalogue, results). This version history is new, and the roadmap is rewritten as a product roadmap.
- No database migration.

**Security and privacy.** Logos are bundled and served from the Worker itself: no third-party image requests, no change to the CSP. The UI accepts a logo only if it's one of this site's `/logos/` paths (TC-LOGO-05). The footer's privacy disclosure matches what is logged: a hashed visitor ID, never the IP address.

**Quality.** Unit 77/77 (9 new); end-to-end 200 passed, 0 failed across 5 browser projects (20 new runs); 0 serious accessibility violations, including in the new dialog; Lighthouse 100/100/100/100 on all 4 audited pages with CLS 0. Details: [TESTING.md → v1.3.0](TESTING.md#v130-2026-12-08). Regression: every v1.2.0 test still passes unchanged except E2E-SEC-04, whose "no images" rule became "only bundled logo images".

**Known issues at release.** OA-13 (unintended API key secret), OA-22 (Cloudflare branch-preview build command), OA-25 (production deploy command skips migrations). See [ISSUES.md](ISSUES.md).

**Rollback.** Stateless front-end and API-additive change: roll back to the v1.2.0 deployment in Cloudflare (Deployments → Rollback). No data to revert.

---

## 1.2.0 — Polished UI, resilience and a real release pipeline

**Why this release.** The site worked, but it didn't yet feel like a product: cards were dense, errors were generic and releases depended on ad-hoc steps. Releases also needed to be committed by the owner in GitHub Desktop, matching the portfolio site.

**What changed for users**
- **Redesigned library and guide pages:** cards with hands-on time, approval wait, gate and a difficulty meter at a glance; an evidence bar; search hero with stats; filter chips with counts; sort; filters kept in the URL; a `/` shortcut; helpful empty state. Guides gained an "On this page" menu, copy/download Markdown, print, numbered phases and a progress bar. Lighthouse 100 on every page.
- **Every kind of failure explained:** offline, timeouts (with a "connection seems slow" hint), network drops, rate limits, Cloudflare error pages and database outages, each with *Try again* and a reference id. Dropped live-generation streams fall back to polling; never-visited pages offline show a plain offline page.

**What changed for operators**
- Release flow: commit in GitHub Desktop (pre-commit hook: secrets and unit tests) → GitHub Actions gates (gitleaks, audit, Semgrep, unit, Playwright on 5 browser projects with axe, Lighthouse) → Cloudflare Workers Builds deploys `oauth-atlas-main` → smoke test confirms the deployed commit (and daily).
- `/api/health` and `/api/config` report version and commit; browser errors are reported to `/api/client-error` (redacted, logs only; `CLIENT_ERROR_REPORTING`). Database failures return 503 `storage_unavailable` with `Retry-After`.
- Cloudflare observability: logs and traces for 100% of requests, persisted; invocation logs and Workers Issues on.

**Quality.** 68 unit tests; 180 end-to-end runs passed (35 intentional skips); 0 serious accessibility violations; Lighthouse 100/100/100/100 on 4 pages; production smoke 33/33 after deploy. Six defects found by the new suites and fixed (OA-15 to OA-20).

**Known issues at release.** Signed-commit rule blocked Desktop commits (OA-21, resolved by the owner before merge); preview builds failed on a Cloudflare default command (OA-22).

---

## 1.1.1 — Fix the post-deploy smoke test

**Why.** The first automated deploy succeeded, but the smoke test reported 403: the zone's bot protection blocks GitHub-hosted runners on the custom domain.

**What changed.** The smoke test targets the workers.dev address of the same Worker (configurable `SMOKE_BASE_URL`); the custom-domain check became a warning. No user-visible change. Fixes OA-14.

---

## 1.1.0 — Works on bad networks and phones

**Why.** Developers read guides on the move and on flaky connections; a failed request or dropped stream lost their place or their generated guide.

**What changed for users**
- Offline support: guides you've opened stay readable offline (marked as a saved copy); offline banner; installable web app.
- Requests time out and retry; a stalled or dropped live run recovers by polling, so the result isn't lost.
- Mobile layout pass: one-line header, stacked search, 44 px touch targets, scroll hints on tables, safe-area support; high-contrast and reduced-motion support.
- Provider (Anthropic API) failures are explained plainly, and runs that fail through no fault of the visitor don't count toward their daily limit.

**What changed for operators.** First CI/CD (test → migrate → deploy → smoke), Dependabot, 405 with `Allow` for wrong methods, immutable caching for hashed assets. 52 tests.

---

## 1.0.0 — First public release

**Why.** Shipping an OAuth app means navigating opaque provider reviews with unpredictable waits. OAuth Atlas answers "how hard is it, how long will approval take, what can block me, and what can an agent do for me?" with evidence for every claim.

**What shipped**
- Multi-agent maker–checker pipeline: Researcher (web search and fetch) → grounding check → Prober (deterministic, SSRF-guarded HTTP checks) → Writer (maker, structured output) → evidence gate (code) → Checker (can only lower a claim's status), with a bounded revision loop; live progress over SSE and a shareable run log.
- Curated library of 9 providers (GitHub, Gmail, HubSpot, LinkedIn, Microsoft 365, Notion, Salesforce, Slack, Zoom) covering every difficulty level and 5 gate types; every claim labelled tested, sourced or uncertain.
- Guide pages with step checklists (agent vs you), scopes, nuances, blockers, drafts, evidence and sources; Markdown export.
- Security and privacy by default (strict CSP, same-origin writes, rate limits and daily caps, PII redaction, rotating visitor pseudonyms); W3C tracing and request logs; versioned D1 schema with a data dictionary.

**Quality.** 47/47 automated tests; a source spot-check corrected three claims before launch (see [VERIFICATION.md](VERIFICATION.md)).
