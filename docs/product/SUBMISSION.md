# Submission: "Show us that it works"

**Working experience:** https://oauth-atlas.apps.jayantgoswami.com
**Source repository:** https://github.com/jayant4202/oauth-atlas (branch `oauth-atlas-main`)
**Case study:** https://jayantgoswami.com/case-studies/oauth-atlas
**Version:** see the footer of the live site, or `GET /api/health`

This page maps each part of the brief to where it is answered, and gives a 5-minute demo script.

## 1. The experience on real apps with different setup challenges

The library holds nine guides, chosen so that each shows a different kind of obstacle:

| App | Difficulty | The challenge it shows | Live guide |
|---|---|---|---|
| GitHub | Easy | Self-serve, no review. Only a Marketplace listing involves GitHub staff | [/g/github](https://oauth-atlas.apps.jayantgoswami.com/g/github) |
| Notion | Easy | No review to connect, but the installation scope can't be changed later | [/g/notion](https://oauth-atlas.apps.jayantgoswami.com/g/notion) |
| HubSpot | Moderate | Marketplace "chicken and egg": you need 3 active installs before you can list | [/g/hubspot](https://oauth-atlas.apps.jayantgoswami.com/g/hubspot) |
| Microsoft 365 | Moderate | No app review, but publisher verification via Partner Center, and tenant admin consent | [/g/microsoft-365](https://oauth-atlas.apps.jayantgoswami.com/g/microsoft-365) |
| Salesforce | Moderate | Platform churn (Connected Apps → External Client Apps) and customer admin policies | [/g/salesforce](https://oauth-atlas.apps.jayantgoswami.com/g/salesforce) |
| Slack | Moderate | Self-serve, but rate limits for non-Marketplace apps make agents that read history impractical | [/g/slack](https://oauth-atlas.apps.jayantgoswami.com/g/slack) |
| Zoom | Hard | Mandatory review before any external user can install; a time-limited beta URL until then | [/g/zoom](https://oauth-atlas.apps.jayantgoswami.com/g/zoom) |
| Google (Gmail) | Very hard | Restricted scopes need verification plus a paid annual security assessment (CASA) | [/g/google-gmail](https://oauth-atlas.apps.jayantgoswami.com/g/google-gmail) |
| LinkedIn | Very hard | Beyond sign-in, API access is a discretionary partner approval | [/g/linkedin](https://oauth-atlas.apps.jayantgoswami.com/g/linkedin) |

**Unfamiliar apps, generated live.** On [/new](https://oauth-atlas.apps.jayantgoswami.com/new), type any app name or website. You watch each agent step as it happens (research → grounding check → endpoint probe → writer → evidence gate → checker → publish), and the guide gets its own shareable page. A run takes about 2–4 minutes. Apps that work well for a first try: Dropbox, Atlassian (Jira), Xero, Spotify, Box, Asana.

Limits during review: 1 generated guide per visitor per day and 10 for the whole site per day, to keep API spend bounded. Asking for an app already in the library returns the stored guide immediately and doesn't use a run.

## 2. Guidance checked against real sources and setup attempts

Full report: [VERIFICATION.md](../engineering/VERIFICATION.md). In short:

- **Setup attempts (automated, unauthenticated):** every provider's discovery document, authorize endpoint and doc links were probed live. One endpoint (Slack's OIDC authorize URL) returned 404, so the guide doesn't claim it works.
- **Source spot-check:** 8 claims were re-read against the live page. 2 were wrong (both timelines: Google's verification time and Zoom's review time) and were corrected. 2 more were missing nuance, which was added.
- **Bugs found in our own tooling:** the first prober counted a 404 as "live", and its error detector matched our own `client_id` echoed in a redirect. Both were fixed and are covered by tests.
- **Could not verify:** anything behind a login (creating apps, submitting for review), and discretionary or unpublished timelines (LinkedIn partner approval, Microsoft Partner Center verification, Google CASA cost). These are labelled `uncertain`, and steps that need an account are marked **You**.
- **What we learned:** timelines are the least reliable data; "endpoint responds" isn't "endpoint works"; a citation proves a page was read, not that it says what the claim says; dated claims go stale.

## 3. Link, repository and README

- **README** ([../README.md](../../README.md)): [setup](../../README.md#quick-start-local), [key decisions](../../README.md#key-decisions) and [limitations](../../README.md#limitations).
- Deeper docs: [ARCHITECTURE](../engineering/ARCHITECTURE.md), [DECISIONS](DECISIONS.md), [SECURITY](../../SECURITY.md), [TESTING](../engineering/TESTING.md), [VERSION-HISTORY](../engineering/VERSION-HISTORY.md).

## 4. Demo script (about 5 minutes)

1. **Home page (30 s).** Each provider is one line: difficulty, your time, what blocks you and the provider's wait. Point out that time to build and time to approval are shown separately.
2. **An easy guide (30 s).** Open GitHub: no provider review, every step marked **You**, **An agent can do this** or **The provider**.
3. **A hard guide (90 s).** Open Google (Gmail). Show the scope tiers, the CASA assessment gate, the evidence label on each claim, and the correction note on the verification-time claim, which was found by the spot-check.
4. **Live generation (2–4 min).** Only when the menu shows **Generate a guide**: open it, type a provider that isn't in the library, and narrate the agent steps as they stream: the researcher's searches, URLs dropped by the grounding check, probe results, the checker's verdict and any revision.
5. **The result (30 s).** Open the published page, the Markdown export (`/g/<slug>.md`), and the run log.

## 5. Checks before submitting

- [ ] Repository is public, and the README renders on GitHub
- [ ] Bot Fight Mode doesn't block the site from a VPN or cloud browser (issue OA-14)
- [ ] Optional: Turnstile turned on for generation
