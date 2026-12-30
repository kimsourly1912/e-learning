# App (Vue) rules

- A route file in `app/pages/` holds `definePageMeta`, a fixed title and one feature component. No state, functions or
  API calls. `definePageMeta` works only here: Nuxt ignores it in a feature file. Check: `pnpm lint`.
- A page with state or data is `app/features/<feature>/components/<Name>Page.vue`. The route file imports it directly;
  `index.ts` never exports it. It reads its own address and query. Check: `pnpm lint` (imports); else review.
- In a feature the kind of file picks the folder: `components/`, `composables/` (`use*.ts`), `schemas/`, `utils/`,
  `tests/`. Check: `test/unit/architecture.test.ts`.
- `index.ts` is the door: only what another feature or a layout uses. From outside, import only
  `~/features/<feature>`. Check: `pnpm lint` (imports); else review.
- When to add a composable or split a component: [docs/feature-standard.md](../docs/feature-standard.md#app-side).
- `app/components/` holds shared UI only.
- Read [docs/design/ui-standard.md](../docs/design/ui-standard.md) before writing or changing a template. In short:
  - Nuxt UI 4 component for every control (`UButton`, `UInput`, `USelect`, `UAlert`, `UBadge`, `UModal`, `UIcon`…),
    never `<button>`, `<select>`, `<textarea>`, `<form>`. Check props in the installed version, not memory.
  - A dropdown with more than 10 options, or one that grows with data, is a `USelectMenu` with its search, not a `USelect`.
    Its open list already fits its longest option (`app.config.ts`); from about 100 options add `virtualize` and a
    width ([Dropdown width and long lists](../docs/design/ui-standard.md#dropdown-width-and-long-lists)).
  - Semantic tokens only: `text-muted`, `bg-default`, `border-default`, `text-accent`, `text-error`… Never
    `text-neutral-500`, `text-orange-700`, `bg-white`, and never `dark:` (tokens already switch).
  - No arbitrary values for type, colour, spacing, radius or shadow (`text-[11px]` is `text-2xs`, `tracking-[.08em]`
    is `tracking-label`). Arbitrary values are for layout geometry only (grid templates).
  - Flat look: no rounding, shadows or gradients; cards are `border border-default bg-default p-5`.
  - `test/unit/ui-standard.test.ts` enforces these.
- Rendering: home, catalog, course page, `/verify/<id>` and legal pages render on the server. Lesson player,
  quiz, exam, settings and the author area are SPA (set with `routeRules`). See [docs/architecture.md](../docs/architecture.md).
- No ads on lesson, quiz or exam pages. Those pages keep the strict CSP.
- Hiding a button is never the protection. The server checks every rule.
- Never send or store a user id, role or score that the server should decide.
- Every form is a `UForm` with a Valibot schema built from the field schemas the server uses (`shared/`), for
  better messages only. No raw `<form>`, no `required`/`minlength`. Read [docs/design/ui-standard.md](../docs/design/ui-standard.md#forms)
  before building or changing a form.
- An edit form sends the `version` it loaded as `expectedVersion`, and shows a clear message on 409.
