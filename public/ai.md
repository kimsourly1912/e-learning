# Make a course for https://learn.angder.app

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

Write `course-upload.json` **before** you ask for a code, because the code lasts 10 minutes:

```json
{
  "course": {
    "format": "course/v1",
    "title": "Intro to SQL",
    "summary": "Read and filter data with SELECT.",
    "description": "A short first course for beginners.",
    "cover": "images/cover.jpg",
    "sections": [
      {
        "title": "Getting started",
        "lessons": [
          {
            "type": "document",
            "file": "lessons/01-what-is-sql.md"
          },
          {
            "type": "video",
            "title": "Your first query",
            "video": "https://youtu.be/dQw4w9WgXcQ",
            "minutes": 8
          },
          {
            "type": "quiz",
            "title": "Check yourself",
            "minutes": 5,
            "questions": [
              {
                "type": "true_false",
                "prompt": "SELECT changes data.",
                "correct": false,
                "explanation": "SELECT only reads."
              }
            ]
          }
        ],
        "examQuestions": [
          {
            "type": "fill_blank",
            "prompt": "Complete: SELECT name ___ users;",
            "acceptedAnswers": [
              "FROM"
            ]
          }
        ]
      }
    ]
  },
  "lessons": {
    "lessons/01-what-is-sql.md": "---\nformat: lesson/v1\ntitle: \"What is SQL?\"\nminutes: 6\n---\n\n## Tables\n\nA database keeps data in **tables**.\n\n![A table of users](../images/table.png)\n"
  },
  "images": {
    "images/cover.jpg": "https://example.com/cover.jpg",
    "images/table.png": "https://example.com/table.png"
  }
}
```

- `course` is course.json (course/v1). Every field: https://learn.angder.app/course-format/course.schema.json
- `lessons` holds each document lesson's Markdown (lesson/v1) by its path under `lessons/`. See "Lesson files" below.
- `images` holds a public `https` link to a PNG, JPEG or WebP picture for each path under `images/`. The site copies the
  picture. Use only pictures the person may use, and leave `cover` and `images` out when you have none.
- Save pictures as WebP, at most 1,600 pixels wide and under 300 KB: the site removes hidden data such as a photo's location but doesn't make them smaller, and readers can download them.
- Long lessons are easier to write as files: then make the JSON with a short script (Node or Python), so quotes and line
  breaks are right.
