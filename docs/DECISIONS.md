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
