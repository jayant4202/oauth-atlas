# Version history

Release notes written for people who use, run or decide on OAuth Atlas. Each version explains **why** it shipped, **what changed for users**, what changed for operators, the quality evidence behind it and what was still open at release.

[CHANGELOG.md](../../CHANGELOG.md) is the terse, line-per-change record (Keep a Changelog format) that engineers scan. This document is the narrative companion. Both are updated in the same commit as every release.

**Versioning:** [Semantic Versioning](https://semver.org/). MAJOR for breaking API or data changes, MINOR for new user-visible capabilities, PATCH for fixes only. Each release is tagged `vX.Y.Z` on `oauth-atlas-main`; production reports its version and commit at `/api/health`, and the version in the site footer.

## Release index

| Version | Date | Theme | Type | Code | Test results |
|---|---|---|---|---|---|
| [2.2.0](#220--found-by-people-who-tried-to-break-it) | 2027-01-02 | Fixes from five persona testers | Minor | pending your commit | [Part 3 → v2.2.0](TESTING.md#v220-2027-01-02) |
| [2.1.1](#211--proprietary-licence) | 2026-12-27 | Proprietary licence, as on the portfolio | Patch | `272404d` | [Part 3 → v2.1.1](TESTING.md#v211-2026-12-27) |
| [2.1.0](#210--off-not-hidden) | 2026-12-27 | Generation always visible; compact footer | Minor | `98acfdc` | [Part 3 → v2.1.0](TESTING.md#v210-2026-12-27) |
| [2.0.0](#200--know-in-a-minute-then-follow-the-route) | 2026-12-26 | Redesigned interface; generation offered only when it works | Major | PR #13 (`e0c5191`) | [Part 3 → v2.0.0](TESTING.md#v200-2026-12-26) |
| [1.4.2](#142--documents-in-one-shared-layout) | 2026-12-26 | Documents in one shared layout | Patch | `70e13ea` | [Part 3 → v1.4.2](TESTING.md#v142-2026-12-26) |
| [1.4.1](#141--security-patch-for-the-logo-script) | 2026-12-10 | Security patch for the logo script (CodeQL #2) | Patch | `1d0553b` | [Part 3 → v1.4.1](TESTING.md#v141-2026-12-10) |
| [1.4.0](#140--trust-at-scale) | 2026-12-10 | Trust at scale: freshness, feedback queue, cost ceiling, themes | Minor | `af22dc1` | [Part 3 → v1.4.0](TESTING.md#v140-2026-12-10) |
| [1.3.1](#131--on-the-portfolio-tested-after-every-deploy) | 2026-12-09 | On the portfolio, tested after every deploy | Patch | `f9b1fb5` | [Part 3 → v1.3.1](TESTING.md#v131-2026-12-09) |
| [1.3.0](#130--brand-clarity-and-readability) | 2026-12-08 | Brand clarity and readability | Minor | `eb7b7a0` | [Part 3 → v1.3.0](TESTING.md#v130-2026-12-08) |
| [1.2.0](#120--polished-ui-resilience-and-a-real-release-pipeline) | 2026-12-08 | Polished UI, resilience, release pipeline | Minor | PR #4 (`3d14663`) | [v1.2.0](TESTING.md#v120-2026-12-08) |
| [1.1.1](#111--fix-the-post-deploy-smoke-test) | 2026-12-08 | Fix post-deploy smoke test | Patch | PR #3 (`e0ce306`) | covered by v1.2.0 run |
| [1.1.0](#110--works-on-bad-networks-and-phones) | 2026-12-08 | Works on bad networks and phones | Minor | `74a1dd6` | [v1.1.0](TESTING.md#v110-2026-12-08) |
| [1.0.0](#100--first-public-release) | 2026-12-08 | First public release | Major | `2042536`, deploy `e4d5d18` | [v1.0.0](TESTING.md#v100-2026-12-08) |

---

## 2.2.0 — Found by people who tried to break it

**Why this release.** Five AI testers played visitors, from a beginner to an attacker. Two of the worst problems were found by more than one of them: search denied guides that exist, and one person could put a public warning on any guide.

**What changed for users**
- Search finds "Gmail API", "Microsoft Teams", `mail.google.com`, "git hub" or a whole sentence, and asks "Did you mean…?" after a typing mistake.
- Ticked steps survive a new version of the guide and a second tab. They can be cleared in one go, and the page says so if the browser isn't saving them.
- Public Wi-Fi sign-in pages no longer break the site or its saved copies. The first guide opened is readable offline.
- A guide says when its review applies. Microsoft 365 used to say a review was only for being listed, which its own steps contradicted.
- Focus stays where it should for keyboard users, and fields have a visible edge, also in high contrast.
- A run that was left can be found again, and every failed run has a way forward.
- The footer shows the copyright, the legal links and the version number.

**What changed for operators**
- `FEEDBACK_RECHECK_THRESHOLD` is 3 in production (was 1). Guides already flagged stay flagged until dismissed or republished.
- `RELEASE_NOTES_URL` is gone. Other names for providers live in `src/aliases.js`.
- One IPv6 network (/64) counts as one visitor. Visitor IDs change once on deploy for IPv6 visitors.

**Optimised.** The separate release-link setting, its validation and the single-key shortcut are removed.

| | v2.1.1 | v2.2.0 |
|---|---|---|
| JavaScript | 81,900 bytes (27,900 compressed) | 91,691 bytes (31,265 compressed) |
| Styles | 26,148 bytes (6,423 compressed) | 26,891 bytes (6,504 compressed) |

JavaScript grew by about 3.4 KB compressed, mostly search and recovery. Each guide page now costs one small database read for its title; if that fails, the page still opens.

**Quality.** See [TESTING.md → v2.2.0](TESTING.md#v220-2027-01-02).

**Known issues at release.** OA-79: some time estimates don't add up with their steps, which needs research. OA-13, OA-L1, OA-26 and DEP-001 as before.

**Rollback.** Return to **2.1.1** (Deployments → the 2.1.1 version, commit `272404d` → Rollback), then revert the 2.2.0 commit. Effects: every fix above is undone, one visitor can flag a guide again, and the footer's version link returns. Progress saved in browsers is kept, because its format didn't change. No database, secret or dashboard setting changes.

## 2.1.1 — Proprietary licence

**Why this release.** The owner's work is proprietary, all rights reserved. This repository had carried the MIT License since 1.0.0 by mistake, and 2.1.0 announced it on a page.

**What changed for users.** The licence page carries the proprietary terms: view the code and use the site for personal evaluation; anything else needs a paid written licence.

**What changed for operators.** Nothing. LICENSE, README, `package.json` and SOURCES say the same, and a test keeps them that way.

**What it can't undo.** Anyone who took a copy of a version before 2.1.1 received it under MIT and keeps those terms for that copy. Old commits and tags still show the MIT file.

**Optimised.** The licence page has one source, the LICENSE file, compared word for word by a test.

**Quality.** See [TESTING.md → v2.1.1](TESTING.md#v211-2026-12-27).

**Known issues at release.** OA-13, OA-L1, OA-26 and DEP-001 as before.

**Rollback.** Prefer a fix over a rollback: **2.1.0** (commit `98acfdc`) shows the MIT text on `/licence` again. If 2.1.1 is broken, return to **2.0.0** (commit `e0c5191`), which has no licence page, and keep the new LICENSE file in the repository. No database, secret or setting changes.

## 2.1.0 — Off, not hidden

**Why this release.** Generating a guide is the point of the product. Version 2.0.0 removed it from the site whenever it couldn't run, so visitors never learned it exists.

**What changed for users**
- *Generate a guide* is always in the menu. While generation is off, the page explains how it works, says it's switched off, and shows the form disabled, with the ready guides below.
- A search with no match, and every guide, show the action switched off instead of leaving it out.
- The footer is one line on desktop. Licence, Privacy and Disclaimer are links side by side, each with its own page.

**What changed for operators.** Nothing to set. Generation still turns on and off by itself with the free key check, and the server still refuses runs while it's off. To keep it off even with a working key, set `GENERATION_ENABLED` to `"false"`.

**Optimised**

| | v2.0.0 | v2.1.0 |
|---|---|---|
| Footer, desktop | 224 px | 60 px |
| Footer, 375 px phone | 410 px | 130 px |
| JavaScript | 76,849 bytes (25,873 compressed) | 80,514 bytes (27,490 compressed) |

JavaScript grew by the text of the three new pages. The separate "generation unavailable" page is gone: one page now serves both states.

**Quality.** See [TESTING.md → v2.1.0](TESTING.md#v210-2026-12-27). Not tested: real phones and a live run.

**Known issues at release.** OA-13, OA-L1, OA-26 and DEP-001 as before.

**Rollback.** Return to **2.0.0** (Deployments → the 2.0.0 version, commit `e0c5191` → Rollback), then revert the 2.1.0 commit. Effects: generation is hidden again while it's off, the tall footer returns, and `/licence`, `/privacy` and `/disclaimer` answer 404. No database, secret or setting changes.

## 2.0.0 — Know in a minute, then follow the route

**Why this release.** The answers were there but hard to reach: on a phone the first provider came after a full screen of introduction, a guide's first step after 2,110 px, and the Google Workspace guide ran to 18 screens. The site also invited visitors to generate guides although every run failed (OA-13).

**What changed for users**
- **Library.** Nine providers on one screen, one line each: difficulty, your time, what blocks you and the provider's wait. The gate drawing and the bars are drawn from the guide's own data.
- **Guide.** It opens with the decision, then the steps. Each step says who does it and how well it's supported. Everything else is one tap away and nothing was removed.
- **Evidence.** The label, note and source links open where the claim is used.
- **Honest about generation.** When it can't work, the site says the provider isn't covered yet and shows the guides that are.
- Saved progress, theme and feedback carry over. Old links work, including links to sections and claims.

**What changed for operators**
- **Database migration `0003`** (additive): table `service_status`, one row. `npm run deploy:ci` applies it.
- **Key check.** Runs in the daily cron, and in the background when a visitor arrives and the last answer is over a day old. Token counting is free. It can't tell whether the account has credit. A new key is noticed within about an hour.
- **Settings:** `KEY_CHECK_ENABLED`, `KEY_CHECK_INTERVAL_HOURS`, `KEY_CHECK_RETRY_MINUTES`, `KEY_CHECK_GRACE_HOURS`, `KEY_CHECK_TIMEOUT_MS` ([SETUP](SETUP.md#configuration)).
- API formats, agent pipeline, evidence rules, limits and budgets are unchanged. `/api/config` answers `enabled: false, reason: "not_configured"` when the key doesn't work, values it already had.

**Why a major version.** No API or stored data breaks. The whole interface is replaced, so the number says so.

**Optimised**

| | v1.4.2 | v2.0.0 |
|---|---|---|
| CSS | 38,604 bytes (9,318 compressed) | 26,074 bytes (6,417 compressed) |
| JavaScript | 72,988 bytes (23,589 compressed) | 76,849 bytes (25,873 compressed) |
| Library on a 375 px phone | 5,347 px, 6.6 screens | 2,968 px, 3.7 screens |
| Google Workspace guide on a 375 px phone | 14,856 px, 18.3 screens | 3,790 px, 4.7 screens |
| Lighthouse, phone and desktop, four pages | 100 in every category, layout shift 0 | the same |

JavaScript grew because it now covers nine more states; CSS shrank by a third and one background image is gone.

**Quality.** See [TESTING.md → v2.0.0](TESTING.md#v200-2026-12-26). Not tested: real phones and a live run.

**Known issues at release.** OA-13 stays open until the owner removes or replaces the key; visitors are no longer affected. Cloudflare's branch builds fail until preview builds are turned off; production builds are not affected (OA-63). OA-L1, OA-26 and DEP-001 as before.

**Rollback.** Return to **1.4.2** (Deployments → the 1.4.2 version, commit `70e13ea` → Rollback), then revert the 2.0.0 commit. Effects: the old interface returns and invites visitors to generate again, so set `GENERATION_ENABLED` to `false` if the key still doesn't work. Leave migration `0003` in place: 1.4.2 never reads it. Progress, theme and feedback in visitors' browsers keep working in both directions. Returning visitors get the old files on their next load. The portfolio needs no rollback.

## 1.4.2 — Documents in one shared layout

**Why this release.** Two of the six repositories kept product and engineering documents apart and four did not, so finding the same document meant learning each repository.

**What changed for users.** The footer's version link opens the release notes at their new address.

**What changed for operators.** Documents are in `docs/product/` and `docs/engineering/`, with an index in each. `npm run check:docs` fails on a broken link, a document missing from its index, a record out of order or a release without a rollback plan. Two pages are new: PRIVACY and SOURCES.

**Also fixed.** One unit test used a fixed date and failed every CI run after 10 December 2026, including all dependency updates (OA-44). The app was never affected.

**Optimised.** One checker replaces checking links by hand; it reads every document in under a second.

**Quality.** See [TESTING.md → v1.4.2](TESTING.md#v142-2026-12-26).

**Rollback.** Return to **1.4.1** (Deployments → the 1.4.1 version → Rollback), then revert the 1.4.2 commit. The footer link in 1.4.1 points to the old address, so it shows GitHub's "not found" page until the commit is reverted too. No data, migration, secret or setting changes.

## 1.4.1 — Security patch for the logo script

**Why this release.** GitHub code scanning re-ran on the v1.4.0 commit, closed alert #1 (fixed in 1.4.0) and raised a new one, #2 (`js/regex-injection`, high), in the new `npm run logo:add` script. Every release ships with no open code-scanning alerts, so it gets a patch.

**What changed for users.** Nothing visible. The Markdown export produces exactly the same output.

**What changed for operators.** `logo:add --force` now matches the existing SOURCES row by comparing the slug cell as text instead of building a regular expression from the command-line slug (OA-43). No config, migration or secret changes.

**Security and privacy.** The alert was not exploitable in practice: the slug is validated to `[a-z0-9-]` before use, and the script runs only on a maintainer's machine, never in the deployed Worker. Fixed anyway so the scanner stays clean and the code doesn't rely on a check several lines away. The one other dynamic regex (Markdown backtick runs, fixed input) was replaced by a loop as a precaution.

**Quality.** Unit 99/99 (TC-LOGO-08 new). See [TESTING.md → v1.4.1](TESTING.md#v141-2026-12-10).

**Operations.** The owner set the production deploy command to `npm run deploy:ci` (migrations run on every deploy, with D1 Edit on the build token) and branch previews to `npx wrangler versions upload`, closing OA-25 and OA-22. This push is the first deploy through `deploy:ci`.

**Known issues at release.** OA-13 open; OA-26, DEP-001 accepted. TC-M-05 (live generation) still not run.

**Rollback.** Return to **1.4.0** (Deployments → the 1.4.0 version, commit `af22dc1` → Rollback), then revert the 1.4.1 commit. Effects: none for visitors; CodeQL alert #2 reopens. No data, migration, secret or setting changes.

---

## 1.4.0 — Trust at scale

**Why this release.** A guide is only useful while it's right, and provider policies change without notice. Until now nothing told us a guide had drifted, reader reports went nowhere, and a single run had no cost ceiling. 1.4.0 closes those gaps before the library grows (ROADMAP N1–N4). It also fixes a CodeQL security alert, a cost-abuse path, and the layout problem visitors noticed, and adds the theme picker visitors asked for.

**What changed for users**
- **Dark, Light or System theme.** A button at the right of the header opens a three-option menu. Dark is the default for everyone. The choice is remembered on this device only and applied before the page draws, so there's no flash. Printing always uses light colours.
- **"Needs re-check" notices.** If our weekly live checks find that an endpoint or link behaves differently than when the guide was verified, or readers report it as wrong or outdated, the guide shows a notice explaining why and its library card is tagged *needs re-check*, until a new version is published.
- **Feedback now does something.** "Something's wrong" or "Outdated" queues the guide for re-research; the confirmation says so.
- **More breathing room.** Content no longer sits flush under the header or against the footer, and spacing follows one scale across the page.
- **Footer version** shows just the release (`v1.4.0`).
- **Safer links.** A link to the Generate page now only fills in the form; you start the run yourself.

**What changed for operators**
- **Database migration `0002`** (additive): `freshness_checks` and `recheck_queue`. **Apply it with `npm run db:migrate:remote`**: the production deploy command doesn't run migrations yet (OA-25). The code is safe if the migration runs late: pages, feedback and publishing keep working, and the freshness job and queue start working once it's applied (TC-MIG-01).
- **Freshness job** runs inside the existing daily cron, after the retention purge: up to `FRESHNESS_GUIDES_PER_RUN` (3) guides a day whose checks are older than `FRESHNESS_INTERVAL_DAYS` (7), up to `FRESHNESS_PROBES_PER_GUIDE` (8) checks each. No model calls, no cost. Kill switch `FRESHNESS_ENABLED=false`.
- **Re-check queue**: see open items with the SQL in [OPERATIONS.md → Re-check queue](OPERATIONS.md#re-check-queue). An item closes itself when a new version is published or the live checks recover; dismissing one is a single SQL update.
- **`RUN_TOKEN_BUDGET`** (default 500,000 tokens per run, clamped 20,000–5,000,000) caps each run's spend. A run that reaches it stops before the next model call, is refunded, and is logged with `error_code = budget_exceeded`.
- **`npm run logo:add`** adds a logo when a generated guide is promoted, and the build now refuses a logo with no source and allowed licence in `public/logos/SOURCES.md`.
- New config: `RUN_TOKEN_BUDGET`, `FRESHNESS_ENABLED`, `FRESHNESS_INTERVAL_DAYS`, `FRESHNESS_GUIDES_PER_RUN`, `FRESHNESS_PROBES_PER_GUIDE`, `FEEDBACK_RECHECK_THRESHOLD` (all with safe defaults; see [SETUP.md](SETUP.md)). No new secrets.
- API additions (backward compatible): `needs_recheck` on `/api/guides`, `recheck` on `/api/guides/:slug`, `queued` on feedback responses; `HEAD` now works on every read.

**Security and privacy.** CodeQL alert #1 (`js/incomplete-sanitization`) is fixed by context-aware Markdown escaping (OA-28). Links to `/new?q=…` can no longer start a paid run (OA-29). Probe timeouts now cover slow response bodies (OA-34). The theme is applied by a same-origin script, so the CSP still has no `unsafe-inline`. The re-check queue stores no visitor data: feedback is counted by the existing daily-rotating visitor pseudonym, and the queue keeps only the guide, reason and counts. Re-seeding no longer deletes feedback (OA-32).

**Quality.** Unit 98/98 (20 new); end-to-end 246 passed, 44 skipped, 0 failed across 5 browser projects (11 new tests, including axe in the light theme); Lighthouse 100 in every category on all 4 audited pages, LCP 0.4 s, CLS 0; `npm audit --omit=dev` 0. The full end-to-end run found one more bug, keyboard focus lost from the theme menu when a page finished loading (OA-42), fixed before release. Details: [TESTING.md → v1.4.0](TESTING.md#v140-2026-12-10).

**Deploy verified (2026-12-10).** Migration 0002 applied by the owner before the deploy (`wrangler d1 migrations list --remote`: nothing pending; both tables and three indexes present). Production `/api/health` reports 1.4.0 at `af22dc1`, matching tag `v1.4.0`. CI green on the commit (build gate, secret scan, audit, Semgrep, CodeQL, unit, Playwright, Lighthouse); post-deploy smoke 34/34 and live browser suite 65 passed. `/api/guides` returns `needs_recheck` on all 9 guides (none flagged), guide pages return `recheck: null`, `/theme.js` is served, `HEAD /api/guides` → 200. CodeQL alert #1 closed; the scan raised #2 in the logo script, fixed in 1.4.1.

**Known issues at release.** OA-25 (apply migration 0002 by hand this time), OA-13, OA-22, OA-40 (CodeQL closes after the push) open; OA-26 and DEP-001 accepted. Live generation still hasn't been run end to end in production (TC-M-05), so N3's budget has only been tested with a scripted model.

**Rollback.** Return to **1.3.1** (Workers & Pages → oauth-atlas → Deployments → the 1.3.1 version, commit `f9b1fb5` → Rollback), then revert the 1.4.0 commit in GitHub Desktop. Effects: the theme picker, re-check notices, freshness job, token budget and logo check go away; the footer shows the commit again; the default theme follows the OS again; `/new?q=` links start runs again (OA-29 returns). **Leave migration 0002 in place**: 1.3.1 ignores the two new tables, and dropping them would lose the freshness history and queue. A visitor's saved theme stays in their browser and is ignored. No secrets or dashboard settings change. See [ROLLBACK.md](ROLLBACK.md).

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

**Rollback** (added in 1.4.2). Return to **1.1.1** (Deployments → that version → Rollback) and revert the commit. The interface goes back to its earlier look. No data, migration or secret changes.

## 1.1.1 — Fix the post-deploy smoke test

**Why.** The first automated deploy succeeded, but the smoke test reported 403: the zone's bot protection blocks GitHub-hosted runners on the custom domain.

**What changed.** The smoke test targets the workers.dev address of the same Worker (configurable `SMOKE_BASE_URL`); the custom-domain check became a warning. No user-visible change. Fixes OA-14.

**Rollback** (added in 1.4.2). Return to **1.1.0**. Only the smoke test changes, so visitors notice nothing.

## 1.1.0 — Works on bad networks and phones

**Why.** Developers read guides on the move and on flaky connections; a failed request or dropped stream lost their place or their generated guide.

**What changed for users**
- Offline support: guides you've opened stay readable offline (marked as a saved copy); offline banner; installable web app.
- Requests time out and retry; a stalled or dropped live run recovers by polling, so the result isn't lost.
- Mobile layout pass: one-line header, stacked search, 44 px touch targets, scroll hints on tables, safe-area support; high-contrast and reduced-motion support.
- Provider (Anthropic API) failures are explained plainly, and runs that fail through no fault of the visitor don't count toward their daily limit.

**What changed for operators.** First CI/CD (test → migrate → deploy → smoke), Dependabot, 405 with `Allow` for wrong methods, immutable caching for hashed assets. 52 tests.

**Rollback** (added in 1.4.2). Return to **1.0.0**. Offline copies and the slow-network handling are lost. No data, migration or secret changes.

## 1.0.0 — First public release

**Why.** Shipping an OAuth app means navigating opaque provider reviews with unpredictable waits. OAuth Atlas answers "how hard is it, how long will approval take, what can block me, and what can an agent do for me?" with evidence for every claim.

**What shipped**
- Multi-agent maker–checker pipeline: Researcher (web search and fetch) → grounding check → Prober (deterministic, SSRF-guarded HTTP checks) → Writer (maker, structured output) → evidence gate (code) → Checker (can only lower a claim's status), with a bounded revision loop; live progress over SSE and a shareable run log.
- Curated library of 9 providers (GitHub, Gmail, HubSpot, LinkedIn, Microsoft 365, Notion, Salesforce, Slack, Zoom) covering every difficulty level and 5 gate types; every claim labelled tested, sourced or uncertain.
- Guide pages with step checklists (agent vs you), scopes, nuances, blockers, drafts, evidence and sources; Markdown export.
- Security and privacy by default (strict CSP, same-origin writes, rate limits and daily caps, PII redaction, rotating visitor pseudonyms); W3C tracing and request logs; versioned D1 schema with a data dictionary.

**Quality.** 47/47 automated tests; a source spot-check corrected three claims before launch (see [VERIFICATION.md](VERIFICATION.md)).

**Rollback** (added in 1.4.2). Nothing earlier to return to. Remove the custom domain to take the site offline; the database stays.
