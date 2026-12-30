// public/ai.md (M26, decision 0066): the one page an AI reads to make a course and send it once a person presses Allow.
// Built by `pnpm format:build` from the course and lesson formats, their limits and problem codes, so it can't drift
// from what the server checks; test/unit/ai-file.test.ts fails while the committed copy is stale.
import type { DocumentBlock } from "#shared/documents/blocks";
import {
  APPROVE_PAGE_PATH,
  COURSE_UPLOAD_API_PATH,
  DEVICE_CODE_API_PATH,
  DEVICE_CODE_SECONDS,
  DEVICE_OPEN_CODES_PER_IP,
  DEVICE_POLL_SECONDS,
  DEVICE_TOKEN_API_PATH,
  UPLOAD_TOKEN_PREFIX,
  UPLOAD_TOKEN_SECONDS,
} from "#shared/device-grants";
import type { CourseJson } from "#shared/device-grants";
import {
  COURSE_FILE_LIMITS,
  COURSE_FILE_PROBLEM_CODES,
  COURSE_FORMAT,
  COURSE_FORMAT_CHECK_PATH,
  COURSE_LIMIT_WORDS,
  COURSE_MANIFEST_NAME,
  COURSE_PROBLEM_FIXES,
} from "#shared/documents/course-file";
import { LESSON_FORMAT, writeLessonFile } from "#shared/documents/lesson-file";
import { COURSE_FORMAT_FILES, EXAMPLE_QUIZ, PICTURE_ADVICE } from "./course-format-files.ts";
import { blockList, LESSON_FORMAT_FILES, lessonRules, problemList } from "./lesson-format-files.ts";

/** Where the page is served from (public/ is the site root). */
export const AI_FILE = "public/ai.md";

/** Polls in one run of the loop: under the two minutes many AI tools let one command take. */
const POLLS_PER_RUN = 20;

/** The body the page shows. Small, but a real course: a test sends it. */
export const AI_EXAMPLE = {
  course: {
    format: COURSE_FORMAT,
    title: "Intro to SQL",
    summary: "Read and filter data with SELECT.",
    description: "A short first course for beginners.",
    cover: "images/cover.jpg",
    sections: [
      {
        title: "Getting started",
        lessons: [
          { type: "document", file: "lessons/01-what-is-sql.md" },
          { type: "video", title: "Your first query", video: "https://youtu.be/dQw4w9WgXcQ", minutes: 8 },
          { type: "quiz", title: "Check yourself", minutes: 5, questions: [{ type: "true_false", prompt: "SELECT changes data.", correct: false, explanation: "SELECT only reads." }] },
        ],
        examQuestions: [{ type: "fill_blank", prompt: "Complete: SELECT name ___ users;", acceptedAnswers: ["FROM"] }],
      },
    ],
  },
  lessons: {
    "lessons/01-what-is-sql.md": writeLessonFile({
      frontMatter: { title: "What is SQL?", minutes: 6 },
      body: "## Tables\n\nA database keeps data in **tables**.\n\n![A table of users](../images/table.png)\n",
    }),
  },
  images: { "images/cover.jpg": "https://example.com/cover.jpg", "images/table.png": "https://example.com/table.png" },
} satisfies CourseJson;

const bash = (lines: string[]) => ["```bash", ...lines, "```"].join("\n");
const powershell = (lines: string[]) => ["```powershell", ...lines, "```"].join("\n");

function codeCommands(siteUrl: string) {
  return {
    bash: bash([
      "DIR=\"$HOME/.elearning-upload\"; mkdir -p \"$DIR\"; chmod 700 \"$DIR\"; umask 077",
      `curl -sS -X POST "${siteUrl}${DEVICE_CODE_API_PATH}" -o "$DIR/code.json"`,
      "sed -n 's/.*\"deviceCode\":\"\\([^\"]*\\)\".*/{\"deviceCode\":\"\\1\"}/p' \"$DIR/code.json\" > \"$DIR/poll.json\"",
      "sed 's/\"deviceCode\":\"[^\"]*\",//' \"$DIR/code.json\"; echo",
    ]),
    powershell: powershell([
      "$dir = \"$env:LOCALAPPDATA\\elearning-upload\"; New-Item -ItemType Directory -Force $dir | Out-Null",
      `$code = curl.exe -sS -X POST "${siteUrl}${DEVICE_CODE_API_PATH}" | ConvertFrom-Json`,
      "@{ deviceCode = $code.deviceCode } | ConvertTo-Json -Compress | Set-Content -Encoding ascii \"$dir\\poll.json\"",
      "$code | Select-Object userCode, verifyUrl, expiresIn, code, message | ConvertTo-Json",
    ]),
  };
}

