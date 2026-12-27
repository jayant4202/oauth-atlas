# Decision records

## D1. Evidence labels enforced by code, not prompts

**Context:** Developers act on these guides, and a confident wrong statement costs them weeks. LLMs over-claim and fabricate citations.
**Decision:** Three labels. `tested` needs a passing deterministic probe, `sourced` needs a URL the tools actually retrieved, and everything else is `uncertain`. Plain-code gates (`groundDossier`, `enforceEvidence`, `applyClaimUpdates`) enforce this between LLM stages.
**Consequence:** Guides look less certain than a typical blog post. That is intended: "uncertain" is information too.

## D2. Maker–checker with an orchestrator, not one big agent

**Decision:** Separate roles with separate prompts: Researcher (tools, no writing), Writer (structured output, no tools), Checker (review only, can only lower labels). A code orchestrator sequences them, bounds revisions and persists every step.
**Why:** Smaller, auditable responsibilities; a Checker that doesn't share the Writer's context; deterministic control flow; a per-step log for users. This also follows the portfolio standard (multi-agent, maker–checker, orchestration layer).
**Trade-off:** About 3–5 model calls per guide, which costs more than one call.

## D3. "Attempt setup" means unauthenticated probes, not account automation

**Decision:** Agents probe discovery documents, authorize endpoints (with an unregistered client_id) and doc links. They never sign in, create apps, accept terms or submit for review.
**Why:** Security (no credentials handled), provider terms, and honesty. The "agent vs. you" split in every guide reflects what an agent can really do today.

## D4. Curated library plus on-demand generation

**Decision:** Ship 9 hand-verified guides that cover the spectrum (easy/self-serve GitHub up to very hard/security-assessment Gmail and partner-approval LinkedIn), and generate the rest on demand with a 30-day cache.
**Why:** The experience is useful with no API spend; the curated guides double as test fixtures and as quality exemplars for the Writer.

## D5. Single Cloudflare Worker + D1, SSE over POST

**Decision:** Assets are inlined into the Worker bundle. Progress is streamed with SSE on the POST response while the pipeline runs in `waitUntil`.
**Why:** One deployable unit per prototype (per portfolio PROTOTYPES.md), no CORS, no extra infrastructure, and the same artifact runs in tests, `wrangler dev` and production.
**Trade-off:** A run depends on the connection (see ROADMAP: Workflows).

## D6. Model and API features

**Decision:** `claude-opus-5-5` for all agents by default (configurable per agent), adaptive thinking, `output_config.effort` (Checker high), JSON-schema structured outputs for Writer and Checker, server-side `web_search` / `web_fetch` (2026-02-09 versions) for the Researcher, and server-side fallbacks.
**Why:** Research and judgement quality matter more than latency here. Structured outputs remove parse failures. Server tools return the retrieved URLs that grounding needs.

## D7. Vanilla JS UI, strict CSP

**Decision:** No framework, no build step for the UI, DOM via `textContent` only, no inline script or style.
**Why:** The whole page renders model output, so XSS resistance by construction matters more than developer ergonomics. The UI is small.

## D8. Guides as versioned JSON documents

**Decision:** `guide_versions.content_json` holds the full guide with `schema_version`. Summary columns are denormalised for listing. Publishing supersedes and never overwrites.
**Why:** Guide shape will evolve faster than the DB. History supports "what changed" and rollback without migrations.

## D9. Cloudflare Workers Builds deploys; GitHub Actions gates and verifies

**Decision:** Deploys run in Cloudflare's Git integration (Workers Builds) on commits to `oauth-atlas-main`, as on the portfolio site. GitHub Actions runs the test and security gates and a post-deploy smoke test; a confirmation-gated manual workflow is the fallback.
**Why:** The owner commits releases from GitHub Desktop. Keeping deploy credentials in Cloudflare instead of GitHub shrinks the CI attack surface, and one pipeline shape across projects is easier to operate.

## D10. Service workers blocked in tests; `upgrade-insecure-requests` only in production

**Decision:** Playwright blocks service workers except in the offline tests (Chromium). The CSP directive `upgrade-insecure-requests` is sent only when `ENVIRONMENT=production`.
**Why:** Request mocks can't see requests a service worker handles, and WebKit upgrades `http://localhost` subresources, breaking local tests. Production keeps the directive (TC-SEC-01, smoke test).

## D11. Browser error reporting to structured logs

**Decision:** The UI reports uncaught errors, API 5xx, render failures and dropped streams to `POST /api/client-error`, which validates, redacts and logs them. No third-party error service.
**Why:** Visitors' failures were invisible. Same-origin logging keeps data (and PII) inside the deployment, needs no extra CSP origin, and correlates with request traces through the trace id. A config switch turns it off.

## D12. Bundled, validated provider logos (not hot-linked favicons)

