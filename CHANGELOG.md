# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-08

### Added
- Multi-agent guide generation: Researcher (Claude with web search/fetch) → grounding check → Prober (deterministic HTTP checks) → Writer (maker, JSON-schema output) → evidence gate → Checker (can only lower claim status), with a bounded revision loop.
- Live run progress over SSE and a persistent, shareable run log (`/runs/:id`).
- Curated library of 9 providers: GitHub, Google Workspace (Gmail), HubSpot, LinkedIn, Microsoft 365, Notion, Salesforce, Slack and Zoom.
- Guide pages: difficulty, hands-on time vs. approval wait, approval gate, step checklist with agent/you ownership (progress saved locally), requirements, scope tiers, nuances, blockers, drafts, evidence table, probes, sources, open issues and feedback.
- Markdown export (`/g/:slug.md`), copy link, print.
- Evidence labels (`tested` / `sourced` / `uncertain`) enforced in code.
- Security: strict CSP and headers, SSRF-guarded prober, same-origin POSTs, fail-closed daily run caps, per-minute rate limit, optional Turnstile, PII redaction, daily-rotating visitor pseudonyms.
- Observability: W3C trace context, a child span per agent step, structured redacted logs, a `request_log` table and retention cron.
- D1 schema with CHECK and FK constraints, versioned guides, data dictionary.
- 47 automated tests; full documentation set (`docs/`).

### Fixed (during the release cycle)
- Authorize probe passed a 404 (OA-1) and misread echoed client ids (OA-2).
- Query validation accepted localhost and IP targets (OA-3).
- Blank UI from a syntax error plus long asset caching (OA-5); conditional guide sections not rendering (OA-6).
- Corrected Google and Zoom timelines and a stale Salesforce date after a source spot-check (OA-7). See `docs/VERIFICATION.md`.