function pollCommands(siteUrl: string) {
  const url = `${siteUrl}${DEVICE_TOKEN_API_PATH}`;
  return {
    bash: bash([
      "DIR=\"$HOME/.elearning-upload\"; umask 077; WAIT=5; STATE=waiting",
      `for i in $(seq ${POLLS_PER_RUN}); do`,
      "  sleep \"$WAIT\"",
      `  ANSWER=$(curl -sS -X POST "${url}" -H 'content-type: application/json' --data-binary "@$DIR/poll.json")`,
      "  case \"$ANSWER\" in",
      "    *'\"uploadToken\"'*)",
      "      printf 'Authorization: Bearer %s\\n' \"$(printf '%s' \"$ANSWER\" | sed 's/.*\"uploadToken\":\"\\([^\"]*\\)\".*/\\1/')\" > \"$DIR/header.txt\"",
      "      STATE=allowed; break ;;",
      "    *authorization_pending*) ;;",
      "    *slow_down*|*RATE_LIMITED*) WAIT=$((WAIT + 5)) ;;",
      "    *access_denied*|*expired_token*|*invalid_request*) STATE=\"$ANSWER\"; break ;;",
      "  esac",
      "done",
      "echo \"$STATE\"",
    ]),
    powershell: powershell([
      "$dir = \"$env:LOCALAPPDATA\\elearning-upload\"; $wait = 5; $state = \"waiting\"",
      `foreach ($i in 1..${POLLS_PER_RUN}) {`,
      "  Start-Sleep -Seconds $wait",
      `  $answer = curl.exe -sS -X POST "${url}" -H "content-type: application/json" --data-binary "@$dir\\poll.json" | ConvertFrom-Json`,
      "  if ($answer.uploadToken) {",
      "    \"Authorization: Bearer $($answer.uploadToken)\" | Set-Content -Encoding ascii \"$dir\\header.txt\"",
      "    $state = \"allowed\"; break",
      "  }",
      "  if ($answer.error -eq \"slow_down\" -or $answer.code -eq \"RATE_LIMITED\") { $wait += 5 }",
      "  elseif ($answer.error -and $answer.error -ne \"authorization_pending\") { $state = $answer.error; break }",
      "}",
      "$state",
    ]),
  };
}

function uploadCommands(siteUrl: string) {
  const url = `${siteUrl}${COURSE_UPLOAD_API_PATH}`;
  return {
    bash: bash([
      `curl -sS -X POST "${url}" -H "@$HOME/.elearning-upload/header.txt" \\`,
      "  -H 'content-type: application/json' --data-binary @course-upload.json",
    ]),
    powershell: powershell([
      `curl.exe -sS -X POST "${url}" -H "@$env:LOCALAPPDATA\\elearning-upload\\header.txt" \``,
      "  -H \"content-type: application/json\" --data-binary \"@course-upload.json\"",
    ]),
  };
}

export interface BuildAiFileOptions {
  blocks: readonly DocumentBlock[];
  /** The production site address, without a trailing slash. */
  siteUrl: string;
  /** Calls a minute per IP that production's limiters allow (wrangler.jsonc). */
  callsPerMinutePerIp: {
    /** RATE_LIMIT_COURSE_FORMAT: the public check. */
    check: number;
    /** RATE_LIMIT_DEVICE: asking for a code. */
    code: number;
    /** RATE_LIMIT_API: the upload. */
    upload: number;
  };
}

