# Roadmap

## ✅ v1.0.0: shipped (2026-12-08)

- Multi-agent pipeline: Researcher → Prober → Writer (maker) → evidence gate → Checker (checker), with a bounded revision loop
- Live SSE progress and a persistent run log
- Curated library of 9 providers covering all difficulty levels and 5 gate types
- Evidence labels enforced in code; verification report with corrections
- Markdown export, per-step progress saved in the browser, feedback
- Hosting per portfolio prototype rules (single Worker + D1, caps, pseudonymous rate limits, strict CSP)

## ✅ v1.1.0: shipped (2026-12-08)

- Offline and slow-network support (service worker, retries, stream-drop recovery), mobile layout pass, error screens
- Classified provider errors with quota refunds; 405s
- CI/CD with GitHub Actions (test → migrate → deploy → smoke test), Dependabot

## ✅ v1.2.0: shipped (2026-12-08)

- Redesigned library cards and guide page (facts at a glance, evidence bar, on-this-page navigation, sort, URL-synced filters, keyboard shortcut, empty state), Lighthouse 100 on every page.
- Error handling for timeouts, no response, dropped connections, rate limits, HTML error pages, database outages and render races, with browser error reporting.
- Release pipeline matching the portfolio: commits from GitHub Desktop, Cloudflare Workers Builds deploys, CI gates (gitleaks, Semgrep, audit, unit, Playwright on 5 browser projects, axe, Lighthouse), post-deploy and daily smoke test.
- Automated cross-browser pass (was TC-M-09).

## Next (v1.3)

- **Durable runs.** Move the pipeline to Cloudflare Workflows or Queues so runs survive disconnects, retry failed stages and can be resumed. The browser subscribes to the run's steps.
- **Per-run token budget.** Abort between stages when the cumulative `usage` exceeds a configurable ceiling.
- **Freshness job.** A weekly cron re-probes all published guides and flags any whose probes changed outcome.
- **Feedback loop.** A guide with "wrong" or "outdated" feedback goes into a re-research queue.
- **Turnstile on by default** for the public deployment.
- Hands-on pass on a real iPhone and Samsung Internet (the automated pass covers the engines).
- Turn the CI checks into required status checks on the ruleset.
- **Portfolio card** on jayantgoswami.com/demos.html with a demo video.

## Later

- Diff view between guide versions ("what changed since you last looked").
- Authenticated "setup assist": with the developer's explicit OAuth consent, an agent pre-fills redirect URIs and scopes through providers that offer management APIs (e.g. Slack app manifests, Entra app registration via Graph). The human still accepts terms and submits for review.
- Library growth to the long tail (target 100 providers), prioritised by query volume.
- Per-scope detail pages (which exact scope triggers which review).
- A JSON API with API keys for agent builders to pull guides into their own tooling.
