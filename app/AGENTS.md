# App (Vue) rules

- Pages live in `app/pages/`. Feature UI lives in `app/features/<feature>/` with an `index.ts` as its only door.
- `app/components/` holds shared UI only. Feature components stay in their feature folder.
- Use Nuxt UI components before writing custom ones.
- Rendering: home, catalog, course page, `/verify/<id>` and legal pages render on the server. Lesson player,
  quiz, exam, settings and the author area are SPA (set with `routeRules`). See [docs/architecture.md](../docs/architecture.md).
- No ads on lesson, quiz or exam pages. Those pages keep the strict CSP.
- Hiding a button is never the protection. The server checks every rule.
- Never send or store a user id, role or score that the server should decide.
- Forms validate with the same Valibot schema the server uses (from `shared/`), for better messages only.
- An edit form sends the `version` it loaded as `expectedVersion`, and shows a clear message on 409.
