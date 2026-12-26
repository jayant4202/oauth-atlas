# Privacy

OAuth Atlas is a public prototype with no accounts. Technical controls are in [SECURITY](SECURITY.md); every stored field is in the [data dictionary](docs/engineering/DATA-DICTIONARY.md).

| Data | Why | How it is protected | Kept for |
|---|---|---|---|
| The app name or link you ask about | To research it | Emails, phone numbers and similar details are removed before it is saved. It is sent to Anthropic's API when live research is on | Beside the research run; not deleted automatically |
| Your IP address | To count daily runs and limit abuse | Never stored. Replaced by a keyed code that changes every day | The code: 30 days in logs, longer beside a research run or feedback |
| Feedback on a guide | To find guides that need checking again | Linked only to that daily code | With the guide |
| Each visit: time, page, result, country and browser type | To keep the site working | No IP address, query text or full browser details | 30 days |
| Your theme choice and opened guides | To remember them, and to work offline | Stay in your browser | Until you clear them |

Nothing is sold or used for advertising. Cloudflare Web Analytics may count visits, without cookies.

**You can** help by not typing personal or confidential details. To ask a question, open an issue on [GitHub](https://github.com/jayant4202/oauth-atlas/issues).
