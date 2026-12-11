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

### Where table schemas live (needed by M2)

[architecture.md](architecture.md#who-owns-what) and `server/AGENTS.md` say a feature never imports another
feature's schema, but foreign keys need it (for example `certificates.course_id -> courses.id`). The stack doc puts
schema in `server/features/<feature>/<feature>.schema.ts`; NuxtHub looks in `server/db/` by default.
Proposal from the PR #2 review: keep all tables in `server/db/schema/<feature>.ts` (NuxtHub default, no hook), and
keep repositories in their feature, reading only their own tables. The rule stays as it is until the owner decides.

### Public site domain (needed by M11)

The QR code on a certificate links to `<site origin>/verify/<id>`, and that link must stay valid for years. The
spike uses `https://elearning.example.com`. Which domain will the site use, for staging and production?
