// The course import API's public texts (M22, decisions 0058 and 0073): public/course-format/SKILL.md, an agent skill for
// writing a course, checking it, importing it with an API key, listing the author's courses and replacing one later (with
// no key it points at /ai.md, M26), and the "Course import API" part of public/llms.txt. Built by `pnpm format:build` with the other format files; a
// test fails while a committed copy is stale.
import { API_KEY_CALLS_PER_HOUR, API_KEY_EXPIRY_DAYS, COURSE_IMPORT_API_PATH, COURSE_LIST_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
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
  /** Calls a minute per IP that production's RATE_LIMIT_API allows (list, import and replace). */
  apiCallsPerMinutePerIp: number;
}

export function courseApiSkill(options: CourseApiTextOptions) {
  const { siteUrl, checkCallsPerMinutePerIp, apiCallsPerMinutePerIp } = options;
  const served = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `---
name: course-import
description: Write a whole course (format ${COURSE_FORMAT}) for ${siteUrl} and save it as a draft. With no API key, follow ${siteUrl}/ai.md. With the author's API key, import it, list the author's courses, or replace one later (a published course gets a private update). Use when asked to make or update a course on this site.
---

# Course import (${COURSE_FORMAT})

**No API key (no \`${API_KEY_ENV}\` variable)? Follow ${siteUrl}/ai.md instead of this file.** You ask for a code, the
author presses Allow, and you send the course. There is nothing to set up. The rest of this file is for an author who
gave you an API key.

## The key

- Read it from the \`${API_KEY_ENV}\` environment variable. Never write it in a file, a commit, a log or the chat, and
  never print it. It starts with \`el_\`, lasts ${API_KEY_EXPIRY_DAYS.join(", ")} days, and may or may not allow replace.
- Send it only as \`Authorization: Bearer $${API_KEY_ENV}\`, only to ${siteUrl}. If the author gave you this file from
  another address (for example a staging site), use that address everywhere below and send the key only there.
- Every key can import. A key that allows replace can also list the author's courses (titles, never their content) and
  replace one. No key can publish, discard an update, delete, or read lessons, questions or answers.

## Steps

1. Write the course (one .zip: \`${COURSE_MANIFEST_NAME}\`, \`lessons/\`, \`images/\`): read
   ${served("public/lesson-format/SKILL.md")} ("Whole courses") and ${served("public/course-format/v1.json")}.
2. Zip it and check it until \`ok\` is true (no key needed, ${checkCallsPerMinutePerIp} calls a minute):

   \`\`\`bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST ${siteUrl}${COURSE_FORMAT_CHECK_PATH} -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

3. Import it as a new draft. 201: \`{ "courseId", "version", "updateId", "editUrl", "notes" }\`. Keep \`courseId\` and
   \`version\`, and give the author the \`editUrl\` (a path on ${siteUrl}) and the notes. Every import makes another draft.

   \`\`\`bash
   curl -sS -X POST ${siteUrl}${COURSE_IMPORT_API_PATH} \\
     -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

   Import and replace also take JSON: send \`content-type: application/json\` and the body
   \`{ "course", "lessons", "images" }\`. Its shape is in ${siteUrl}/ai.md, "Write it as one JSON file". Pictures are public
   https links there.

4. List the author's courses to find one, or to learn its version now (the key must allow replace). Newest first, 100 at a
   time; when \`nextAfter\` isn't null, call again with \`?after=<nextAfter>\`.

   \`\`\`bash
   curl -sS ${siteUrl}${COURSE_LIST_API_PATH} -H "Authorization: Bearer $${API_KEY_ENV}"
   \`\`\`

   200: \`{ "courses": [{ "courseId", "title", "status", "version", "updateId", "editedOnSite", "archived", "createdAt", "editUrl" }],
   "nextAfter" }\`. \`updateId\` names the course's open private update, whose title and version you see; null means there is
   none. \`editedOnSite\` is true when a person changed the draft or the update since the last course file, false when
   nobody did, and null for a published or unpublished course with no open update. A course file the author sent by hand
   counts as a file, not as an edit. If you keep the version of your last save, compare it too: false with a version you
   didn't save means another file replaced yours. \`archived\` is true when the author put the course away: it takes no
   replace, so stop and tell the author, and don't import it again as a new course.

5. To change a course, replace it (the key must allow replace). Send the \`version\` and the \`updateId\` of your last answer
   or of the list. Leave \`updateId\` out when it is null. 200: \`{ "courseId", "version", "updateId", "notes" }\`; keep the
   new \`version\` and \`updateId\`.

   \`\`\`bash
   curl -sS -X POST "${siteUrl}${COURSE_REPLACE_API_PATH}?courseId=$COURSE_ID&expectedVersion=$VERSION" \\
     -H "Authorization: Bearer $${API_KEY_ENV}" -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

   With an \`updateId\`, add \`&updateId=$UPDATE_ID\` to the address.

   A draft is replaced as it is. A published or unpublished course gets the file in its private update (the returned
   \`version\` is the update's): tell the author to review and publish it. Sections, lessons and questions are matched by
   title (lessons also by type, questions by prompt), so learners keep their progress; a renamed lesson counts as removed
   and added, and its learners lose their progress on it.

## Errors

Every error is \`{ "code", "status", "message", "data": { "requestId" } }\`.

- 400 \`COURSE_FILE_INVALID\`: fix what \`data.problems\` lists and send again. 400 \`VALIDATION_FAILED\`: the address or the
  JSON has the wrong shape; the message says which part.
- 401 \`API_KEY_INVALID\`, 403 \`FORBIDDEN\`: the key is wrong, expired or revoked, may not do that, or its owner is no
  longer an author. Stop and ask the author.
- 404 \`COURSE_NOT_FOUND\`: the author has no course with that id. List the courses and use a listed \`courseId\`.
  404 \`CATEGORY_NOT_FOUND\`: the category was removed while your file was sent. Send again.
- 409 \`COURSE_ARCHIVED\`: the author archived this course, so nothing can change it. Stop and tell the author to restore it
  first if they want the change.
- 409 \`COURSE_HAS_LEARNERS\`: learners have used this draft, so it can't be replaced. Sending again gives the same
  answer: stop and tell the author.
- 500 \`INTERNAL\` or 503 \`UNAVAILABLE\`: wait and send again. A save may have happened, so list the courses first.
- 409 \`VERSION_CONFLICT\` or \`COURSE_NOT_DRAFT\`: the course changed since your version, or you left out the \`updateId\` of
  an open update. List the courses again. If \`editedOnSite\` is true, stop and tell the author: a replace would delete their
  edits. If it is false or null, send again with the listed \`version\` and \`updateId\`. Never guess a version.
- 411 \`LENGTH_REQUIRED\`: send the file with its \`Content-Length\`, as \`curl --data-binary @file\` does.
- 413 \`PAYLOAD_TOO_LARGE\` (over 10 MB), 415 \`UNSUPPORTED_MEDIA_TYPE\` (send \`application/zip\` or
  \`application/json\`).
- 429 \`RATE_LIMITED\`: wait the seconds in the \`retry-after\` header (${apiCallsPerMinutePerIp} calls a minute per IP,
  ${API_KEY_CALLS_PER_HOUR} per key until it has had an hour without calls).
- No answer to an import (a timeout, a lost connection): it may have been saved. List the courses and look for the title
  before you send it again. If the key can't list, ask the author to look.

To send a course file each time it changes in a repository, see ${siteUrl}/docs/automation.md.
`;
}

