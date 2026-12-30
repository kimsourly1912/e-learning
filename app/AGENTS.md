# App (Vue) rules

- A route file in `app/pages/` holds `definePageMeta`, a fixed title and one feature component. No state, functions or
  API calls. `definePageMeta` works only here: Nuxt ignores it in a feature file. Check: `pnpm lint`.
- A page with state or data is `app/features/<feature>/components/<Name>Page.vue`. The route file imports it directly;
  `index.ts` never exports it. It reads its own address and query. Check: `pnpm lint` (imports); else review.
- In a feature the kind of file picks the folder: `components/`, `composables/` (`use*.ts`), `schemas/`, `utils/`,
  `tests/`. Check: `test/unit/architecture.test.ts`.
- `index.ts` is the door: only what another feature or a layout uses. From outside, import only
  `~/features/<feature>`. Check: `pnpm lint` (imports); else review.
- Add a composable or split a component as [feature-standard.md](../docs/feature-standard.md#app-side) says. Check: review.
- `app/components/` holds shared UI only. Check: review.
- Read [ui-standard.md](../docs/design/ui-standard.md) before writing or changing a template. In short:
  - Nuxt UI 4 for every control, never `<button>`, `<select>`, `<textarea>`, `<form>`.
  - Semantic tokens only (`text-muted`, `bg-default`, `text-accent`), never `text-neutral-500`, `bg-white` or `dark:`.
  - Arbitrary values for layout geometry only (grid templates): `text-[11px]` is `text-2xs`.
  - Flat look: no rounding, shadows or gradients; cards are `border border-default bg-default p-5`.
  - Over 10 options, or a list that grows: `USelectMenu`, not `USelect`; from about 100 add `virtualize` and a
    width ([why](../docs/design/ui-standard.md#dropdown-width-and-long-lists)).
  - Dates and times: `formatDay` and `formatDayTime` (`~/utils/day`), Cambodia time with AM/PM.
  - Component props come from the installed version, not memory.

  Check: `test/unit/ui-standard.test.ts` (the first four, and dates); else review.
- Every form is a `UForm` with a Valibot schema built from the server's field schemas (`shared/`), for better messages
  only. No `required` or `minlength`. Read [Forms](../docs/design/ui-standard.md#forms) first. Check: review.
- An edit form sends the `version` it loaded as `expectedVersion`; a 409 shows a clear message and keeps what was typed.
  Check: `app/features/authoring/tests/course-editor-conflict.test.ts` (the pattern); a new form: its own test.
- Public pages (home, catalog, course, public lesson, docs, `/verify/<id>`, legal) render on the server and hold nothing
  personal; signed-in pages are SPA by `routeRules`. Check: `test/unit/route-rules.test.ts` (some routes); else review.
- No ads on lesson, quiz or exam pages: they keep the strict CSP. Check: `shared/utils/tests/ad-pages.test.ts`.
- Hiding a button is never the protection, and no user id, role or score is sent for the server to trust. Check: review.
