# Product roadmap

_Owner: product · Last reviewed: 2026-12-08 (after v1.3.0) · Review cadence: every release and at least monthly_

This roadmap says **what we're building next, why, and how we'll know it worked**. Shipped work lives in [VERSION-HISTORY.md](VERSION-HISTORY.md); defects and limitations are tracked in [ISSUES.md](ISSUES.md); design choices in [DECISIONS.md](DECISIONS.md). Items move between horizons as evidence comes in; dates are targets, not promises.

## 1. Vision and who it's for

**Vision.** Any developer, or any AI agent acting for one, can find out in a minute what it really takes to ship an OAuth integration with a provider: the effort, the approval wait, what can block it and which steps can be automated, with evidence for every claim.

| Audience | Job to be done | What they need from us |
|---|---|---|
| Developers and founders planning an integration | "Should we build on this provider now, and how long until we can launch?" | Honest difficulty, hands-on time vs. approval wait, the gate, and blockers up front |
| Engineers doing the setup | "Walk me through it without surprises." | Ordered steps, who does what (agent vs. you), scopes that trigger review, drafts for review forms |
| Agent builders | "Let my agent prepare as much as it safely can." | Machine-readable guides and clear limits on what an agent may do |
| Portfolio visitors | "Show me a real multi-agent system working." | A fast, trustworthy demo with visible maker–checker steps |

## 2. Outcomes and success metrics

| Metric (north star in bold) | Today (v1.3.0) | Target | How it's measured |
|---|---|---|---|
| **Guides a visitor trusts enough to act on** (share of guides verified ≤ 90 days ago with no open "wrong/outdated" feedback) | 9/9 curated, verified 2026-12-08 | ≥ 90% of library, always | `last_verified` + feedback table |
| Library coverage | 9 providers | 25 by v1.6, 100 long-term | `/api/guides` count |
| Claim accuracy (spot-check error rate) | 3 corrections in v1.0 spot-check, 0 since | < 2% of sampled claims | [VERIFICATION.md](VERIFICATION.md) each release |
| Generation success rate (live runs that publish) | not yet measured in production (OA-13) | ≥ 85% | `runs` table status |
| Cost per generated guide | uncapped per run (OA-L2) | hard ceiling, configurable | token usage per run |
| Page experience | Lighthouse 100 ×4, CLS 0, ~40 KB/page | Stay at ≥ 95 on every page | Lighthouse CI on every PR |
| Accessibility | 0 serious/critical (WCAG 2.1 AA) | 0, always | axe in CI |
| Reliability | smoke 33/33 after each deploy and daily | 99.9% monthly | smoke workflow + Workers observability |

## 3. Now: v1.4 "Trust at scale" (target: January 2027)

The library is only valuable if it stays correct. v1.4 makes freshness automatic and costs predictable before we grow the library.

| # | Item | Type | Problem → outcome | Priority | Effort | Status |
|---|---|---|---|---|---|---|
| N1 | **Freshness job** | Feature | Provider policies change silently → a weekly cron re-runs the probes for every published guide and flags guides whose results changed; flagged guides show "needs re-check" | P0 | M | Ready to start |
| N2 | **Feedback → re-research queue** | Feature | "Wrong/outdated" feedback goes nowhere today → it queues the guide for re-research and shows a notice on the guide until done | P0 | M | Ready to start |
| N3 | **Per-run token budget** | Enhancement | One runaway run could cost far more than expected (OA-L2) → abort between stages when cumulative usage passes `RUN_TOKEN_BUDGET`; refund the visitor | P0 | S | Ready to start |
| N4 | **Logos for generated guides** | Enhancement | New guides fall back to monograms → curate a logo when a generated guide is promoted to the library; document the licence check | P2 | S | Design |
| N5 | Fix Cloudflare branch-preview builds (OA-22) | Bug / ops | Preview builds fail on PRs → set the non-production deploy command to `npx wrangler versions upload` | P1 | XS | Needs owner (dashboard) |
| N6 | Run migrations on deploy (OA-25) | Bug / ops | The production deploy command skips D1 migrations → `npm run deploy:ci` + D1 Edit on the build token, before the next schema change | P1 | XS | Needs owner (dashboard) |
| N7 | Remove or replace the unintended API key (OA-13) | Bug / ops | Generation looks enabled but fails → delete the secret, or set a real key with a spend limit | P1 | XS | Needs owner |
| N8 | Required status checks on the ruleset | Process | CI can't block a direct push to main → require the `ci.yml` jobs and pull requests | P1 | XS | Needs owner |
| N9 | One verified live generation (TC-M-05) | Quality | Generation has only been tested with a scripted model → run one guide end to end in production and record it in VERIFICATION.md | P1 | XS | Needs owner (spend approval) |

**Shipped in v1.3.1 (2026-12-09):** listed on jayantgoswami.com (case study, demo and home card, portfolio v1.7.0); post-deploy live browser suite in six browser/device profiles plus a slow network; rollback plan for every release; review-period run caps (1 per visitor, 10 per day); Web Analytics CSP fix (OA-27).