function page(options: BuildAiFileOptions) {
  const { blocks, siteUrl, callsPerMinutePerIp } = options;
  const served = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  const code = codeCommands(siteUrl);
  const poll = pollCommands(siteUrl);
  const upload = uploadCommands(siteUrl);
  const codeMinutes = DEVICE_CODE_SECONDS / 60;
  const tokenMinutes = UPLOAD_TOKEN_SECONDS / 60;
  const limits = COURSE_FILE_LIMITS;
  return `# Make a course for ${siteUrl}

These steps are for an AI that can run commands. You write a course and ask this site for a code; a person with an author
account presses Allow; you send the course. It is saved as a **draft** that only they see: you can't publish it. There is
nothing to install and no key.

If you were given this page from another address (for example a staging site), use that address in every command below.
Send the code and the token to no other address.

## The 6 steps

### 1. Agree on the course

Ask only what you need: the topic, who it is for, how long. Then plan sections and lessons. Teach first, then check with a
quiz. Write in English.

### 2. Write it as one JSON file

Write \`course-upload.json\` **before** you ask for a code, because the code lasts ${codeMinutes} minutes:

\`\`\`json
${JSON.stringify(AI_EXAMPLE, null, 2)}
\`\`\`

- \`course\` is ${COURSE_MANIFEST_NAME} (${COURSE_FORMAT}). Every field: ${served(COURSE_FORMAT_FILES.schema)}
- \`lessons\` holds each document lesson's Markdown (${LESSON_FORMAT}) by its path under \`lessons/\`. See "Lesson files" below.
- \`images\` holds a public \`https\` link to a PNG, JPEG or WebP picture for each path under \`images/\`. The site copies the
  picture. Use only pictures the person may use, and leave \`cover\` and \`images\` out when you have none.
- ${PICTURE_ADVICE}
- Long lessons are easier to write as files: then make the JSON with a short script (Node or Python), so quotes and line
  breaks are right.
- Pictures on this computer? Send a .zip instead: a folder with \`${COURSE_MANIFEST_NAME}\`, \`lessons/\` and \`images/\`
  (example: ${served(COURSE_FORMAT_FILES.example)}/${COURSE_MANIFEST_NAME}). In step 5 use
  \`content-type: application/zip\` and \`--data-binary @my-course.zip\`. You can check a .zip first, without a code
  (${callsPerMinutePerIp.check} calls a minute):
  \`curl -sS -X POST ${siteUrl}${COURSE_FORMAT_CHECK_PATH} -H 'content-type: application/zip' --data-binary @my-course.zip\`

### 3. Ask for a code and show it

bash (macOS, Linux, Git Bash):

${code.bash}

PowerShell (Windows):

${code.powershell}

It prints \`userCode\` and \`verifyUrl\`. Tell the person, and show both exactly:

> Open **verifyUrl**, sign in to your author account, check that the page shows **userCode**, choose "New draft" or the course
> to update, and press **Allow**.

Only the person can press Allow. Never open the link for them, and never ask for their password.

### 4. Wait for Allow

Run this right after you show the code. One run waits up to about two minutes, then prints a word.

bash:

${poll.bash}

PowerShell:

${poll.powershell}

- \`allowed\`: go to step 5 now. The token lasts ${tokenMinutes} minutes and is saved in \`header.txt\`, not printed.
- \`waiting\`: run the same command again. Don't ask for a new code.
- \`access_denied\`: the person refused. Stop and ask them what to do.
- \`expired_token\`: the code ran out. Go back to step 3.

The token (\`${UPLOAD_TOKEN_PREFIX}...\`) saves one course. Never print it, and never put it in the chat or in the course.

### 5. Send the course

bash:

${upload.bash}

PowerShell:

${upload.powershell}

- 201: saved. The answer is \`{ "courseId", "version", "editUrl", "notes" }\`, and the token is used up.
- 400 \`COURSE_FILE_INVALID\`: nothing was saved and **the token still works**. Fix every problem in \`data.problems\`, then
  send again.
- No answer (the connection was lost or timed out): the course may already be saved. Send again with the same token. 201
  means it is saved now. If you get 401, don't ask for a new code yet: ask the person to look for the course in their author
  area (for an update, to open that course). Go back to step 3 only if it isn't there.

### 6. Tell the person

- Give them the link: ${siteUrl} followed by \`editUrl\`. Say that it is a draft (or a private update of a published course)
  and that learners see nothing until they review and publish it.
- Tell them what \`notes\` says: \`unmatchedCategory\` (choose a category), \`publishProblems\` (what still blocks
  publishing) and \`ignoredFiles\` (files the course doesn't use).
- Delete the \`elearning-upload\` folder of step 3.
- To change the course later, start again at step 3: the person chooses that course on the Allow page. What you send
  replaces the whole course. A published course keeps learners' progress on lessons whose titles stay the same.

## Course rules

- Lessons are \`document\` (\`file\`), \`video\` (\`title\`, a YouTube or Vimeo \`video\`, \`minutes\`) or \`quiz\` (\`title\`,
  \`minutes\`, \`questions\`). Never invent a video link: use one you know exists, or leave the video out.
- \`examQuestions\` of a section go to the final exam. They take no \`explanation\`. To be published with an exam, a course needs
  at least twice \`examQuestionsPerTry\` (10 when left out) exam questions. With none, the course has no exam.
- \`category\` is the name of a category on the site. Leave it out when you don't know one.
- An unknown field is refused: no ids, slugs or status.

A question of every type:

\`\`\`json
${JSON.stringify(EXAMPLE_QUIZ, null, 2)}
\`\`\`

## Lesson files (${LESSON_FORMAT})

Every lesson file starts with front matter, and needs \`minutes\`:

\`\`\`markdown
---
format: ${LESSON_FORMAT}
title: "What is SQL?"
minutes: 6
---

## First section
\`\`\`

${lessonRules()}
- Show a picture of the course by a path relative to the lesson file: \`![What it shows](../images/table.png)\`.

Blocks (every option: ${served(LESSON_FORMAT_FILES.manifest)}; each one in use: ${served(LESSON_FORMAT_FILES.example)}):

${blockList(blocks)}

## Limits

- One upload: ${COURSE_LIMIT_WORDS.package}, as JSON or .zip, pictures included. One picture: ${COURSE_LIMIT_WORDS.image}, at most ${COURSE_LIMIT_WORDS.imagePixels}. One lesson file: ${limits.lessonFileBytes / 1024} KB.
- ${limits.sections} sections, ${limits.lessons} lessons, ${limits.images} pictures, ${limits.questionsPerQuiz} questions in a quiz, ${limits.questions.toLocaleString("en-US")} questions in all.
- A code lasts ${codeMinutes} minutes and a token ${tokenMinutes} minutes. Poll every ${DEVICE_POLL_SECONDS} seconds or slower.
- Per IP address: ${callsPerMinutePerIp.code} new codes and ${callsPerMinutePerIp.upload} uploads a minute, and ${DEVICE_OPEN_CODES_PER_IP} codes waiting at once.

## Every error and what to do

Step 4 answers \`{ "error", "error_description" }\` with status 400:

- \`authorization_pending\`: nobody has pressed Allow yet. Wait ${DEVICE_POLL_SECONDS} seconds and ask again.
- \`slow_down\`: you asked too fast. Wait ${DEVICE_POLL_SECONDS} seconds longer each time.
- \`access_denied\`: the person refused. Stop.
- \`expired_token\`: the code is unknown, too old or already collected. Go back to step 3.
- \`invalid_request\`: send \`{ "deviceCode": "..." }\` as JSON.

Every other error is \`{ "code", "status", "message", "data": { "requestId" } }\`:

- 400 \`COURSE_FILE_INVALID\`: fix \`data.problems\` (codes below) and send again with the same token.
- 400 \`VALIDATION_FAILED\`: the body isn't the JSON of step 2. Fix it and send again with the same token.
- 401 \`UPLOAD_TOKEN_INVALID\`: the token is missing, wrong, used or older than ${tokenMinutes} minutes. If you already got a 201, the
  course is saved: don't send it again. If an earlier send got no answer, ask the person to look in their author area first
  (step 5). Otherwise go back to step 3.
- 403 \`FORBIDDEN\`: the person who pressed Allow is no longer an author, or the course isn't theirs any more. Stop and tell them.
- 409 \`VERSION_CONFLICT\` or \`COURSE_NOT_DRAFT\`: the course changed after the person pressed Allow. Tell them, then go back to
  step 3 if they still want to replace it.
- 409 \`COURSE_ARCHIVED\`: the person archived this course. Tell them to restore it on its page first, then go back to step 3.
- 409 \`COURSE_HAS_LEARNERS\`: this draft can't be replaced, because learners have used it. Stop and tell the person.
- 404 \`CATEGORY_NOT_FOUND\`: the category was removed while the course was being saved. Send again with the same token.
- 411 \`LENGTH_REQUIRED\`: send the file with its \`Content-Length\`, as \`curl --data-binary @file\` does.
- 413 \`PAYLOAD_TOO_LARGE\`: over ${COURSE_LIMIT_WORDS.package}. Use fewer or smaller pictures.
- 415 \`UNSUPPORTED_MEDIA_TYPE\`: send \`application/json\` or \`application/zip\`.
- 429 \`RATE_LIMITED\`: wait a minute, then try again.
- 429 \`TOO_MANY_OPEN_CODES\`: ${DEVICE_OPEN_CODES_PER_IP} codes from this network are still waiting. Use the one you already showed, or wait up to
  ${codeMinutes} minutes (the \`retry-after\` header has the seconds).
- 500 \`INTERNAL\` or 503 \`UNAVAILABLE\`: wait a minute and try once more. If it fails again, give the person the \`requestId\`.

Problems in the course (each has a \`message\` that names the place):

${COURSE_FILE_PROBLEM_CODES.map((problem) => `- \`${problem}\`: ${COURSE_PROBLEM_FIXES[problem]}`).join("\n")}

Problems in a lesson file:

${problemList()}

## The calls

- \`POST ${siteUrl}${DEVICE_CODE_API_PATH}\`: 200 \`{ deviceCode, userCode, verifyUrl, expiresIn, interval }\`. The person's page is
  ${siteUrl}${APPROVE_PAGE_PATH}. Keep \`deviceCode\` to yourself.
- \`POST ${siteUrl}${DEVICE_TOKEN_API_PATH}\` with \`{ "deviceCode" }\`: 200 \`{ uploadToken, expiresIn }\`, once.
- \`POST ${siteUrl}${COURSE_UPLOAD_API_PATH}\` with \`Authorization: Bearer ${UPLOAD_TOKEN_PREFIX}...\`: 201 \`{ courseId, version, editUrl, notes }\`.
`;
}

export function buildAiFile(options: BuildAiFileOptions): Record<string, string> {
  return { [AI_FILE]: page(options) };
}
