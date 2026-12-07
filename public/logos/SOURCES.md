# Provider logos

Logos identify each provider on its guide card and page (nominative use). They are trademarks of their owners; OAuth Atlas isn't affiliated with or endorsed by them. Files are served from this Worker (same origin, no third-party requests) and checked at build time by `scripts/build-assets.mjs` (no scripts, event handlers or external references; must have a viewBox; ≤ 12 KB).

To add a logo: save `public/logos/<guide-slug>.svg` from a source whose licence allows redistribution, add a row below, run `npm run build`. Guides without a logo show a monogram.

| Guide slug | Source | Licence |
|---|---|---|
| github | Wikimedia Commons, `Octicons-mark-github.svg` | MIT |
| google-gmail | Wikimedia Commons, `Gmail_icon_(2020).svg` | Public domain |
| hubspot | Simple Icons `hubspot` (v16.40.0) | CC0-1.0 |
| linkedin | Wikimedia Commons, `LinkedIn_icon.svg` | Public domain |
| microsoft-365 | Wikimedia Commons, `Microsoft_logo.svg` (background square removed) | Public domain |
| notion | Simple Icons `notion` (v16.40.0) | CC0-1.0 |
| salesforce | Wikimedia Commons, `Salesforce.com_logo.svg` (metadata removed) | Public domain |
| slack | Wikimedia Commons, `Slack_icon_2019.svg` (viewBox added) | Public domain |
| zoom | Simple Icons `zoom` (v16.40.0) | CC0-1.0 |