## 4. Next: v1.5–v1.6 "Durable, open and bigger" (target: Q1 2027)

| # | Item | Type | Why it matters | Priority | Effort | Depends on |
|---|---|---|---|---|---|---|
| X1 | **Durable runs** on Cloudflare Workflows or Queues | Feature | Closing the tab can stop a run (OA-L1); runs should survive disconnects, retry failed stages and resume | P0 | L | N3 |
| X2 | **Public JSON API** with keys and rate limits | Feature | Agent builders want guides inside their own tooling | P1 | M | X1 for generation endpoints |
| X3 | **Library growth to 25 providers**, chosen by search volume and "not found" queries | Feature | Coverage drives repeat visits | P1 | M | N1, N2 (keep quality as we grow) |
| X4 | **Guide diff view** ("what changed since you last looked") | Enhancement | Returning users want the delta, not a re-read | P2 | M | N1 |
| X5 | **Turnstile on by default** for public generation | Enhancement | Abuse protection before wider promotion | P1 | S | — |
| X6 | **Portfolio card and demo video** on jayantgoswami.com | Go-to-market | Visitors need a 60-second story | P1 | S | v1.4 stable |
| X7 | Hands-on device pass (real iPhone Safari, Samsung Internet) | Quality | Engines are automated; real devices still differ | P2 | XS | — |

## 5. Later: exploring (2027)

| Idea | Hypothesis | What would make us commit |
|---|---|---|
| Authenticated **setup assist** (with the developer's OAuth consent, an agent pre-fills redirect URIs and scopes through provider management APIs such as Slack manifests and Entra app registration) | Cuts hands-on time by half for supported providers | Two providers with stable management APIs; a safe design where the human still accepts terms and submits for review |
| **Per-scope pages** (which exact scope triggers which review) | Scope choice is the biggest driver of approval time | Repeated feedback asking about specific scopes |
| **Long-tail library (100 providers)** | Most "not found" searches are long-tail SaaS | X3 proves quality holds at 25 |
| Team workspaces (shared progress, notes) | Integrations are team efforts | Demand signals from the API (X2) |

## 6. Enhancements backlog (unscheduled, ranked)

1. Guide page: sticky mini-header with the provider logo and progress on long guides.
2. Library: "recently viewed" row from local history (no server storage).
3. Compare two providers side by side (difficulty, wait, gate).
4. Printable one-page summary per guide.
5. Keyboard navigation between steps (`j`/`k`).

## 7. Bug fixes and technical debt

| ID | Item | Severity | Plan | Target |
|---|---|---|---|---|
| OA-13 | Unintended `ANTHROPIC_API_KEY` in production | Medium | Owner action (N7) | v1.4 |
| OA-22 | Branch-preview builds fail | Low | Owner action (N5) | v1.4 |
| OA-25 | Production deploy command skips migrations | Low (no pending migrations) | Owner action (N6) | Before the next schema change |
| OA-26 | Cloudflare bot-detection snippet blocked by CSP (console only) | Low | Accepted; revisit if Bot Fight Mode is replaced by Turnstile + rate limits | Watch |
| OA-27 | Web Analytics beacon blocked by CSP | Low | Fixed in v1.3.1 | Done |
| OA-L1 | Runs tied to the open connection | Limitation | Durable runs (X1) | v1.5 |
| OA-L2 | No per-run cost ceiling | Limitation | Token budget (N3) | v1.4 |
| OA-L3 | Slack OIDC authorize can't be verified unauthenticated | Limitation | Accept; revisit with a browser-based probe | Later |
| OA-L4 | Policy claims can only be `sourced` | By design | Human spot-check each release | Ongoing |
| DEP-001 | Dev-only Lighthouse CI advisories | Accepted | Upgrade when `@lhci/cli` updates | Watch |

## 8. Risks and dependencies

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Provider policies change between checks | High | High: wrong guidance | Freshness job (N1), verified dates on every guide, feedback loop (N2) |
| Model or API cost spikes from abuse | Medium | Medium | Daily caps today; token budget (N3); Turnstile (X5) |
| A brand asks for its logo to be removed | Low | Low | `PROVIDER_LOGOS` switch and per-file removal; the monogram fallback is automatic |
| Cloudflare platform changes (Workers Builds, previews) | Medium | Low | Manual deploy workflow as a fallback; smoke test on every deploy |

## 9. Not doing (and why)

- **Automating provider sign-ups or review submissions.** Terms acceptance and review submissions must stay with a human ([DECISIONS.md D3](DECISIONS.md)).
- **Accounts or cookies for visitors.** Progress stays in the browser; this keeps privacy simple and the footer promise true.
- **Third-party analytics or error SDKs.** Same-origin logs and traces cover our needs without sending visitor data elsewhere.