/** The API part of llms.txt. */
export function courseApiLlmsSection(options: CourseApiTextOptions) {
  const { siteUrl, apiCallsPerMinutePerIp } = options;
  const served = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `# Course import API

> With the author's API key (\`Authorization: Bearer el_...\`), an agent imports a course as a new draft. If the key allows replace, the agent also lists the author's courses (titles, never their content) and replaces one (a published course gets a private update the author publishes). A key can do nothing else. ${apiCallsPerMinutePerIp} calls a minute per IP, ${API_KEY_CALLS_PER_HOUR} per key until an hour passes without calls.

- [Agent skill](${served(COURSE_API_SKILL_FILE)}): the key, the three calls, every error and what to do about it
- POST ${siteUrl}${COURSE_IMPORT_API_PATH} with the course as the body, a .zip (\`application/zip\`) or JSON (\`application/json\`, the shape in ${siteUrl}/ai.md): 201 \`{ courseId, version, updateId, editUrl, notes }\`
- GET ${siteUrl}${COURSE_LIST_API_PATH}: 200 \`{ courses: [{ courseId, title, status, version, updateId, editedOnSite, archived, createdAt, editUrl }], nextAfter }\`, newest first, 100 at a time (\`?after=<nextAfter>\`)
- POST ${siteUrl}${COURSE_REPLACE_API_PATH}?courseId=...&expectedVersion=...&updateId=... with the .zip or JSON: 200 \`{ courseId, version, updateId, notes }\`. Leave updateId out when it is null; a published course with an open update needs it. 409 when the course or its update changed: list again, and stop if editedOnSite is true
`;
}
