# Verification report: what was tested, what was sourced, what was corrected

**Cycle:** v1.0.0 · **Date:** 2026-12-08 · **Scope:** the 9 curated guides in `seed/guides/`

OAuth Atlas labels every claim with one of three evidence levels. This report covers how those labels were earned for the library and what a second, independent pass over the sources turned up.

| Label | Meaning | How it is enforced |
|---|---|---|
| **tested** | A live, deterministic HTTP check passed (discovery document, authorize endpoint, docs link). It proves an endpoint or page *exists and behaves*, not what a provider's policy is. | The claim must cite a `probe` source whose probe outcome is `pass` (`enforceEvidence`, `scripts/probe-seed.mjs`, TC-SCH-03). |
| **sourced** | Stated on a page the research agent actually retrieved, which is cited. | The cited URL must be in the set of URLs the model's web tools returned in that run (`groundDossier`). Otherwise the claim is downgraded. |
| **uncertain** | An inference, a community report, a conflict between sources, or an estimate. | This is the default whenever the evidence is weaker than the above. The Checker agent can lower a label but never raise one (TC-ORC-04). |

## 1. What was tested (live probes, 2026-12-08)

`npm run probe:seed` ran the production prober (`src/agents/prober.js`) against every provider. It used an **unregistered** `client_id` and never authenticated.

| Provider | Discovery (`/.well-known/…`) | Authorize endpoint | Doc links |
|---|---|---|---|
| GitHub | n/a (no OIDC discovery for OAuth apps) | pass | 3/3 pass |
| Google (Gmail) | pass (S256 and plain PKCE advertised) | pass | 7/7 pass |
| HubSpot | n/a | pass | 2/2 pass |
| LinkedIn | pass | pass | 3/3 pass |
| Microsoft 365 | pass (`common/v2.0`) | pass | 4/4 pass |
| Notion | n/a | pass | 4/4 pass |
| Salesforce | pass (S256) | pass | 1/1 pass |
| Slack | pass | `oauth/v2/authorize`: pass · **`openid/connect/authorize`: FAIL (HTTP 404)** | 6/6 pass |
| Zoom | n/a | pass | 3/3 pass |

**Could not verify:** Slack's OpenID Connect authorize URL returned 404 to an unauthenticated probe, both with and without `scope=openid`. The guide therefore cites only the OAuth v2 endpoint as tested and doesn't claim the OIDC authorize URL works. It may need a browser session; we can't tell from outside.

## 2. Corrections made during this cycle

| # | Where | What was wrong | How we found it | Fix |
|---|---|---|---|---|
| 1 | Prober (all guides) | The first prober reported any non-error HTTP response from an authorize URL as "live". Slack's OIDC endpoint returned **404** and still passed. | Manual review of the first probe run | Added `classifyAuthorize`: 404/410/5xx fail, 429 is inconclusive. Claims were reworded to "endpoint exists and handles an authorization request (tested with an unregistered client_id)". Test TC-PR-04. |
| 2 | Prober | The detector for "the response refers to the invalid client" fired on our own `client_id` echoed back in a redirect URL. | Unit test with a crafted redirect | Strip `client_id=` before matching. TC-PR-04 covers the echo case. |
| 3 | Google `c1` | It said sensitive-scope verification "typically takes 3–5 business days". The page now says it **"can take up to 10 days"**. | Spot-check (§3) | Claim, wait range, scope table and step effort were updated, with a correction note on the claim. |
| 4 | Zoom `c5` and summary | It said developers report "2–4 weeks" and cited a forum thread. The thread actually has Zoom staff saying "a couple of days" and a developer reporting about **7 business days**. | Spot-check (§3) | The claim now matches the thread. Multi-week totals are labelled as our estimate when several feedback rounds are needed. `total_to_production` changed to "About 1–4 weeks". |
| 5 | Slack `c3` | The note only mentioned an unconfirmed third-party "grace period". Slack's changelog states that the new limits are **not applied to existing installations** of unlisted distributed apps. | Spot-check (§3) | The note now gives Slack's own wording first and keeps the third-party claim flagged as unconfirmed. |
| 6 | Salesforce `c4` | The claim said Connected Apps "will stop" being supported in Winter '27 (Oct 2026), a date already past, and it rested on a vendor note. | Review against today's date | Reworded as a third-party report that is not confirmed in Salesforce docs. It stays **uncertain**. |

