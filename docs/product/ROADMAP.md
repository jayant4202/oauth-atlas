# Product roadmap

_Owner: product · Last reviewed: 2027-01-02 (v2.2.0) · Review cadence: every release and at least monthly_

This roadmap says **what we're building next, why, and how we'll know it worked**. Shipped work lives in [VERSION-HISTORY.md](../engineering/VERSION-HISTORY.md); defects and limitations are tracked in [ISSUES.md](../engineering/ISSUES.md); design choices in [DECISIONS.md](DECISIONS.md). Items move between horizons as evidence comes in; dates are targets, not promises.

## 1. Vision and who it's for

**Vision.** Any developer, or any AI agent acting for one, can find out in a minute what it really takes to ship an OAuth integration with a provider: the effort, the approval wait, what can block it and which steps can be automated, with evidence for every claim.

| Audience | Job to be done | What they need from us |
|---|---|---|
| Developers and founders planning an integration | "Should we build on this provider now, and how long until we can launch?" | Honest difficulty, hands-on time vs. approval wait, the gate, and blockers up front |
| Engineers doing the setup | "Walk me through it without surprises." | Ordered steps, who does what (agent vs. you), scopes that trigger review, drafts for review forms |
| Agent builders | "Let my agent prepare as much as it safely can." | Machine-readable guides and clear limits on what an agent may do |
| Portfolio visitors | "Show me a real multi-agent system working." | A fast, trustworthy demo with visible maker–checker steps |

## 2. Outcomes and success metrics

| Metric (north star in bold) | Today (v2.2.0) | Target | How it's measured |
|---|---|---|---|
| **Guides a visitor trusts enough to act on** (share of guides verified ≤ 90 days ago with no open "wrong/outdated" feedback) | 9/9 curated, verified 2026-12-08; now checked automatically every 7 days | ≥ 90% of library, always | `last_verified` + open items in `recheck_queue` |
| Library coverage | 9 providers | 25 by v2.2, 100 long-term | `/api/guides` count |
| Claim accuracy (spot-check error rate) | 3 corrections in v1.0 spot-check, 0 since | < 2% of sampled claims | [VERIFICATION.md](../engineering/VERIFICATION.md) each release |
| Generation success rate (live runs that publish) | not yet measured in production (OA-13) | ≥ 85% | `runs` table status |
| Cost per generated guide | capped by `RUN_TOKEN_BUDGET` (500k tokens) | ≤ budget on 100% of runs; median measured after N9 | `meta.tokens_used`, `budget_exceeded` count |
| Time from a provider change to a flag | unknown before v1.4 | ≤ 7 days (freshness interval) | `freshness_changed` logs |
| Page experience | Lighthouse 100 ×4, CLS 0, ~40 KB/page | Stay at ≥ 95 on every page | Lighthouse CI on every PR |
| Accessibility | 0 serious/critical (WCAG 2.1 AA), dark and light themes | 0, always | axe in CI |
| Reliability | smoke 33/33 after each deploy and daily | 99.9% monthly | smoke workflow + Workers observability |

## 3. Now: v2.1 "Owner-ready and durable" (target: January 2027)

**Shipped in v2.2.0 (2027-01-02), "Found by people who tried to break it":** search by other names, safe step progress, recovery from bad connections, keyboard and contrast fixes, and a feedback control one person can't abuse. See [VERSION-HISTORY](../engineering/VERSION-HISTORY.md#220--found-by-people-who-tried-to-break-it).

**Shipped in v2.1.1 (2026-12-27):** proprietary licence, the same policy as the portfolio (OA-66).

**Shipped in v2.1.0 (2026-12-27), "Off, not hidden":** generation is always visible and shown switched off when it can't run; licence, privacy and disclaimer pages; one-line footer. See [VERSION-HISTORY](../engineering/VERSION-HISTORY.md#210--off-not-hidden).