- Pictures on this computer? Send a .zip instead: a folder with `course.json`, `lessons/` and `images/`
  (example: https://learn.angder.app/course-format/example/course.json). In step 5 use
  `content-type: application/zip` and `--data-binary @my-course.zip`. You can check a .zip first, without a code
  (5 calls a minute):
  `curl -sS -X POST https://learn.angder.app/api/course-format/v1/check -H 'content-type: application/zip' --data-binary @my-course.zip`

### 3. Ask for a code and show it

bash (macOS, Linux, Git Bash):

```bash
DIR="$HOME/.elearning-upload"; mkdir -p "$DIR"; chmod 700 "$DIR"; umask 077
curl -sS -X POST "https://learn.angder.app/api/v1/device/code" -o "$DIR/code.json"
sed -n 's/.*"deviceCode":"\([^"]*\)".*/{"deviceCode":"\1"}/p' "$DIR/code.json" > "$DIR/poll.json"
sed 's/"deviceCode":"[^"]*",//' "$DIR/code.json"; echo
```

PowerShell (Windows):

```powershell
$dir = "$env:LOCALAPPDATA\elearning-upload"; New-Item -ItemType Directory -Force $dir | Out-Null
$code = curl.exe -sS -X POST "https://learn.angder.app/api/v1/device/code" | ConvertFrom-Json
@{ deviceCode = $code.deviceCode } | ConvertTo-Json -Compress | Set-Content -Encoding ascii "$dir\poll.json"
$code | Select-Object userCode, verifyUrl, expiresIn, code, message | ConvertTo-Json
```

It prints `userCode` and `verifyUrl`. Tell the person, and show both exactly:

> Open **verifyUrl**, sign in to your author account, check that the page shows **userCode**, choose "New draft" or the course
> to update, and press **Allow**.

Only the person can press Allow. Never open the link for them, and never ask for their password.

### 4. Wait for Allow

Run this right after you show the code. One run waits up to about two minutes, then prints a word.

bash:

```bash
DIR="$HOME/.elearning-upload"; umask 077; WAIT=5; STATE=waiting
for i in $(seq 20); do
  sleep "$WAIT"
  ANSWER=$(curl -sS -X POST "https://learn.angder.app/api/v1/device/token" -H 'content-type: application/json' --data-binary "@$DIR/poll.json")
  case "$ANSWER" in
    *'"uploadToken"'*)
      printf 'Authorization: Bearer %s\n' "$(printf '%s' "$ANSWER" | sed 's/.*"uploadToken":"\([^"]*\)".*/\1/')" > "$DIR/header.txt"
      STATE=allowed; break ;;
    *authorization_pending*) ;;
    *slow_down*|*RATE_LIMITED*) WAIT=$((WAIT + 5)) ;;
    *access_denied*|*expired_token*|*invalid_request*) STATE="$ANSWER"; break ;;
  esac
done
echo "$STATE"
```

PowerShell:

```powershell
$dir = "$env:LOCALAPPDATA\elearning-upload"; $wait = 5; $state = "waiting"
foreach ($i in 1..20) {
  Start-Sleep -Seconds $wait
  $answer = curl.exe -sS -X POST "https://learn.angder.app/api/v1/device/token" -H "content-type: application/json" --data-binary "@$dir\poll.json" | ConvertFrom-Json
  if ($answer.uploadToken) {
    "Authorization: Bearer $($answer.uploadToken)" | Set-Content -Encoding ascii "$dir\header.txt"
    $state = "allowed"; break
  }
  if ($answer.error -eq "slow_down" -or $answer.code -eq "RATE_LIMITED") { $wait += 5 }
  elseif ($answer.error -and $answer.error -ne "authorization_pending") { $state = $answer.error; break }
}
$state
```

- `allowed`: go to step 5 now. The token lasts 15 minutes and is saved in `header.txt`, not printed.
- `waiting`: run the same command again. Don't ask for a new code.
- `access_denied`: the person refused. Stop and ask them what to do.
- `expired_token`: the code ran out. Go back to step 3.

The token (`elu_...`) saves one course. Never print it, and never put it in the chat or in the course.

### 5. Send the course

bash:

```bash
curl -sS -X POST "https://learn.angder.app/api/v1/courses/upload" -H "@$HOME/.elearning-upload/header.txt" \
  -H 'content-type: application/json' --data-binary @course-upload.json
```

PowerShell:

```powershell
curl.exe -sS -X POST "https://learn.angder.app/api/v1/courses/upload" -H "@$env:LOCALAPPDATA\elearning-upload\header.txt" `
  -H "content-type: application/json" --data-binary "@course-upload.json"
```

- 201: saved. The answer is `{ "courseId", "version", "editUrl", "notes" }`, and the token is used up.
- 400 `COURSE_FILE_INVALID`: nothing was saved and **the token still works**. Fix every problem in `data.problems`, then
  send again.
- No answer (the connection was lost or timed out): the course may already be saved. Send again with the same token. 201
  means it is saved now. If you get 401, don't ask for a new code yet: ask the person to look for the course in their author
  area (for an update, to open that course). Go back to step 3 only if it isn't there.

### 6. Tell the person

- Give them the link: https://learn.angder.app followed by `editUrl`. Say that it is a draft (or a private update of a published course)
  and that learners see nothing until they review and publish it.
- Tell them what `notes` says: `unmatchedCategory` (choose a category), `publishProblems` (what still blocks
  publishing) and `ignoredFiles` (files the course doesn't use).
- Delete the `elearning-upload` folder of step 3.
- To change the course later, start again at step 3: the person chooses that course on the Allow page. What you send
  replaces the whole course. A published course keeps learners' progress on lessons whose titles stay the same.

## Course rules

- Lessons are `document` (`file`), `video` (`title`, a YouTube or Vimeo `video`, `minutes`) or `quiz` (`title`,
  `minutes`, `questions`). Never invent a video link: use one you know exists, or leave the video out.
- `examQuestions` of a section go to the final exam. They take no `explanation`. To be published with an exam, a course needs
  at least twice `examQuestionsPerTry` (10 when left out) exam questions. With none, the course has no exam.
- `category` is the name of a category on the site. Leave it out when you don't know one.
- An unknown field is refused: no ids, slugs or status.

A question of every type:

```json
[
  {
    "type": "single",
    "prompt": "Which keyword reads rows from a table?",
    "choices": [
      {
        "text": "SELECT",
        "correct": true
      },
      {
        "text": "DELETE",
        "correct": false
      },
      {
        "text": "DROP",
        "correct": false
      }
    ],
    "explanation": "SELECT only reads; it never changes data."
  },
  {
    "type": "multi",
    "prompt": "Which of these filter or sort rows?",
    "choices": [
      {
        "text": "WHERE",
        "correct": true
      },
      {
        "text": "ORDER BY",
        "correct": true
      },
      {
        "text": "CREATE",
        "correct": false
      }
    ]
  },
  {
    "type": "true_false",
    "prompt": "SELECT changes the data in a table.",
    "correct": false,
    "explanation": "SELECT reads; UPDATE changes."
  },
  {
    "type": "fill_blank",
    "prompt": "Complete the query: SELECT name ___ users;",
    "acceptedAnswers": [
      "FROM"
    ]
  },
  {
    "type": "matching",
    "prompt": "Match each keyword to what it does.",
    "pairs": [
      {
        "left": "WHERE",
        "right": "Keeps some rows"
      },
      {
        "left": "ORDER BY",
        "right": "Sorts rows"
      }
    ]
  },
  {
    "type": "ordering",
    "prompt": "Put the parts of a query in order.",
    "items": [
      "SELECT",
      "FROM",
      "WHERE"
    ]
  }
]
```

## Lesson files (lesson/v1)

Every lesson file starts with front matter, and needs `minutes`:

```markdown
---
format: lesson/v1
title: "What is SQL?"
minutes: 6
---

## First section
```

- Headings `##` to `####`. Raw HTML is shown as text, never rendered.
- Links: `https://`, `http://`, `mailto:`, `/courses/...` or `#heading-slug` only.
- Code blocks need a language from the manifest's list (`text` for plain code); `mermaid` draws a diagram.
- Every image needs a real description: `![What the image shows](...)`. To show it smaller, add its width in percent of
  the text, 20 to 100, right after it: `![What the image shows](...){width="60"}`.
- In a table cell, `<br>` starts a new line. To set a table's look, write it between `::table{...}` and `::`. All props
  are optional: `widths="120,200"` (pixels, one per column), `layout="full"` or `"fit"`, `borders="all"`, `"rows"` or
  `"none"`, `fills="2.1:blue"` (row.column:color, the header is row 1), `dropdowns="2:To do=gray,Done=green"` (the cells of
  column 2 hold one of these labels). Colors: gray, red, orange, yellow, green, blue. Every row and column
  named must be in the table: change these props when you add or remove one. Leave `widths` out with `layout="fit"`.
- At most 100,000 characters of body.
- Show a picture of the course by a path relative to the lesson file: `![What it shows](../images/table.png)`.

Blocks (every option: https://learn.angder.app/lesson-format/v1.json; each one in use: https://learn.angder.app/lesson-format/example.md):

- Text (`paragraph`): `Write here.`
- Heading 2 (`heading-2`): `## Heading`
- Heading 3 (`heading-3`): `### Heading`
- Heading 4 (`heading-4`): `#### Heading`
- Bullet list (`bullet-list`): `- First point`
- Numbered list (`numbered-list`): `1. First`
- Task list (`task-list`): `- [ ] First task`
- Quote (`quote`): `> A quote.`
- Divider (`divider`): `---`
- Table (`table`): `| Column | Column |`
- Image (`image`)
- Code block (`code-block`): ````ts`
- Diagram (`diagram`): ````mermaid`
- Flowchart (`flowchart`): ````mermaid`
- Sequence diagram (`sequence-diagram`): ````mermaid`
- ERD (`erd`): ````mermaid`
- Note (`note`): `::note`
- Tip (`tip`): `::tip`
- Warning (`warning`): `::warning`
- Caution (`caution`): `::caution`
- Tabs (`tabs`): `::tabs`
- Code group (`code-group`): `::code-group`
- Steps (`steps`): `::steps{level="3"}`
- Prompt (`prompt`): `::prompt{description="What this prompt does"}`
- Collapsible (`collapsible`): `::collapsible{name="More detail"}`
- Video (`video`): `::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}`

## Limits

- One upload: 10 MB, as JSON or .zip, pictures included. One picture: 2 MB, at most 12,000 pixels on a side and 50 million in all. One lesson file: 256 KB.
- 50 sections, 200 lessons, 100 pictures, 100 questions in a quiz, 1,000 questions in all.
- A code lasts 10 minutes and a token 15 minutes. Poll every 5 seconds or slower.
- Per IP address: 5 new codes and 20 uploads a minute, and 3 codes waiting at once.

## Every error and what to do

Step 4 answers `{ "error", "error_description" }` with status 400:

- `authorization_pending`: nobody has pressed Allow yet. Wait 5 seconds and ask again.
- `slow_down`: you asked too fast. Wait 5 seconds longer each time.
- `access_denied`: the person refused. Stop.
- `expired_token`: the code is unknown, too old or already collected. Go back to step 3.
- `invalid_request`: send `{ "deviceCode": "..." }` as JSON.

Every other error is `{ "code", "status", "message", "data": { "requestId" } }`:

- 400 `COURSE_FILE_INVALID`: fix `data.problems` (codes below) and send again with the same token.
- 400 `VALIDATION_FAILED`: the body isn't the JSON of step 2. Fix it and send again with the same token.
- 401 `UPLOAD_TOKEN_INVALID`: the token is missing, wrong, used or older than 15 minutes. If you already got a 201, the
  course is saved: don't send it again. If an earlier send got no answer, ask the person to look in their author area first
  (step 5). Otherwise go back to step 3.
- 403 `FORBIDDEN`: the person who pressed Allow is no longer an author, or the course isn't theirs any more. Stop and tell them.
- 409 `VERSION_CONFLICT` or `COURSE_NOT_DRAFT`: the course changed after the person pressed Allow. Tell them, then go back to
  step 3 if they still want to replace it.
- 409 `COURSE_ARCHIVED`: the person archived this course. Tell them to restore it on its page first, then go back to step 3.
- 409 `COURSE_HAS_LEARNERS`: this draft can't be replaced, because learners have used it. Stop and tell the person.
- 404 `CATEGORY_NOT_FOUND`: the category was removed while the course was being saved. Send again with the same token.
- 411 `LENGTH_REQUIRED`: send the file with its `Content-Length`, as `curl --data-binary @file` does.
- 413 `PAYLOAD_TOO_LARGE`: over 10 MB. Use fewer or smaller pictures.
- 415 `UNSUPPORTED_MEDIA_TYPE`: send `application/json` or `application/zip`.
- 429 `RATE_LIMITED`: wait a minute, then try again.
- 429 `TOO_MANY_OPEN_CODES`: 3 codes from this network are still waiting. Use the one you already showed, or wait up to
  10 minutes (the `retry-after` header has the seconds).
- 500 `INTERNAL` or 503 `UNAVAILABLE`: wait a minute and try once more. If it fails again, give the person the `requestId`.

Problems in the course (each has a `message` that names the place):

- `PACKAGE_INVALID`: Zip the course folder again: course.json at the top, lesson files under lessons/, images under images/, no other folders, no .. or absolute paths.
- `PACKAGE_TOO_LARGE`: Keep the .zip under 10 MB: import the lessons first and add large images in the editor.
- `MANIFEST_MISSING`: Put course.json at the top of the course folder (or inside the one folder the zip holds).
- `MANIFEST_INVALID`: Make course.json one valid JSON object (check commas and quotes near the line given).
- `FORMAT_UNSUPPORTED`: Set "format": "course/v1", the only course format this site reads.
- `FIELD_NOT_ALLOWED`: Remove the field, or fix its spelling: each object takes only the fields the manifest lists (no ids, slugs or status).
- `FIELD_MISSING`: Add the required field the message names.
- `FIELD_INVALID`: Give the field a value that fits its rule in the manifest (the message says the rule).
- `FILE_MISSING`: Add the file at that path, or fix the path: paths start at the folder holding course.json; a lesson file's images are relative to the lesson file (../images/a.png).
- `IMAGE_INVALID`: Use a PNG, JPEG or WebP image up to 2 MB, at most 12,000 pixels on a side and 50 million in all.
- `LIMIT_EXCEEDED`: Split the course or make the part smaller: the message names the limit.

Problems in a lesson file:

- `ELEMENT_NOT_ALLOWED`: Use only the blocks in the manifest, each where it may go (a tabs-item only inside tabs, a code block only in a code-group); raw HTML is shown as text.
- `HEADING_LEVEL_NOT_ALLOWED`: Use ## to #### for headings; # is stored as ##.
- `ATTRIBUTE_NOT_ALLOWED`: Remove the attribute: each block takes only the props the manifest lists (no class, style, id or :binding).
- `ATTRIBUTE_INVALID`: Give the prop a value that fits its rule in the manifest (detail names the prop and the value).
- `ATTRIBUTE_MISSING`: Add the required prop that detail names (a tab's label, a video's provider and id).
- `LINK_NOT_ALLOWED`: Link only to https://, http://, mailto:, a /courses/ path on this site or a #heading-slug on the page.
- `IMAGE_NOT_ALLOWED`: Use only images uploaded to this lesson in the editor (/files/lesson-images/<lesson>/<file>).
- `IMAGE_NOT_UPLOADED`: Upload this image in the lesson editor, then insert it there; a lesson file can't carry image files.
- `IMAGE_ALT_MISSING`: Describe the image between the brackets: ![What the image shows](...).
- `IMAGE_ALT_PLACEHOLDER`: Replace "Describe the image" with a short description of what the image shows.
- `CODE_LANGUAGE_NOT_ALLOWED`: Use a code language from the manifest's list, or text for plain code.
- `FRONT_MATTER_IN_BODY`: Keep exactly one front matter block, at the very top of the file.
- `FORMAT_MISSING`: Start the file with front matter: a --- line, format: lesson/v1, title: ..., then a --- line.
- `FORMAT_UNSUPPORTED`: Set format: lesson/v1, the only format this site reads.
- `FRONT_MATTER_INVALID`: Write the front matter as flat key: value lines, one per line; quote a value that has ": " in it.
- `FIELD_NOT_ALLOWED`: Remove the field: the front matter takes only format, title, description, minutes and version (a slug line is ignored).
- `FIELD_MISSING`: Add the field that detail names (title is required).
- `FIELD_INVALID`: Give the field that detail names a value that fits its rule in the manifest.

## The calls

- `POST https://learn.angder.app/api/v1/device/code`: 200 `{ deviceCode, userCode, verifyUrl, expiresIn, interval }`. The person's page is
  https://learn.angder.app/approve. Keep `deviceCode` to yourself.
- `POST https://learn.angder.app/api/v1/device/token` with `{ "deviceCode" }`: 200 `{ uploadToken, expiresIn }`, once.
- `POST https://learn.angder.app/api/v1/courses/upload` with `Authorization: Bearer elu_...`: 201 `{ courseId, version, editUrl, notes }`.
