// The course import API's public texts (M22, decision 0058): public/course-format/SKILL.md, an agent skill for writing a
// course, checking it, importing it with an API key and replacing the draft later, and the "Course import API" part of
// public/llms.txt. Built by `pnpm format:build` with the other format files; a test fails while a committed copy is stale.
import { API_KEY_CALLS_PER_HOUR, API_KEY_EXPIRY_DAYS, COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { COURSE_FORMAT, COURSE_FORMAT_CHECK_PATH, COURSE_MANIFEST_NAME } from "#shared/documents/course-file";

/** Where the skill is served from (public/ is the site root). */
export const COURSE_API_SKILL_FILE = "public/course-format/SKILL.md";

/** The environment variable the skill tells agents to read the key from. Never a file, a commit or the chat. */
export const API_KEY_ENV = "ELEARNING_API_KEY";

export interface CourseApiTextOptions {
  /** The production site address, without a trailing slash. */
  siteUrl: string;
  /** Calls a minute per IP that production's RATE_LIMIT_COURSE_FORMAT allows (the public check). */
  checkCallsPerMinutePerIp: number;
  /** Calls a minute per IP that production's RATE_LIMIT_API allows (import and replace). */
  apiCallsPerMinutePerIp: number;
}

export function courseApiSkill(options: CourseApiTextOptions) {
  const { siteUrl, checkCallsPerMinutePerIp, apiCallsPerMinutePerIp } = options;
  const served = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `---
name: course-import
description: Write a whole course (format ${COURSE_FORMAT}) for ${siteUrl}, check it, import it as a draft with the author's API key, and replace it later (a published course gets a private update). Use when asked to make or update a course on this site.
---

# Course import with an API key (${COURSE_FORMAT})

A course is one .zip: \`${COURSE_MANIFEST_NAME}\`, lesson files under \`lessons/\` and images under \`images/\`. With
the author's API key you import it as a new draft, or replace a course you imported before. Replacing a published (or
unpublished) course writes its private update: learners see nothing until the author reviews and publishes it. A key
can do nothing else: it can't publish, discard an update, delete, edit single lessons or read answers.

## The key

- Read it from the \`${API_KEY_ENV}\` environment variable. Never write it in a file, a commit, a log or the chat, and
  never print it. If the variable is missing, ask the author to set it.
- The author makes keys on the API keys page. A key starts with \`el_\`, lasts ${API_KEY_EXPIRY_DAYS.join(", ")} days, and
  may be allowed to replace courses or not.
- Send it only as \`Authorization: Bearer $${API_KEY_ENV}\`, only to ${siteUrl}.
- This file names ${siteUrl}. If the author gave you this file from another address (for example a staging site), use
  that address in every URL below instead, and send the key only there. Never send it to any other address.

## Steps

1. Write the course: read ${served("public/lesson-format/SKILL.md")} ("Whole courses") and the manifest
   ${served("public/course-format/v1.json")}.
2. Zip the folder and check it, until \`ok\` is true (no key needed, ${checkCallsPerMinutePerIp} calls a minute):

   \`\`\`bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST ${siteUrl}${COURSE_FORMAT_CHECK_PATH} -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

3. Import it as a new draft:

   \`\`\`bash
   curl -sS -X POST ${siteUrl}${COURSE_IMPORT_API_PATH} \\
     -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

   201: \`{ "courseId", "version", "editUrl", "notes" }\`. Keep \`courseId\` and \`version\`: a replace needs both. Give
   the author the \`editUrl\` (a path on ${siteUrl}) and the notes (an unmatched category, what still blocks
   publishing, ignored files). Every import makes another draft: to change the course, replace it instead.
4. Replace the course later (the key must allow replace):

   \`\`\`bash
   curl -sS -X POST "${siteUrl}${COURSE_REPLACE_API_PATH}?courseId=$COURSE_ID&expectedVersion=$VERSION" \\
     -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

   200: \`{ "courseId", "version", "notes" }\`. The course keeps its id; keep the new \`version\` for the next replace.
   A draft is replaced as it is. A published or unpublished course gets the file in its private update (started if
   none is open; the returned \`version\` is the update's): sections, lessons and questions are matched by title (lessons
   also by type, questions by prompt) and keep their ids, so learners keep their progress. A lesson you rename counts
   as removed and added: its learners lose their progress on it. Tell the author to review and publish the update.

## Errors

Every error is \`{ "code", "status", "message", "data": { "requestId" } }\`.

- 400 \`COURSE_FILE_INVALID\`: \`data.problems\` lists what to fix, as the check does. Fix them and send again.
- 401 \`API_KEY_INVALID\`: the key is missing, wrong, expired or revoked. Stop and ask the author for a new key.
- 403 \`FORBIDDEN\`: this key may not do that (for example replace), or its owner is no longer the author. Stop and ask.
- 409 \`VERSION_CONFLICT\`: the course (or its update) changed since your version: the author edited, published or
  discarded it. Stop: ask the author, or import a new draft instead. Never guess a version and never retry with another
  one.
- 409 \`COURSE_NOT_DRAFT\`: the draft was published while you sent it. Ask the author for the new version.
- 413 \`PAYLOAD_TOO_LARGE\` (over 10 MB) and 415 \`UNSUPPORTED_MEDIA_TYPE\` (send \`application/zip\`).
- 429 \`RATE_LIMITED\`: wait the seconds in the \`retry-after\` header. Limits: ${apiCallsPerMinutePerIp} calls a minute per
  IP, and ${API_KEY_CALLS_PER_HOUR} calls per key until the key has had an hour without calls.
`;
}

/** The API part of llms.txt. */
export function courseApiLlmsSection(options: CourseApiTextOptions) {
  const { siteUrl, apiCallsPerMinutePerIp } = options;
  const served = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `# Course import API

> With the author's API key (\`Authorization: Bearer el_...\`), an agent imports a course file as a new draft or replaces a course it imported (a published course gets a private update the author publishes). A key can do nothing else. ${apiCallsPerMinutePerIp} calls a minute per IP, ${API_KEY_CALLS_PER_HOUR} per key until an hour passes without calls.

- [Agent skill](${served(COURSE_API_SKILL_FILE)}): the key, both calls, every error and what to do about it
- POST ${siteUrl}${COURSE_IMPORT_API_PATH} with the .zip as the body (\`application/zip\`): 201 \`{ courseId, version, editUrl, notes }\`
- POST ${siteUrl}${COURSE_REPLACE_API_PATH}?courseId=...&expectedVersion=... with the .zip: 200 \`{ courseId, version, notes }\` (version: the update's for a published course); 409 when the course or its update changed
`;
}
