# 0044: Forms use UForm and Valibot

Status: accepted (2026-12-15, asked by the owner).

## Decision

- Every form is a Nuxt UI `UForm` with a Valibot schema built from the field schemas in `shared/`, the ones the
  server checks. Fields show their message through `UFormField name`. No browser constraint attributes.
- Email and password rules live in `shared/auth.ts`; Better Auth reads its password limits from there.
- The rules for agents are in [docs/design/ui-standard.md](../design/ui-standard.md#forms).

## Why

- The sign-in and sign-up forms used `required`, `minlength` and `type="email"`, so the browser showed its own
  bubbles: unstyled, different in each browser, and not the same words as the server's answer.
- Other forms hand-computed `:error` with `v.safeParse` in each component, with small differences between them.

## Consequences

- A wrong field no longer disables the submit button; pressing it shows every message. Disabled stays for gates
  that aren't field rules (nothing changed, a confirm word, a lookup that found nothing).
- Component tests wait for `flushPromises()` after a submit, as UForm validates asynchronously.
