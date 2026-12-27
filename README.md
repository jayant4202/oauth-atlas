# OAuth Atlas

**Know what it takes to ship an OAuth app before you start.**

Before your users can connect an app to your product or agent, you need an OAuth app registered with that provider. Sometimes that takes ten minutes. Sometimes it means a paid security assessment and weeks of waiting. OAuth Atlas gives developers and agent builders a guide per provider covering:

- **Difficulty, hands-on time and approval wait**, shown separately, because the wait is usually what hurts.
- **The approval gate**: self-serve, optional review, required review, security assessment or partner approval, and exactly when it applies.
- **A step-by-step path**, with each step marked as something **an agent can do** or something **you** must do (accounts, legal, payment, video, submitting).
- **Requirements, scope tiers, nuances and blockers**, plus ready-to-use drafts such as scope justifications.
- **Evidence on every claim**: `tested` (a live probe passed), `sourced` (a retrieved page says so) or `uncertain`.
- **Kept fresh**: a daily job re-runs each guide's live checks every 7 days, and reader reports of "wrong" or "outdated" put a **Needs re-check** notice on the guide until it is re-researched.

When generation is available, type any provider and a multi-agent pipeline researches the provider, probes its OAuth endpoints, writes the guide, checks it, and publishes a shareable page. You watch each step as it happens.

- **Live:** https://oauth-atlas.apps.jayantgoswami.com (part of [jayantgoswami.com](https://jayantgoswami.com) prototypes; case study at [jayantgoswami.com/case-studies/oauth-atlas](https://jayantgoswami.com/case-studies/oauth-atlas))
- **Library:** 9 curated guides covering every difficulty level and five gate types: GitHub, Google Workspace (Gmail), HubSpot, LinkedIn, Microsoft 365, Notion, Salesforce, Slack and Zoom.
- **What was checked and corrected:** [docs/engineering/VERIFICATION.md](docs/engineering/VERIFICATION.md)
- **Reviewer guide and demo script:** [docs/product/SUBMISSION.md](docs/product/SUBMISSION.md)

---

## Quick start (local)

Requirements: Node 20+ (tested on 26) and npm. No Cloudflare account is needed to run locally.

```bash
npm ci
npm test                    # 113 tests: schema, evidence rules, pipeline, API, DB, UI
npm run db:migrate:local    # create the local D1 (SQLite) database
npm run db:seed:local       # load the curated library
npm run dev                 # http://localhost:8787
```

The library works without any keys. To try **live generation** locally, put your key in `.dev.vars` (git-ignored; see `.dev.vars.example`):

```
ANTHROPIC_API_KEY=...
VISITOR_HASH_KEY=any-long-random-string
```

