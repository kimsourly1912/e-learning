# Open questions

Questions the spec and docs don't answer. Agents add them here and ask; they never guess a product rule.
When the owner answers, move the answer into the right doc (spec, data model or a decision) and delete the question.

## Waiting on the owner

### Certificate names outside the Latin alphabet (needed by M10)

The certificate PDF font (Lora) covers Latin letters only. A learner could type their full name in Khmer script.
Options: (a) the certificate name allows Latin letters, spaces, hyphens and apostrophes only, with a clear message;
(b) bundle a Khmer font too (a larger Worker bundle). The spec says v1 is English-only but doesn't say what a
certificate name may contain. Recommendation: (a) for v1.

Whatever is decided must be enforced when the certificate name is saved (M3/M10), not when the PDF is built:
with a custom font, pdf-lib draws blank boxes for missing glyphs instead of throwing (PR #2 review).

### Changing a course slug after publish (needed by M6)

M4 lets the author change a slug at any time, which matches the plan. Once a course is published, a new slug breaks
shared links and search results to the old course page. Options: (a) lock the slug once the course is first
published; (b) allow the change and keep old slugs as redirects (a new `course_slug_redirects` table);
(c) allow it with a warning and no redirect. Recommendation: (a) for v1, the smallest rule that keeps links working.

Guidance for M5, not a decision yet (PR #5 review): if the owner picks (a), build it with `course.publish` in M5.
Set the lock when a course is first published (for example, refuse a slug change once `published_at` is set, also
after an unpublish), enforce it in the service and with a database check, and grey out the slug field on the
author page with a short reason. Until the owner answers, M5 keeps the current behaviour.

## Answered

### Public site domain (answered 2026-12-11)

The owner owns `angder.app` on Cloudflare. Production is `learn.angder.app`, staging is `staging.learn.angder.app`,
and certificate verify URLs use the environment's site. Recorded in
[architecture.md](architecture.md#environments-and-domains) and `wrangler.jsonc` (`NUXT_PUBLIC_SITE_URL`).

