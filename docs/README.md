# Docs index

Read only what the task needs. [AGENTS.md](../AGENTS.md) has the routing table.

| Doc | Read it when |
| --- | --- |
| [current-state.md](current-state.md) | Starting any task: what is built, what is next, known gaps |
| [history.md](history.md) | Archive: the detailed record up to M11. Grep it only for old detail |
| [plan.md](plan.md) | Building a milestone: scope, tests and done checks per milestone |
| [milestone-sessions.md](milestone-sessions.md) | Starting a milestone: the prompts for a two-part (server, then UI) or single session, and which model |
| [spec.md](spec.md) | You need a product rule (what v1 does) |
| [design/new-look.md](design/new-look.md) | Styling or layout: the redesign spec and which parts are done |
| [design/ui-standard.md](design/ui-standard.md) | Any UI work: Nuxt UI components, Tailwind tokens and classes, forms, feedback |
| [data-model.md](data-model.md) | Adding or changing a table, constraint or delete rule |
| [tech-stack.md](tech-stack.md) | You need the reasoning behind the stack (the agreed source doc) |
| [architecture.md](architecture.md) | Adding server or app code: layers, who owns what, rendering |
| [security.md](security.md) | Auth, roles, policies, CSP, rate limits, data deletion |
| [feature-standard.md](feature-standard.md) | Planning and building a new feature |
| [verification.md](verification.md) | Running or writing tests; proving a guard works |
| [standards/security.md](standards/security.md) | Anything a caller reaches: policies, actor, limits, what leaves |
| [standards/reliability.md](standards/reliability.md) | Writes, versions, outbox, jobs, migrations, logs |
| [standards/data-and-scale.md](standards/data-and-scale.md) | A query, a list, a size, a Cloudflare limit |
| [standards/api.md](standards/api.md) | A contract, an error code, a public format, keys, pagination |
| [glossary.md](glossary.md) | A domain word and its name in code |
| [examples.md](examples.md) | A file to copy for each layer |
| [checklists/review.md](checklists/review.md) | Before a pull request, and when reviewing one |
| [decisions/](decisions/README.md) | You want to know why something was chosen |
| [launch.md](launch.md) | Production setup the owner does, the production deploy, restoring a backup |
| [legal/](legal/privacy-policy.md) | The owner's privacy policy and terms (placeholders until the owner writes them) |
| [markdown-lessons.md](markdown-lessons.md) | Building Markdown document lessons (M15, M16): the spec, its "Changed by the spike" list first |
| [spikes/markdown-documents.md](spikes/markdown-documents.md) | Building Markdown document lessons (M15, M16): what the spike measured and proved |
| [open-questions.md](open-questions.md) | Questions waiting on the owner; add yours here, never guess |

spec.md, data-model.md, tech-stack.md and plan.md were copied from the owner's Claude Docs on Dec 11, 2026.
The repo copies are now the ones agents read; a rule changes there.