Deploying to Cloudflare is covered in [docs/engineering/SETUP.md](docs/engineering/SETUP.md#deploy-to-cloudflare). It takes about 10 minutes.

## How it works

```
browser ── POST /api/generate (SSE) ──► Worker orchestrator
                                         │
   1 Researcher (Claude + web_search/web_fetch) ─► dossier of findings with URLs
   2 Grounding check (code) ─► keeps only URLs the tools actually retrieved
   3 Prober (code, no LLM) ─► discovery doc, authorize endpoint, doc links
   4 Writer = MAKER (Claude, JSON-schema output) ─► draft guide
   5 Evidence gate (code) ─► drops unknown sources/links, downgrades unsupported claims
   6 Checker = CHECKER (Claude) ─► pass / revise; may only LOWER claim status
        └─ revise → back to 4 (bounded by CHECKER_MAX_REVISIONS)
   7 Publish versioned guide (D1) ─► /g/<slug>, /g/<slug>.md
```

Details: [docs/engineering/ARCHITECTURE.md](docs/engineering/ARCHITECTURE.md).

## Key decisions

1. **Evidence labels are enforced in code, not left to the model's judgement.** A model can't mark something `tested`; only a passing probe can. A `sourced` claim must cite a URL the web tools actually returned in that run, so hallucinated citations are removed. The Checker can lower a label but never raise one.
2. **Maker–checker with deterministic gates on either side.** Two LLM roles (Writer and Checker) review each other. Plain code sits between them, so the most important rules don't depend on a prompt being followed.
3. **Agents research and probe; they don't sign in or submit.** "Attempting setup" here means unauthenticated, safe checks (discovery documents, an authorize request with an unregistered `client_id`, link checks). Creating developer accounts, accepting terms, paying or submitting for review stays with the developer, and every guide says so. That is the honest split between agent and human for this task today.
4. **A curated library plus on-demand generation.** Nine guides were researched, probed and spot-checked by hand so the page is useful at once and generation cost stays bounded. Asking for an app already in the library returns the cached guide (fresh for 30 days) instead of spending a run.
5. **One self-contained Cloudflare Worker with D1.** There is no separate front-end host, and the UI is inlined into the bundle. The live progress stream uses SSE over a single POST, so it needs no queue or websocket infrastructure. The design follows the portfolio's [prototype hosting rules](https://github.com/jayant4202/portfolio/blob/portfolio-main/docs/PROTOTYPES.md): one Worker per prototype, secrets only as Worker secrets, fail-closed spend caps, pseudonymous rate limits and optional Turnstile.
6. **Everything is configurable.** Models, effort, tool budgets, revision rounds, probe limits, rate limits, caching and logging are Worker vars with clamped defaults ([docs/engineering/SETUP.md#configuration](docs/engineering/SETUP.md#configuration)).
7. **Versioned, structured guides.** Guides are JSON with a `schema_version`, stored as immutable versions, so re-research creates v2 and keeps v1. A Markdown export exists for pasting into tickets or agent context.

More in [docs/product/DECISIONS.md](docs/product/DECISIONS.md).

## Limitations

- **Policy can't be probed.** `tested` covers endpoints and links only. Approval requirements and timelines are at best `sourced`, and provider pages change. Two timeline claims were wrong in the first spot-check ([VERIFICATION.md](docs/engineering/VERIFICATION.md)).
- **Generated guides are only as good as public docs.** Partner programmes such as LinkedIn's are discretionary and barely documented, so those guides will be mostly `uncertain`, which is correct.
- **No authenticated setup.** The agents never create apps or submit reviews, so steps behind a login aren't verified end to end.
- **A run takes about 2–4 minutes and is tied to the open connection.** Brief network drops are handled: the page polls the run's status. But if the tab is closed for more than about 30 seconds, the run may stop and is marked `abandoned`; the run log keeps the steps completed so far. A queue-based runner is on the [roadmap](docs/product/ROADMAP.md).
- **Costs are capped, not yet measured live.** Daily per-visitor and global run caps (this deployment: 1 per visitor, 10 for the whole site) plus a per-run token ceiling (`RUN_TOKEN_BUDGET`, 500k tokens). A run is expected to cost roughly $1–3, but no live run has been measured in production yet.
- **Freshness covers endpoints, not policy.** The re-check job notices when an endpoint or link starts behaving differently; a changed review policy is only caught by reader reports and the release spot-check.
- **English only.** Provider-specific edge cases (regional clouds, government tenants) are out of scope.

## Devices, browsers and slow connections

- **Responsive** from 320 px phones to desktop. Touch targets are at least 44 px on touch screens. The header stays on one line on small phones and moves its links behind a menu button.
- **Browsers:** current Chrome, Edge, Firefox and Safari (desktop and iOS), Samsung Internet, and other ES2020 browsers. Older browsers see a fallback message that links to the plain-Markdown guides (`/g/<app>.md`).
- **Low connectivity:** a service worker caches the app shell and every guide you open, so guides you've seen open offline, marked as a saved copy. API calls have timeouts and retry with backoff. A dropped live-generation stream falls back to polling the run's status. An offline banner explains what still works. Pages weigh about 40–60 KB uncompressed (HTML, CSS, JS and small bundled SVG logos), with no web fonts or third-party requests.
- **Errors:** timeouts, no response, dropped connections, rate limits, Cloudflare error pages and database outages each get a clear message, a *Try again* button and a reference id; failures are reported (PII-redacted) to the Worker's logs.
- **Comparing:** one line per provider with difficulty, your time, what blocks you and the provider's wait. On a phone the longest guide is under five screens, with everything else one tap away.
- **Speed:** Lighthouse 100 for performance, accessibility, best practices and SEO on every page; about 40 KB per page; guides prefetch on hover.
- **Accessibility:** WCAG 2.1 AA checked with axe on every release; skip link, landmarks, visible focus, `prefers-reduced-motion`, `forced-colors` (Windows high contrast). **Themes:** Dark (default), Light or System, chosen from the header and remembered on the device; axe runs in both.

## Deployment

Releases are committed from GitHub Desktop (a pre-commit hook checks for secrets and runs the tests). Cloudflare Workers Builds deploys `oauth-atlas-main`; GitHub Actions runs the CI gates (secrets scan, Semgrep, audit, unit, Playwright on 6 browser projects with accessibility and security checks, Lighthouse) and a smoke test against the deployed commit. Step by step: [docs/engineering/OPERATIONS.md](docs/engineering/OPERATIONS.md#releases-github-desktop--cloudflare). Testing policy: [docs/engineering/TESTING.md](docs/engineering/TESTING.md).

## Repository layout

```
src/               Worker: router, agents (researcher/writer/checker prompts, orchestrator, prober), lib, db
public/            UI (vanilla JS, no framework); inlined at build time
public/logos/      provider logos (SVG, validated at build; provenance in SOURCES.md)
migrations/        D1 schema (numbered, additive)
seed/guides/       curated guides (JSON) → seed/seed.sql
scripts/           build-assets, build-seed (validates), probe-seed (live probes), add-logo (logo:add), smoke.sh (production checks)
tests/             vitest suites (TC-* ids map to docs/engineering/TESTING.md → Part 2)
tests/e2e/         Playwright: pages, features, resilience, security, themes/re-check, redesign (E2E-* ids)
.githooks/         pre-commit hook (secrets + tests), enabled with git config core.hooksPath .githooks
.github/workflows/ ci.yml (gates), smoke.yml (post-deploy + daily), deploy-manual.yml (fallback)
docs/              product/ and engineering/ documentation
```

## Documentation

Start at [docs/](docs/README.md).

| You want | Read |
|---|---|
| The product: plans, priorities and reasons | [Product](docs/product/README.md) |
| To build, run or review it | [Engineering](docs/engineering/README.md) |
| What changed | [CHANGELOG](CHANGELOG.md) |
| How it is protected | [SECURITY](SECURITY.md), [PRIVACY](PRIVACY.md) |
| Where the pictures, icons and fonts come from | [SOURCES](SOURCES.md) |

## Credentials

This repository contains **no credentials**. The Anthropic API key, Turnstile secret and visitor-hash key are Cloudflare Worker secrets (`wrangler secret put …`). Locally they go in `.dev.vars`, which is git-ignored. The D1 `database_id` in `wrangler.jsonc` is a placeholder until you create your own database.

## License

**Proprietary, all rights reserved.** © 2026 Jayant Goswami. You may view the code and use the live site for personal evaluation; copying, modifying, hosting or any other use needs a paid written licence, the same policy as the [portfolio](https://github.com/jayant4202/portfolio). Full terms: [LICENSE](LICENSE), also at [/licence](https://oauth-atlas.apps.jayantgoswami.com/licence). Versions before 2.1.1 were offered under the MIT License.
