# Issues log

| ID | Found | Severity | Status | Summary | Resolution |
|---|---|---|---|---|---|
| OA-1 | 2026-12-08 | High (integrity) | Fixed | The authorize probe marked Slack's OIDC endpoint "live" although it returned 404 | `classifyAuthorize`: 404/410/5xx fail, 429 inconclusive; claims reworded. TC-PR-04 |
| OA-2 | 2026-12-08 | Medium (integrity) | Fixed | "Invalid client" detection was triggered by our own echoed `client_id` | Strip `client_id=` before matching. TC-PR-04 |
| OA-3 | 2026-12-08 | Medium (security) | Fixed | `parseAppQuery` accepted `http://localhost:8787` and `169.254.169.254` as names | IP-literal and non-public-scheme rejection. TC-IN-02 |
| OA-4 | 2026-12-08 | Low | Fixed | `problem()` dropped the `retry-after` header | Added a headers parameter |
| OA-5 | 2026-12-08 | High (availability) | Fixed | Blank UI: syntax error in `app.js`, then the broken file was cached for 1 h | Fixed the paren; hashed asset URLs; TC-UI-01/02 |
| OA-6 | 2026-12-08 | High (content) | Fixed | Requirements, scopes, nuances and blockers sections silently missing from guide pages | `show()` flattens nested arrays; `h()` flattens fully |
| OA-7 | 2026-12-08 | Medium (content) | Fixed | Two timeline claims were wrong against their sources (Google, Zoom); one claim about a date now past (Salesforce) | Seeds corrected. See VERIFICATION §2 |
| OA-8 | 2026-12-08 | Low (UX) | Fixed | Wait label rendered as "<1–13 weeks" | Shows "3 days – 13 weeks" |
| OA-9 | 2026-12-08 | Medium (UX) | Fixed | Nav label rendered "Generatea guide" (leading space dropped inside a flex item) | `inline-block` nav links |
| OA-10 | 2026-12-08 | Medium (UX) | Fixed | Run error line printed "null" and a raw URL (`replaceChildren` doesn't skip nulls or flatten arrays) | Built through `h()` |
| OA-11 | 2026-12-08 | Low (copy) | Fixed | "0 days – 9 weeks", "No wait wait" | "Up to 9 weeks", "No approval wait" |
| OA-12 | 2026-12-08 | High (errors / fairness) | Fixed | Provider errors (bad key, overload) surfaced as a generic "internal" error and still used up the visitor's daily run | `classifyLlmError` + `releaseRun`. TC-ERR-01/02, TC-RL-02 |
| OA-13 | 2026-12-08 | Medium (ops) | Open | An `ANTHROPIC_API_KEY` secret exists in production that the owner did not intend to set, so generation shows as enabled but every run fails with `llm_auth` (refunded) | Owner to delete or replace the secret |
| OA-15 | 2026-12-08 | Medium (UX, found by E2E) | Fixed | In-page links ("See every claim", evidence badges) had no `href`: `safeHref` rejected `#fragment` links, so they weren't clickable or focusable | `safeHref` allows `#[A-Za-z0-9_-]`. TC-UI-07, E2E-FT-06 |
| OA-16 | 2026-12-08 | Low (a11y, found by axe) | Fixed | Evidence links inside `<summary>` (nested interactive controls) | Links moved into the expanded body. E2E-A11Y-01 |
| OA-17 | 2026-12-08 | Medium (correctness) | Fixed | A slow page load could overwrite the page the visitor had since moved to | Render tokens: each view gets a scoped `show()`. TC-UI-05, E2E-RS-07 |
| OA-18 | 2026-12-08 | Low (offline) | Fixed | Opening a never-visited page offline returned raw JSON from the service worker | Offline HTML fallback for navigations. TC-SEC-03 |
| OA-19 | 2026-12-08 | Medium (UX) | Fixed | A hung API request took ~47 s (3 × 15 s timeouts) to show an error | A timeout retries once; "connection seems slow" hint after 6 s; timeout configurable. E2E-RS-04 |
| OA-20 | 2026-12-08 | Medium (errors) | Fixed | A database outage surfaced as a generic 500 | 503 `storage_unavailable` + `Retry-After: 5`; the shell still loads. TC-ERR-07/08 |
| OA-21 | 2026-12-08 | Low (CI) | Fixed | GitHub Desktop commits are unsigned; the repo ruleset required signed commits, which blocked merging PR #4 | Owner turned off *Require signed commits* (portfolio parity) before merging v1.2.0 |
| OA-22 | 2026-12-08 | Low (ops) | Open | Cloudflare Workers Builds preview for non-production branches runs `npx wrangler preview`, which needs preview-only config, so the PR check fails | Owner to set the non-production deploy command to `npx wrangler versions upload` (ROADMAP N5) |
| OA-23 | 2026-12-08 | Low (repo hygiene) | Fixed in v1.3.0 | Generated Lighthouse and Playwright reports (`.lighthouseci/`, `test-results/`, ~71k lines) were committed in the first v1.2.0 commit | Untracked in v1.3.0 (the v1.2.0 untracking was lost in the squash merge); both folders are in `.gitignore` |
| OA-24 | 2026-12-08 | Medium (UX, user report) | Fixed in v1.3.0 | Long provider names wrapped to 4 lines and pushed the card facts out of line; a summary cut off after 3 lines could not be read from the card | Fixed-height card regions (title ≤ 2 lines) and a *See more* dialog with the full card. TC-UI-08, E2E-FT-12/13 |
| OA-26 | 2026-12-09 | Low (console noise) | Accepted | On the custom domain, Cloudflare's Bot Fight Mode injects an inline bot-detection script whose content changes per request; the strict CSP blocks it and the browser logs a CSP error. No visible effect | Can't be allowed by hash; allowing `unsafe-inline` would weaken the CSP for everyone. The live suite tolerates exactly this message (with an annotation). Same on the portfolio (OPS-008) |
| OA-27 | 2026-12-09 | Low (analytics, console) | Fixed in v1.3.1 | Cloudflare Web Analytics beacon, injected at the edge, was blocked by the CSP on every page (console error; no visits counted) | `WEB_ANALYTICS` allows exactly the beacon's script and connect hosts. TC-SEC-06, LIVE-PG-01 |
| OA-25 | 2026-12-08 | Low (ops) | Open | The production Workers Builds deploy command is `npx wrangler deploy`, so D1 migrations aren't applied on deploy (none pending in v1.2/v1.3) | Owner to switch to `npm run deploy:ci` and give the build token D1 Edit before the next schema change (ROADMAP N6) |
| OA-14 | 2026-12-08 | Low (CI) | Fixed | First automated deploy succeeded, but the smoke test failed with 403: the zone's bot protection blocks GitHub runner IPs on the custom domain | Smoke test runs against workers.dev (configurable `SMOKE_BASE_URL`); custom-domain check downgraded to a warning |

## Known limitations (open)

| ID | Summary | Plan |
|---|---|---|
| OA-L1 | A run is tied to the open connection; closing the tab may stop it (it is marked `abandoned` by cron) | Queue- or Workflow-based runner (ROADMAP) |
| OA-L2 | No per-run dollar ceiling, only run-count caps | Token-budget guard using `usage` between stages |
| OA-L3 | Slack OIDC authorize can't be verified with an unauthenticated probe | Accept, or add a browser-based probe |
| DEP-001 | 4 moderate advisories in Lighthouse CI's dev-only dependency tree (`glob` via `rimraf`); nothing ships to visitors | Accepted (same as portfolio DEP-002); revisit when `@lhci/cli` updates |
| OA-L4 | Policy claims can only be `sourced`, never `tested` | By design; human spot-checks each release |