**Decision:** Provider logos are SVG files committed to `public/logos/` from sources whose licence allows redistribution (Wikimedia Commons public domain/MIT, Simple Icons CC0), checked by the build and served from the Worker. No logo service or favicon fetch at runtime.
**Why:** Hot-linking would add third-party requests (privacy, CSP changes, broken images) and fetching provider favicons server-side would add an SSRF surface. Favicons also came in inconsistent sizes. Bundled SVGs are crisp, tiny (≤ 8 KB) and cacheable forever. Several brands (Microsoft, Slack, LinkedIn, Salesforce) were removed from Simple Icons at their request, so each logo's source and licence are recorded, and logos can be switched off with `PROVIDER_LOGOS` or removed per file.

## D13. One testing document; separate version history

**Decision:** Testing strategy, the test case catalogue and results live in one [TESTING.md](../engineering/TESTING.md). Release narratives live in [VERSION-HISTORY.md](../engineering/VERSION-HISTORY.md), next to the terse CHANGELOG.
**Why:** Three testing files drifted apart (counts in one, IDs in another). One document keeps a test ID, what it proves and its latest result in one place. Product-facing release notes answer "why and what changed for users", which the CHANGELOG format isn't meant to.

## D14. Logo licence allowlist enforced by the build

**Decision:** A logo ships only if `public/logos/SOURCES.md` records its origin and a licence from a fixed allowlist (`LOGO_LICENCES` in `scripts/logo-check.mjs`: MIT, CC0-1.0, Public domain, Apache-2.0, CC-BY-4.0). `npm run build` fails otherwise; `npm run logo:add` is the one way to add one.
**Why:** Generated guides will want logos, and adding them by hand is where unclear provenance creeps in. Permissive licences only, so no share-alike or non-commercial terms reach the site. Changing the allowlist is a code change with review, not a judgement call at copy time.

## D15. Freshness from stored probes; reader reports open a queue, not a rewrite

**Decision:** The daily freshness job re-runs the guide's own stored probes (no model calls) and only a pass↔fail flip counts as a change; reader reports and flips open one item per (guide, reason) in `recheck_queue`. Nothing rewrites a guide automatically: a person re-researches or dismisses.
**Why:** Re-running probes is free and deterministic; re-researching costs money and can introduce new errors, so it needs a human decision. Ignoring moves to or from "inconclusive" (rate limits, bot walls) avoids false alarms. One open item per reason keeps the queue small and lets counts accumulate.

## D16. Dark-first themes without inline script

**Decision:** Dark is the default; Light and System are opt-in and stored in `localStorage` (`oa-theme`). A tiny same-origin classic script (`/theme.js`) in `<head>` applies the choice before first paint; the HTML carries `data-theme="dark"` so the page is dark without JavaScript.
**Why:** The brand reads as a developer tool and the owner asked for dark by default. An inline script would avoid one request but would need `unsafe-inline` or a hash in the CSP; a cached same-origin file keeps the CSP strict and still prevents a flash.

## D17. The gate and the route, drawn from guide data

**Decision:** The library is one aligned line per provider with range bars; the guide is one route of steps. The visual anchor is a drawing of the approval gate, one per gate type. Three directions were built and scored by someone who hadn't designed them: the route 84, the gates 78, the map 73. The owner chose the best of the route and the gates.
**Why:** Visitors compare first and read second. The drawing answers "what blocks me" before any text does, and it can't drift from the facts because the guide's gate type picks it.
**Trade-off:** Bars use a stretched scale so 15 minutes and 40 hours both stay visible. The page says so.

## D18. Everything stays on the page; only the current step is open

**Decision:** The current step is open with its evidence. Other steps show who, how long and how well supported. Later sections are closed. All of it stays in the page, opens from old links and prints in full.
**Why:** It cuts the longest guide on a phone by about three quarters without deleting a fact. A test compares every guide file with its page (E2E-RD-18).

## D19. Generation is offered only after a free check of the key

**Decision:** Token counting, which Anthropic documents as free, tells us whether the key and models work. No recent success means unavailable. An outage at Anthropic doesn't count against the key for up to 48 hours. A real run that fails on the key switches generation off at once.
**Why:** A key that exists isn't a key that works (OA-13), and a visitor shouldn't be the one to find out. No answer from the server also counts as unavailable, because a missing button costs less than a broken promise.
**Trade-off:** One more table, and a new key takes up to an hour to be noticed. The check can't see an empty balance.

## D20. Generation is always visible, and switched off when it can't run

**Decision:** The menu link, form and buttons stay on the site at all times. While generation is off they're disabled, with the reason beside them. This replaces the part of D19 that removed them; the free key check stays.
**Why:** Generating a guide is what the product is for. Hiding it kept the site honest but hid its purpose (OA-64).
**Trade-off:** Visitors see an action they can't use yet.