**Shipped in v2.0.0 (2026-12-26), "Know in a minute, then follow the route":** the redesigned interface and a free key check, so generation is offered only when it works. See [VERSION-HISTORY](../engineering/VERSION-HISTORY.md#200--know-in-a-minute-then-follow-the-route).

v1.4 made freshness automatic and costs bounded. What stands between us and wider promotion now is mostly owner setup (one verified live run, a deploy that applies migrations) and runs that survive a closed tab.

| # | Item | Type | Problem → outcome | Priority | Effort | Status |
|---|---|---|---|---|---|---|
| N9 | One verified live generation (TC-M-05) | Quality | Generation (and now the token budget) has only been tested with a scripted model → run one guide end to end in production, record cost and result in VERIFICATION.md, and set `RUN_TOKEN_BUDGET` from it | **P0** | XS | Needs owner (spend approval, ~$1–3) |
| N7 | Remove or replace the unintended API key (OA-13) | Bug / ops | Visitors see generation switched off, but the key is still there → delete the secret, or set a real key with a provider spend limit | P1 | XS | Needs owner |
| N11 | Portfolio preview image and case study for the new interface | Go-to-market | The portfolio still shows the old screens → new preview image, screenshots and wording | P1 | XS | After the v2.0.0 deploy |
| N8 | Required status checks on the ruleset | Process | CI can't block a direct push to main → require the `ci.yml` jobs | P1 | XS | Needs owner |
| X1 | **Durable runs** on Cloudflare Workflows or Queues | Feature | Closing the tab can stop a run (OA-L1) → runs survive disconnects, retry failed stages and resume | P0 | L | Design; N3 shipped |
| N12 | **Times that can be compared** (OA-79) | Content | Headline times include different things per provider → one rule, nine guides researched again, corrections shipped as a migration | P1 | S | Needs owner's OK to change guide facts |
| N10 | **Re-check queue view for the owner** | Enhancement | Queue review is SQL today → a read-only, access-protected page listing open items with one-click dismiss | P2 | S | Idea |

**Shipped in v1.4.0 (2026-12-10), "Trust at scale":** N1 freshness job (daily cron re-runs stored live checks; pass↔fail flips flag the guide), N2 feedback → re-check queue with a *Needs re-check* notice and card tag, N3 per-run token budget with refund (closes OA-L2), N4 logo promotion script and build-enforced licence allowlist; Dark / Light / System themes (dark default); spacing fix; semver-only footer; CodeQL alert #1 fixed (OA-28); `/new?q=` links no longer start paid runs (OA-29); seed no longer deletes feedback (OA-32). See [VERSION-HISTORY](../engineering/VERSION-HISTORY.md#140--trust-at-scale).

**Shipped in v1.3.1 (2026-12-09):** listed on jayantgoswami.com; post-deploy live browser suite; rollback plan for every release; review-period run caps; Web Analytics CSP fix (OA-27).

## 4. Next: v2.2 "Open and bigger" (target: Q1 2027)

| # | Item | Type | Why it matters | Priority | Effort | Depends on |
|---|---|---|---|---|---|---|
| X2 | **Public JSON API** with keys and rate limits | Feature | Agent builders want guides inside their own tooling | P1 | M | X1 for generation endpoints |
| X3 | **Library growth to 25 providers**, chosen by search volume and "not found" queries | Feature | Coverage drives repeat visits | P1 | M | N1, N2 shipped; N9 (proven live run) |
| X4 | **Guide diff view** ("what changed since you last looked") | Enhancement | Returning users want the delta, not a re-read; freshness history now records what changed | P2 | M | N1 shipped |
| X8 | **Automatic re-research of flagged guides** (owner-approved, within the daily caps) | Feature | Today a person starts re-research by hand → a queued item can be re-researched with one approval | P2 | M | N9, X1 |
| X5 | **Turnstile on by default** for public generation | Enhancement | Abuse protection before wider promotion | P1 | S | — |
| X6 | **Demo video** on jayantgoswami.com (card and case study shipped in 1.3.1) | Go-to-market | Visitors need a 60-second story | P1 | S | N9 |
| X7 | Hands-on device pass (real iPhone Safari, Samsung Internet) | Quality | Engines are automated; real devices still differ | P2 | XS | — |

## 5. Later: exploring (2027)

| Idea | Hypothesis | What would make us commit |
|---|---|---|
| Authenticated **setup assist** (with the developer's OAuth consent, an agent pre-fills redirect URIs and scopes through provider management APIs such as Slack manifests and Entra app registration) | Cuts hands-on time by half for supported providers | Two providers with stable management APIs; a safe design where the human still accepts terms and submits for review |
| **Per-scope pages** (which exact scope triggers which review) | Scope choice is the biggest driver of approval time | Repeated feedback asking about specific scopes |
| **Long-tail library (100 providers)** | Most "not found" searches are long-tail SaaS | X3 proves quality holds at 25 |
| Team workspaces (shared progress, notes) | Integrations are team efforts | Demand signals from the API (X2) |

## 6. Enhancements backlog (unscheduled, ranked)

1. Library: "recently viewed" row from local history (no server storage).
2. Printable one-page summary per guide.
3. Feedback with an optional comment and *Undo*; today one tap sends it.
4. Optional steps marked as such, with "doesn't apply", so a guide can be finished without them.
5. Costs as their own field (for example Google's security assessment), and the verified date in library rows.

## 7. Bug fixes and technical debt

Full detail, including everything fixed, is in [ISSUES.md](../engineering/ISSUES.md).

| ID | Item | Severity | Plan | Target |
|---|---|---|---|---|
| OA-79 | Headline times don't add up across guides | Medium | N12 | v2.2 |
| OA-13 | Unintended `ANTHROPIC_API_KEY` in production | Low since v2.0.0 | Owner action (N7) | v2.1 |
| OA-26 | Cloudflare bot-detection snippet blocked by CSP (console only) | Low | Accepted; revisit with X5 | Watch |
| OA-L1 | Runs tied to the open connection | Limitation | Durable runs (X1) | v2.1 |
| OA-L3 | Slack OIDC authorize can't be verified unauthenticated | Limitation | Accept; revisit with a browser-based probe | Later |
| OA-L4 | Policy claims can only be `sourced` | By design | Human spot-check each release | Ongoing |
| DEP-001 | Dev-only Lighthouse CI advisories | Accepted | Upgrade when `@lhci/cli` updates | Watch |

**Fixed in v1.4.0:** OA-28 (CodeQL #1), OA-29, OA-L2, OA-30…OA-39, OA-41, OA-42. **v1.4.1:** OA-43 (CodeQL #2), OA-40; owner settings N5/N6 done (OA-22, OA-25).

## 8. Risks and dependencies

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Provider policies change between checks | High | High: wrong guidance | Freshness job (shipped) catches endpoint changes within 7 days; policy changes still rely on reader feedback (shipped) and the release spot-check |
| False "needs re-check" flags (flaky providers, feedback spam) | Medium | Low: a notice on a correct guide | Inconclusive results ignored; one item per reason; owner dismisses; threshold configurable |
| Model or API cost spikes from abuse | Medium | Medium | Daily caps, per-run token budget (shipped), links can't start runs (shipped); Turnstile (X5) |
| Migration not applied in production | Low (deploy runs `deploy:ci` since v1.4.1) | Low: freshness and queue stay off; pages unaffected | `deploy:ci` applies migrations before deploying; code tolerates a missing table (TC-MIG-01) |
| A brand asks for its logo to be removed | Low | Low | `PROVIDER_LOGOS` switch and per-file removal; the monogram fallback is automatic |
| The key check says the key works but the account has no credit | Medium | Low: the run fails and is refunded | The failed run says so; provider spend limit and balance alerts |
| Cloudflare platform changes (Workers Builds, previews) | Medium | Low | Manual deploy workflow as a fallback; smoke test on every deploy |

## 9. Not doing (and why)

- **Automating provider sign-ups or review submissions.** Terms acceptance and review submissions must stay with a human ([DECISIONS.md D3](DECISIONS.md)).
- **Accounts or cookies for visitors.** Progress stays in the browser; this keeps privacy simple and the footer promise true.
- **Third-party analytics or error SDKs.** Same-origin logs and traces cover our needs without sending visitor data elsewhere.