## 3. Spot-check: 8 claims re-read against the live source (2026-12-08)

Each cited page was fetched again independently of the original research pass, and the claim was compared with the page text.

| Guide · claim | Claim (short) | Result |
|---|---|---|
| Google · c1 | Sensitive-scope verification time | ❌ **Corrected.** The page says "up to 10 days" (see §2 #3). |
| Google · c4 | 7-day refresh-token expiry in Testing | ✅ Confirmed. The production-readiness overview mentions "the 7-day refresh token expiration limit for apps in the Testing status". |
| Google · c7 | Branding must be published before data-access verification | ✅ Confirmed on the sensitive-scope page. |
| Slack · c3 | Tier 1 (1/min), 15-object limit for non-Marketplace apps; internal apps unaffected | ✅ Confirmed. ➕ Added the existing-installations exemption (see §2 #5). |
| HubSpot · c1, c2 | ≥3 active installs, OAuth only, initial review within 10 business days, one app under review at a time | ✅ Confirmed. The page adds that a second submission made while one is in review is auto-rejected. |
| Zoom · c2 | Beta authorization URL lasts 4 weeks, can be extended twice, invalid after publishing | ✅ Confirmed. ➕ Added the caps (10 additions for account-level apps, 100 for user-level) and that existing users keep access. |
| Zoom · c5 | Real-world review timeline | ❌ **Corrected** (see §2 #4). |
| Microsoft · c2, c4, c5 | CPP account needed, free, risk-based step-up consent | ✅ Confirmed. The page also says developers who meet the prerequisites "can be verified in minutes". |
| Notion · c1 | Installation scope is immutable; only "Any workspace" connections can be listed | ✅ Confirmed. |

**Result:** 2 of 8 claims were wrong in a way that matters to a developer, and both were about **timelines**. Two more had material nuance missing. None of the "how do I set it up" facts were wrong.

## 4. What we learned

1. **Timelines are the least reliable data.** Providers change their stated wait times, and forum anecdotes get paraphrased into ranges the source doesn't support. The UI now shows wait-time notes next to every range, and community-only timing is always `uncertain`.
2. **"Endpoint responds" isn't "endpoint works".** A naive probe passed a 404. Probes are now classified conservatively, and a probe can only make a claim *tested* if the claim is about the endpoint itself.
3. **Citation ≠ support.** A grounded URL proves the page was read, not that it says what the claim says. That is why the Checker agent re-reads claims against the dossier. It still can't catch every paraphrase drift, which is why this human spot-check exists. Recommendation: repeat it every release on at least 10% of claims, prioritising timelines.
4. **Dates rot.** A claim about a future date becomes wrong when that date passes. `last_verified` is shown on every guide, and `GUIDE_CACHE_DAYS` forces re-research of generated guides after 30 days by default.

## 5. Open items: could not verify

| Item | Why | Status in guide |
|---|---|---|
| Slack OIDC authorize URL (`/openid/connect/authorize`) | Returns 404 to unauthenticated probes | Not claimed as tested |
| Salesforce Connected Apps end-of-support date | Only a vendor note; no Salesforce doc retrieved | `uncertain` |
| Zoom end-to-end publish time across several review rounds | No official figure; anecdotes vary | `uncertain`, labelled as an estimate |
| Google restricted-scope + CASA total time and cost | Depends on the assessor and the app; Google gives no fixed number | `sourced` "several weeks" + `uncertain` ranges |
| LinkedIn partner-program approval odds and time | Discretionary, not published | `uncertain` |
| Microsoft Partner Center account-verification time | Varies; no published SLA | `uncertain` |
| Anything requiring a real account (creating an app, submitting for review) | **Not attempted.** Agents never sign in, create accounts or submit forms (see SECURITY.md) | Steps that need this are marked **You** |

## 6. How to repeat this

```bash
npm run probe:seed      # re-run live probes; rewrites probes + tested claims in seed/guides
npm test                # schema, evidence discipline, pipeline, API, DB
```

For the source spot-check, pick claims (timelines first), open each cited URL, and record the results in a new section of this file with the date.
