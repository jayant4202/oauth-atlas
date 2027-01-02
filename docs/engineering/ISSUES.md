# Issues log

_Last updated: 2027-01-02 (v2.2.0). Every defect, limitation and accepted risk has one ID and one row. A row moves between sections when its status changes; it never disappears._

| Section | What's in it | Count |
|---|---|---|
| [1. Open](#1-open) | Not fixed yet, with an owner and a plan | 2 |
| [2. Planned fixes](#2-planned-fixes) | Known limitations and accepted risks, scheduled on the [roadmap](../product/ROADMAP.md) or watched | 6 |
| [3. Fixed](#3-fixed) | Resolved, newest release first, with the test that guards it | 79 |

Severity: **High** = wrong guidance, data loss, outage or a security hole · **Medium** = a feature misbehaves or costs more than it should · **Low** = cosmetic, console noise, ops friction. Test IDs are in [TESTING.md](TESTING.md).

---

## 1. Open

| ID | Found | Severity | Summary | Owner | Next step |
|---|---|---|---|---|---|
| OA-13 | 2026-12-08 | Low (ops) since v2.0.0, was Medium | An `ANTHROPIC_API_KEY` secret that doesn't work exists in production. Until v2.0.0 the site offered runs that all failed. It now checks the key for free and shows generation switched off while it doesn't work (TC-KEY-01..10, E2E-RD-02, E2E-RD-05) | Owner | Delete the secret, or replace it with a real key that has a provider spend limit (ROADMAP N7) |
| OA-79 | 2027-01-02 | Medium (content) | Some headline times don't fit their steps or each other. Gmail's steps add up to 1 to 4 weeks of work for restricted scopes against a headline of 4 to 40 hours. "Provider's wait" includes the listing review for HubSpot and Slack but not for Notion or Salesforce. HubSpot is "moderate" with score 2 and Notion "easy" with score 2. Each guide's notes explain its own range, but rows can't be compared fairly | Product | Decide one rule for what the times include, research the nine guides again, and ship the corrections as a migration (ROADMAP N12) |

## 2. Planned fixes

Known limitations and accepted risks. They are not bugs in the shipped behaviour, but each has a plan.

| ID | Kind | Summary | Plan | Target |
|---|---|---|---|---|
| OA-L1 | Limitation | A run is tied to the open connection; closing the tab may stop it (marked `abandoned` by the cron after an hour) | Durable runs on Cloudflare Workflows or Queues (ROADMAP X1) | v2.1 |
| OA-26 | Accepted risk (console noise) | On the custom domain, Cloudflare's Bot Fight Mode injects an inline script whose content changes per request; the strict CSP blocks it and the browser logs a CSP error. No visible effect. Can't be allowed by hash; `unsafe-inline` would weaken the CSP for everyone. The live suite tolerates exactly this message | Revisit when Bot Fight Mode is replaced by Turnstile + rate limits (ROADMAP X5). Same as portfolio OPS-008 | Watch |
| OA-L5 | Accepted risk | If the counter store fails, the 60-a-minute limit on reading lets requests through, so guides stay available. Starting a run fails closed, so no money is at risk | Accept | Watch |
| OA-L3 | Limitation | Slack's OIDC authorize endpoint can't be verified with an unauthenticated probe | Accept; revisit with a browser-based probe | Later |
| OA-L4 | By design | Policy claims can only be `sourced`, never `tested` (a probe proves endpoints, not policy) | Human spot-check each release ([VERIFICATION.md](VERIFICATION.md)) | Ongoing |
| DEP-001 | Accepted risk | 4 moderate advisories in Lighthouse CI's dev-only dependency tree (`glob` via `rimraf`); nothing ships to visitors (`npm audit --omit=dev`: 0, re-checked 2026-12-10) | Upgrade when `@lhci/cli` updates. Same as portfolio DEP-002 | Watch |

## 3. Fixed

### Fixed in v2.2.0 (2027-01-02)

Found by the persona testers ([TESTING → v2.2.0](TESTING.md#v220-2027-01-02)).

| ID | Found | Severity | Summary | Fix | Guarded by |
|---|---|---|---|---|---|
| OA-68 | 2027-01-02 | High (UX) | Search said "No guide" for "gmail.com", "Microsoft Teams", "git hub", "gogle" and most sentences, although the guides exist. With generation on, that invites a paid run for a guide we have | Word-by-word matching, other names and addresses, and suggestions. A run for another name of a covered provider opens the guide | E2E-PS-01/02 |
| OA-69 | 2027-01-02 | High (offline) | The service worker saved any page it was given as the site's shell. After opening a guide's Markdown, or a Wi-Fi sign-in page, every page showed that content when offline or slower than 4.5 s. The first guide opened wasn't saved at all | Only this site's own answers of the right type are saved; the first page's data is asked for again once the worker runs | E2E-PS-10 |
| OA-70 | 2027-01-02 | Medium (security) | One visitor could put a public notice on every guide, and one IPv6 user could count as many visitors. Feedback on an old version also counted against the current one | Threshold 3; IPv6 counted per /64; feedback is stored with the version that was read | TC-FB-01/02/04/05 |
| OA-71 | 2027-01-02 | Medium (data loss) | Step progress vanished on a new guide version, a second tab overwrote the first, damaged data stopped the page, and a full or blocked store was reported as saved | Ticks carried over by step; read again before each save; validated; the text says when nothing is saved | E2E-PS-05..08 |
| OA-72 | 2027-01-02 | Medium (errors) | A sign-in page or cut-off reply instead of data showed a raw code error, and *Try again* kept failing. A slow settings request held the library back for up to 17 seconds | Recognised, explained, retried and never remembered; a saved copy is used when there is one; the library doesn't wait for settings | E2E-PS-09/14 |
| OA-73 | 2027-01-02 | Medium (content) | "Review only to be listed" contradicted the Microsoft 365 and Slack guides; dots and words for difficulty disagreed; "evidence for every claim" wasn't true of uncertain claims | New wording with the guide's own "when it applies"; dots follow the word; "every claim is labelled with its evidence" | E2E-PS-13, E2E-RD-18 |
| OA-74 | 2027-01-02 | Medium (UX) | `/g/Slack`, `/g/slack/`, `/g/gmail` and `?version=99` said "No guide". Sharing an older version shared the current one | Redirects to the right address; a missing version opens the current one and says so; older versions share themselves | TC-ADR-01, E2E-PS-03/04 |
| OA-75 | 2027-01-02 | Medium (accessibility) | Fields invisible in high contrast and faint otherwise; focus lost after feedback, generating, search, the section list and Back; the phone menu opened behind the keyboard; runs ended silently; headings skipped a level; a single-key shortcut | Each fixed; the shortcut is removed | E2E-PS-12/13 |
| OA-76 | 2027-01-02 | Medium (UX) | Leaving a run lost it, some failures offered only the library, and *Generate* worked before the human check was passed | The last run is remembered for ten minutes; *Change the provider* after every failure except a limit; the button waits for the check | E2E-PS-11/15 |
| OA-77 | 2027-01-02 | Low (UX) | The Markdown copy showed codes ("security_assessment", "0–60 days"), and every shared guide link had the same title | Words; a title and description per guide | TC-ADR-01, TC-MD-02 |
| OA-78 | 2027-01-02 | Low (supply chain) | CI used movable action tags, an unpinned Semgrep image and an unchecked gitleaks download; `ws` had four high-severity advisories (development only) | Pinned as on the portfolio, checksum verified; `ws` 8.23.4 | CI |

### Fixed in v2.1.1 (2026-12-27)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-66 | 2026-12-27 | High (legal, owner report) | The repository had carried the MIT License since v1.0.0, against the owner's policy (portfolio LIC-001), and v2.1.0 published it on `/licence` | Proprietary licence in LICENSE, README, `package.json` and `/licence`. Copies taken under MIT before this version keep those terms | TC-LIC-01, TC-UI-09 |
| OA-67 | 2026-12-27 | Low (tests) | The live suite failed after the v2.1.0 deploy. The site was right: LIVE-PG-02 also counted a guide's own end section as the site footer, and read the version link before the settings had loaded | It reads only the site footer, after the version appears | LIVE-PG-02 |

### Fixed in v2.1.0 (2026-12-27)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-64 | 2026-12-27 | High (UX, owner report) | v2.0.0 removed every way to generate a guide while generation was off, which hid what the product does | Always visible; switched off with the reason. Nothing can start a run while it's off | E2E-RD-02, E2E-FT-11 |
| OA-65 | 2026-12-27 | Low (UX, owner report) | The footer was too tall, and licence, privacy and disclaimer were paragraphs instead of links | One line with links to three pages | E2E-FT-15, TC-UI-09 |
| OA-63 | 2026-12-26 | Low (ops) | Cloudflare failed every branch build: with Previews on, each branch has its own Worker ID, but `wrangler versions upload` targets the main Worker. Production builds weren't affected | Owner turned preview builds off (confirmed through the Cloudflare API) | Pull request 13: no Cloudflare check, all others green |

### Fixed in v2.0.0 (2026-12-26)

Found by the interface audit of v1.4.2 at eight widths, phone landscape and 200% zoom, in both themes. Its first issue is OA-13.

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-45 | 2026-12-26 | High (UX) | On phones, menu items were cut off | Menu button; every item reachable at 320 px | E2E-RD-01, E2E-RD-10 |
| OA-46 | 2026-12-26 | High (UX) | The first guide started at 1,023 px on a phone | Tiles and introduction removed; search first | E2E-RD-07 |
| OA-47 | 2026-12-26 | High (UX) | A guide's steps started at 2,110 px on a phone | Decision, then steps; explanations moved into one closed part | E2E-RD-11 |
| OA-48 | 2026-12-26 | High (UX) | Guides ran to 18 phone screens | Only the current step is open; later sections closed | E2E-RD-18 |
| OA-49 | 2026-12-26 | High (UX) | Claims were shown as codes such as "c3" | "Evidence: 1 sourced", which opens the claim in place | E2E-FT-06, E2E-RD-12 |
| OA-50 | 2026-12-26 | High (UX) | Many touch targets were under 44 px | One control size on every page | Axe target size, checked by hand |
| OA-51 | 2026-12-26 | Medium (UX) | Filter chips ran off the side with no cue | Two selects | E2E-RD-01 |
| OA-52 | 2026-12-26 | Medium (UX) | Providers couldn't be compared; summaries were cut off | Aligned rows, no dialog | E2E-FT-12, E2E-FT-13 |
| OA-53 | 2026-12-26 | Medium (UX) | Run progress was off the first screen and could say "Starting…" for ever | The form gives way to progress; each step closes the one before | E2E-RD-06 |
| OA-54 | 2026-12-26 | Medium (UX) | With no match, tiles and zero counts sat above the message | The message comes first, then the guides | E2E-FT-03 |
| OA-55 | 2026-12-26 | Medium (UX) | Nothing said that a newer version of a guide exists | Notice with a link to it | E2E-RD-01 |
| OA-56 | 2026-12-26 | Medium (UX) | A failed run showed visitors an operator's message about the key | Says the problem is on our side | E2E-RD-05 |
| OA-57 | 2026-12-26 | Medium (UX) | Text under 13 px | One type scale | Checked by hand |
| OA-58 | 2026-12-26 | Medium (UX) | Background graphic behind text, gradients, all-caps labels, nested boxes | Removed | TC-DS-01, TC-UI-10 |
| OA-59 | 2026-12-26 | Low (UX) | 15 minutes was shown as "0.3" hours | "15 min" | E2E-RD-11, checked by hand |
| OA-60 | 2026-12-26 | Low (UX) | The loading placeholder's label wasn't announced | Real status text | E2E-RD-01 |
| OA-61 | 2026-12-26 | Low (UX) | Time and daily limit were stated more than once | Once, on the form | Checked by hand |
| OA-62 | 2026-12-26 | Low (UX) | Run pages scrolled sideways by 22 px on a 320 px screen where the system font is wide. Found by CI on the release pull request; Mac fonts are narrower and hid it | The gate drawing moves under the title when both don't fit | E2E-RD-01, now also with a wide font |

### Fixed in v1.4.2 (2026-12-26)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-44 | 2026-12-26 | Low (tests) | A unit test used a fixed date, so CI failed on every run after 10 December 2026, including all dependency updates. The app was never affected | The test starts from the current time | TC-FR-02 |

### Fixed in v1.4.1 (2026-12-10)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-43 | 2026-12-10 | Low in practice (CodeQL rates the rule high) | **CodeQL alert #2, `js/regex-injection`**: `scripts/add-logo.mjs` built a regex from the command-line slug when replacing a SOURCES row. Not exploitable (slug validated to `[a-z0-9-]`; maintainer-only script, not deployed) | Compare the slug cell as text; the Markdown export's backtick counter is a loop too | TC-LOGO-08 |
| OA-25 | 2026-12-08 | Medium (ops) | The production deploy command was `npx wrangler deploy`, which doesn't apply D1 migrations (migration 0002 had to be applied by hand for v1.4.0) | Owner set the production deploy command to `npm run deploy:ci` (migrations, then deploy) and gave the build token *Account → D1 → Edit* (confirmed by the owner 2026-12-10). Proven when the v1.4.1 push deploys: with `deploy:ci`, a missing D1 permission would fail the deploy | v1.4.1 deploy |
| OA-22 | 2026-12-08 | Low (ops) | Branch previews ran `npx wrangler preview`, so the PR check failed | Owner set the non-production deploy command to `npx wrangler versions upload` (confirmed 2026-12-10). **This didn't work**: every branch build kept failing. Replaced by OA-63 | v2.0.0 pull request |
| OA-40 | 2026-12-10 | Low (CI) | CodeQL alert #1 (OA-28) stayed open until scanning re-ran on main | Closed by the v1.4.0 scan of `af22dc1` | code scanning |

### Fixed in v1.4.0 (2026-12-10)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-28 | 2026-12-09 | Medium (security) | **CodeQL alert #1, `js/incomplete-sanitization` (CWE-116)**: the Markdown export escaped `\|` but not the backslash, so agent text ending in `\` could undo the escape and break the table; links and code fences weren't escaped at all | Context-aware escaping: backslash first, then `\| [ ] \` * _ < >`; backtick fences longer than any run inside; https-only, percent-encoded link destinations | TC-MD-03, TC-MD-04 |
| OA-29 | 2026-12-10 | Medium (security / cost) | Opening `/new?q=…` started a paid run straight away, so a pasted or cross-site link could use a visitor's daily run and the site's model budget | A link only fills in the form; runs start from a click, or from the search box / Generate buttons inside the app (history state, cleared on reload) | E2E-GN-01 |
| OA-L2 | 2026-12-08 | Medium (cost) | No per-run cost ceiling, only run-count caps | `RUN_TOKEN_BUDGET` (ROADMAP N3): checked before every model call; output capped at what's left; refund on `budget_exceeded` | TC-BUD-01..03 |
| OA-30 | 2026-12-10 | Medium (UX, user report) | Content sat flush under the header and against the footer: `.wrap` (a class) overrode `main`'s top and bottom padding | `main.wrap` padding on a single spacing scale | E2E-LY-01 |
| OA-31 | 2026-12-10 | Low (API) | `HEAD` on API reads answered 405 although `Allow` listed it | HEAD handled like GET on every read | TC-FIX-01 |
| OA-32 | 2026-12-10 | **High (data loss)** | Re-running the seed deleted and re-inserted each curated version 1, which cascaded and deleted its feedback; it also re-published v1 over a newer generated version | Seed is an upsert; v1 stays superseded when a newer version is published | TC-FIX-02 |
| OA-33 | 2026-12-10 | Medium (content) | A withdrawn guide version could still be served by asking for its version number | Withdrawn versions are never served or listed | TC-FIX-03 |
| OA-34 | 2026-12-10 | Medium (availability) | A probe's timeout stopped before the body was read, so a server that trickles bytes could hold the run open | Timeout covers headers and body; redirect bodies are cancelled | TC-FIX-04 |
| OA-35 | 2026-12-10 | Low (UX) | A malformed anchor (e.g. `/g/github#%E0`) or in-app path threw in the router, showed the error view and was reported as a client error | Safe decoding; the page renders normally | — (code review, checked by hand) |
| OA-36 | 2026-12-10 | Low (UX) | "Longest approval wait" showed "≤ 1 day" for an empty library | `Math.max(0, …)` | — (code review) |
| OA-37 | 2026-12-10 | Low (hygiene) | `replace("_", " ")` replaced only the first underscore in labels. No current label has two, so nothing was visible; same bug class as OA-28 | Global replace everywhere | — (code review) |
| OA-38 | 2026-12-10 | Low (robustness) | A Checker reply without `issues` could crash the revision loop | Defaults to an empty list | — (code review) |
| OA-39 | 2026-12-10 | Low (UX) | After feedback queued a re-check, the guide could show a copy from the 60-second HTTP cache without the notice | The guide re-renders with a fresh request | E2E-RC-01 (manual check recorded in TESTING) |
| OA-42 | 2026-12-10 | Low (a11y) | Opening the theme menu (or a dialog) while a page was loading lost keyboard focus when the load finished: the router always moved focus to the content. Found by E2E-TH-04 under parallel load | The router leaves focus alone when it is inside the theme menu or a dialog | E2E-TH-04 (loads slowly on purpose; fails without the fix) |
| OA-41 | 2026-12-10 | Low (test) | End-to-end runs reused the local database from earlier runs, so leftovers could change results | `npm run dev:e2e` starts from an empty database | full E2E run |

### Fixed in v1.3.1 (2026-12-09)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-27 | 2026-12-09 | Low (analytics, console) | Cloudflare Web Analytics beacon, injected at the edge, was blocked by the CSP on every page | `WEB_ANALYTICS` allows exactly the beacon's script and connect hosts | TC-SEC-06, LIVE-PG-01 |

### Fixed in v1.3.0 (2026-12-08)

| ID | Found | Severity | Summary | Resolution | Test |
|---|---|---|---|---|---|
| OA-23 | 2026-12-08 | Low (repo hygiene) | Generated Lighthouse and Playwright reports (~71k lines) were committed in the first v1.2.0 commit | Untracked; both folders in `.gitignore` | release check |
| OA-24 | 2026-12-08 | Medium (UX, user report) | Long provider names wrapped to 4 lines and pushed card facts out of line; a cut-off summary couldn't be read | Fixed-height card regions and a *See more* dialog | TC-UI-08, E2E-FT-12/13 |

### Fixed in v1.2.0 and earlier (2026-12-08)

| ID | Severity | Summary | Resolution | Test |
|---|---|---|---|---|
| OA-1 | High (integrity) | The authorize probe marked Slack's OIDC endpoint "live" although it returned 404 | `classifyAuthorize`: 404/410/5xx fail, 429 inconclusive | TC-PR-04 |
| OA-2 | Medium (integrity) | "Invalid client" detection was triggered by our own echoed `client_id` | Strip `client_id=` before matching | TC-PR-04 |
| OA-3 | Medium (security) | `parseAppQuery` accepted `http://localhost:8787` and `169.254.169.254` as names | IP-literal and non-public-scheme rejection | TC-IN-02 |
| OA-4 | Low | `problem()` dropped the `retry-after` header | Headers parameter | TC-ERR-07 |
| OA-5 | High (availability) | Blank UI: syntax error in `app.js`, then the broken file was cached for 1 h | Fixed; hashed asset URLs | TC-UI-01/02 |
| OA-6 | High (content) | Requirements, scopes, nuances and blockers sections silently missing from guide pages | `show()` and `h()` flatten nested arrays | E2E-FT-05 |
| OA-7 | Medium (content) | Two timeline claims wrong against their sources (Google, Zoom); one about a date now past (Salesforce) | Seeds corrected ([VERIFICATION §2](VERIFICATION.md)) | spot-check |
| OA-8 | Low (UX) | Wait label rendered as "<1–13 weeks" | "3 days – 13 weeks" | — |
| OA-9 | Medium (UX) | Nav label rendered "Generatea guide" | `inline-block` nav links | — |
| OA-10 | Medium (UX) | Run error line printed "null" and a raw URL | Built through `h()` | E2E-FT-10 |
| OA-11 | Low (copy) | "0 days – 9 weeks", "No wait wait" | "Up to 9 weeks", "No approval wait" | — |
| OA-12 | High (errors / fairness) | Provider errors surfaced as "internal" and still used up the visitor's daily run | `classifyLlmError` + `releaseRun` | TC-ERR-01/02, TC-RL-02 |
| OA-14 | Low (CI) | Smoke test failed with 403: the zone's bot protection blocks GitHub runner IPs on the custom domain | Smoke runs against workers.dev (`SMOKE_BASE_URL`) | smoke |
| OA-15 | Medium (UX) | In-page links had no `href` (`safeHref` rejected `#fragment`) | `safeHref` allows `#[A-Za-z0-9_-]` | TC-UI-07, E2E-FT-06 |
| OA-16 | Low (a11y) | Evidence links inside `<summary>` (nested interactive controls) | Links moved into the expanded body | E2E-A11Y-01 |
| OA-17 | Medium (correctness) | A slow page load could overwrite the page the visitor had since moved to | Render tokens; scoped `show()` | TC-UI-05, E2E-RS-07 |
| OA-18 | Low (offline) | Opening a never-visited page offline returned raw JSON from the service worker | Offline HTML fallback | TC-SEC-03 |
| OA-19 | Medium (UX) | A hung API request took ~47 s to show an error | One retry on timeout; slow-connection hint after 6 s | E2E-RS-04 |
| OA-20 | Medium (errors) | A database outage surfaced as a generic 500 | 503 `storage_unavailable` + `Retry-After: 5` | TC-ERR-07/08 |
| OA-21 | Low (CI) | The ruleset required signed commits, which GitHub Desktop doesn't make | Owner turned off *Require signed commits* | — |

---

## How to log an issue

1. Take the next free ID (`OA-<n>`; limitations `OA-L<n>`; dependency advisories `DEP-<n>`). The next free IDs are **OA-80** and **OA-L6**.
2. Add it to **Open** with severity, owner and next step. If it's a limitation or an accepted risk, put it in **Planned fixes** with a target instead.
3. When it's fixed, move the row to the release's **Fixed** table with the test that guards it, and mention the ID in CHANGELOG and VERSION-HISTORY.
