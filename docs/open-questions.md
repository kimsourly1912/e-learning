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

### Quiz lessons without questions after publish (needed by M8)

Publish refuses a quiz lesson with no questions, but after publish an author can still add a new quiz lesson
(it starts empty) or remove a quiz's last question while the course is live. Learners would then meet a quiz they
can't take, and the finish rule (M8) would wait on it. Options: (a) refuse those edits on a published course
(add an empty quiz lesson only to a draft or unpublished course; refuse removing a quiz's last question while
published); (b) allow them, and have M8 skip a quiz lesson with no live questions in the finish rule and hide it
from learners; (c) allow them and show "coming soon". Recommendation: (b), because it keeps editing free and the
learner never meets a dead end; the same applies when every lesson of a published course is removed (the course
page shows "no lessons yet").

Recommended in the M5 review (2026-12-11), waiting for the owner's word: (b). The plan's M8 section carries it as
a recommended rule, so M8 can build it once the owner agrees. Until then it is not a decision.

## Answered

### Changing a course slug after publish (answered for review 2026-12-11, M5)

Built option (a): the slug is locked once the course is first published, also after an unpublish
([decision 0020](decisions/0020-course-slug-locked-at-first-publish.md)). The owner can still reverse it in the M5
review; the decision lists the undo steps.

### Public site domain (answered 2026-12-11)

The owner owns `angder.app` on Cloudflare. Production is `learn.angder.app`, staging is `staging.learn.angder.app`,
and certificate verify URLs use the environment's site. Recorded in
[architecture.md](architecture.md#environments-and-domains) and `wrangler.jsonc` (`NUXT_PUBLIC_SITE_URL`).

