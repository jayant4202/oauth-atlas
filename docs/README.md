# Documentation

Pick the section that matches your job. Each has its own index.

| Section | For | Contents |
|---|---|---|
| [Product](product/README.md) | Anyone deciding what OAuth Atlas should cover | Roadmap, decisions, submission |
| [Engineering](engineering/README.md) | Engineers, reviewers, operators | Architecture, setup, operations, testing, issues, version history, rollback |

At the repository root: [README](../README.md), [CHANGELOG](../CHANGELOG.md), [SECURITY](../SECURITY.md), [PRIVACY](../PRIVACY.md), [SOURCES](../SOURCES.md), [LICENSE](../LICENSE).

## In a hurry

| Question | Read |
|---|---|
| What changed in the last release? | Top of [CHANGELOG](../CHANGELOG.md); the detail is at the top of [VERSION-HISTORY](engineering/VERSION-HISTORY.md) |
| What's next, and why? | [ROADMAP](product/ROADMAP.md) |
| Is it tested? | Latest results in [TESTING](engineering/TESTING.md) |
| What's broken? | [ISSUES](engineering/ISSUES.md) |
| The site is down | [OPERATIONS](engineering/OPERATIONS.md), then [ROLLBACK](engineering/ROLLBACK.md) |

## How these documents are kept

| Kind | Order | Documents |
|---|---|---|
| Records of what happened | Newest first. Old entries are not rewritten | CHANGELOG, VERSION-HISTORY, results in TESTING, fixed list in ISSUES |
| Plans | Now, next, later | ROADMAP |
| Reference | By topic, describing the current version | Everything else |

`npm run check:docs` fails if a link breaks, a document is missing from its index, a record is out of order or a release has no rollback plan. CI runs it on every push.
