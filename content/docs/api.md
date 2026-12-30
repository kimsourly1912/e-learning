---
title: API reference
description: The calls, permissions, limits and errors of the course API, with JavaScript and Python examples.
---

## What you will do

You will check a course file, list your courses, import a new draft and replace one. You can do each call from a terminal, a JavaScript file or a Python file.

## What you need

- An API key from your author account. [Quick start](https://site.invalid/docs) shows how to make one.
- The key in the `ELEARNING_API_KEY` environment variable.
- A course as `my-course.json`, like the one in [Quick start](https://site.invalid/docs#save-a-small-course), or as `my-course.zip`.
- `curl` for the commands, Node 18 or later for the JavaScript file, or Python 3 for the Python file.

The rules of a course file and every problem code are on [Course format](https://site.invalid/course-format). The rules of a lesson file are on [Lesson format](https://site.invalid/lesson-format).

> **Never call this API from a web page.** Every visitor could read your key. The API also sends no CORS headers, so a browser refuses the answer. Call it from your own computer or your own server.

## Base address and key

Every address on this page starts with `https://site.invalid`. Send the key in this header:

```text
Authorization: Bearer el_...
```

The key starts with `el_`. Send it only to `https://site.invalid`. Never put it in an address, a file, a commit, a log or a chat.

## Permissions

| Call | Method and path | Key it needs |
| --- | --- | --- |
| Check a course file | `POST /api/course-format/v1/check` | None |
| List your courses | `GET /api/v1/courses` | A key with “Replace drafts” |
| Import a new draft | `POST /api/v1/courses/import` | Any key |
| Replace a course | `POST /api/v1/courses/replace` | A key with “Replace drafts” |

The two permissions are `course:import`, which every key has, and `course:replace`, which “Replace drafts” adds. The key's owner must still be an author.

A key can never publish or delete. It can never edit single lessons, or read lessons, questions or answers.

## Check a course file

`POST /api/course-format/v1/check`

This call needs no key. It only takes a .zip file, not JSON. It saves nothing and tells you every problem an import would refuse the file for.

| Field | Where | Rule |
| --- | --- | --- |
| The .zip | Body | `content-type: application/zip`, up to {{maxUpload}} |

To make the .zip, put your files in a folder called `my-course`. The file `course.json` must be directly inside it.

PowerShell:

```powershell
cd my-course
tar.exe -a -cf ..\my-course.zip *
cd ..
```

bash or zsh:

```bash
cd my-course
zip -r ../my-course.zip .
cd ..
```

Check the file. Repeat until the answer says `"ok": true`.

PowerShell:

```powershell
curl.exe -sS -X POST "https://site.invalid/api/course-format/v1/check" -H "content-type: application/zip" --data-binary "@my-course.zip"
```

bash or zsh:

```bash
curl -sS -X POST "https://site.invalid/api/course-format/v1/check" -H "content-type: application/zip" --data-binary @my-course.zip
```

The answer is 200, also when the file has problems:

| Field | Meaning |
| --- | --- |
| `ok` | True when an import would accept the file |
| `format` | `course/v1` |
| `course` | Title and counts of what an import would make, or null |
| `problems` | What to fix, each with a code, a file and a message |
| `moreProblems` | How many more problems there are, when the list is cut |
| `ignoredFiles` | Files in the .zip that the course never uses |
| `moreIgnoredFiles` | How many more unused files there are, when the list is cut |

## List your courses

`GET /api/v1/courses`

The key needs “Replace drafts”. The list shows your own courses, newest first, {{coursesPerPage}} at a time. It never shows lessons, questions or answers.

| Field | Where | Rule |
| --- | --- | --- |
| `after` | Address, optional | The `nextAfter` of the page before |

PowerShell:

```powershell
curl.exe -sS "https://site.invalid/api/v1/courses" -H "Authorization: Bearer $env:ELEARNING_API_KEY"
```

bash or zsh:

```bash
curl -sS "https://site.invalid/api/v1/courses" -H "Authorization: Bearer $ELEARNING_API_KEY"
```

The answer is 200 with `courses` and `nextAfter`. When `nextAfter` is not null, call again with `?after=` and that value. Each course has these fields:

| Field | Meaning |
| --- | --- |
| `courseId` | The course's id |
| `title` | The title, from the private update when one is open |
| `status` | `draft`, `published` or `unpublished` |
| `version` | The number to send in a replace |
| `updateId` | The open private update, or null |
| `editedOnSite` | True, false or null, explained below |
| `archived` | True when you archived the course. It takes no replace until you restore it on its page |
| `createdAt` | When the course was made |
| `editUrl` | The page to open the course, a path on this site |

## Import a new draft

`POST /api/v1/courses/import`

Any key can do this. Every import makes a new draft, so do not import the same course twice by mistake.

| Field | Where | Rule |
| --- | --- | --- |
| The course | Body | `application/zip` with the .zip, or `application/json`, up to {{maxUpload}} |

The JSON body has three parts. `course` is what `course.json` would hold. `lessons` holds each lesson file's text by its path. `images` holds a public https link for each picture path. [ai.md](https://site.invalid/ai.md) shows this shape in full. To send a .zip, use `content-type: application/zip` and `--data-binary @my-course.zip`.

**Make your pictures ready first.** Save them as WebP, at most 1,600 pixels wide and under 300 KB. The site removes hidden data, such as the place a phone photo was taken, but doesn't make the pictures of a course file smaller. Readers can download them.

PowerShell:

```powershell
curl.exe -sS -X POST "https://site.invalid/api/v1/courses/import" -H "Authorization: Bearer $env:ELEARNING_API_KEY" -H "content-type: application/json" --data-binary "@my-course.json"
```

bash or zsh:

```bash
curl -sS -X POST "https://site.invalid/api/v1/courses/import" -H "Authorization: Bearer $ELEARNING_API_KEY" -H "content-type: application/json" --data-binary @my-course.json
```

The answer is 201:

| Field | Meaning |
| --- | --- |
| `courseId` | The new course's id |
| `version` | A number that grows each time the course changes |
| `updateId` | Always null for a new draft |
| `editUrl` | The page where you open the draft, a path on this site |
| `notes` | What to look at before you publish |

`notes.publishProblems` lists what still blocks publishing: `CATEGORY_MISSING`, `NO_LESSONS`, `QUIZ_WITHOUT_QUESTIONS` or `EXAM_POOL_TOO_SMALL`. `notes.unmatchedCategory` names a category you do not have. `notes.ignoredFiles` lists unused files.

Keep `courseId`, `version` and `updateId`. The site uses them to be sure nobody else changed the course in between.

## Replace a course

`POST /api/v1/courses/replace`

The key needs “Replace drafts”. The course keeps its id.

| Field | Where | Rule |
| --- | --- | --- |
| `courseId` | Address | The course to replace |
| `expectedVersion` | Address | The `version` from your last answer or from the list |
| `updateId` | Address | The `updateId` from your last answer or the list. Leave it out when it is null |
| The course | Body | `application/zip` or `application/json`, up to {{maxUpload}} |

A draft is replaced as it is. A published or unpublished course gets the file in its private update. Learners see nothing until you review it and publish it. A key can never publish.

In a private update, sections and lessons are matched by title, lessons also by type. Questions are matched by prompt. Matched lessons keep their learners' progress. A renamed lesson counts as removed and added, so its learners lose their progress on it.

Set three variables first. Use the values of your course from the list. Run one line at a time. Press Enter without typing when `updateId` is null.

PowerShell:

```powershell
$env:COURSE_ID = Read-Host "courseId"
$env:VERSION = Read-Host "version"
$env:UPDATE_ID = Read-Host "updateId, or press Enter"
```

bash or zsh:

```bash
printf 'courseId: '; read -r COURSE_ID; export COURSE_ID
printf 'version: '; read -r VERSION; export VERSION
printf 'updateId, or press Enter: '; read -r UPDATE_ID; export UPDATE_ID
```

Then replace the course.

PowerShell:

```powershell
$query = "courseId=$env:COURSE_ID&expectedVersion=$env:VERSION"
if ($env:UPDATE_ID) { $query += "&updateId=$env:UPDATE_ID" }
curl.exe -sS -X POST "https://site.invalid/api/v1/courses/replace?$query" -H "Authorization: Bearer $env:ELEARNING_API_KEY" -H "content-type: application/json" --data-binary "@my-course.json"
```

bash or zsh:

```bash
curl -sS -X POST "https://site.invalid/api/v1/courses/replace?courseId=$COURSE_ID&expectedVersion=$VERSION${UPDATE_ID:+&updateId=$UPDATE_ID}" -H "Authorization: Bearer $ELEARNING_API_KEY" -H "content-type: application/json" --data-binary @my-course.json
```

The answer is 200 with `courseId`, `version`, `updateId` and `notes`. Keep the new `version` and `updateId`. `updateId` is null when the draft itself was replaced.

### When someone edited on the site

A replace deletes what a person changed on the site since the last course file. The list tells you:

| `editedOnSite` | Meaning | What to do |
| --- | --- | --- |
| `true` | A person changed the draft or the update since the last course file | Stop and tell the author |
| `false` | Nobody changed it | Replace with the listed `version` and `updateId` |
| `null` | A published or unpublished course with no open update | Replace. It starts a new private update |

A course file you sent by hand on the site counts as a file, not as an edit. If you keep the `version` of your last save, compare it too. `false` with a version you did not save means another file replaced yours.

After a 409, list your courses again. Then follow this table. Never guess a version.

To run one of these files each time your course file changes, see [Automation](https://site.invalid/docs/automation).

## A JavaScript file

This file lists your courses and finds the one with the same title. It imports the course when there is none, and replaces it when there is one. It stops when a person edited it on the site. Because it finds the course by title, a new title makes a new course.

Save it as `update-course.mjs`:

```js
import { readFile } from "node:fs/promises";

const SITE = "https://site.invalid";
const KEY = process.env.ELEARNING_API_KEY;

if (!KEY) {
  console.error("Set ELEARNING_API_KEY first.");
  process.exit(1);
}

async function call(path, options = {}) {
  const response = await fetch(`${SITE}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${KEY}`, ...options.headers },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return JSON.parse(text);
}

async function findCourses(title) {
  const found = [];
  let query = "";
  do {
    const page = await call(`/api/v1/courses${query}`);
    found.push(...page.courses.filter((course) => course.title === title));
    query = page.nextAfter ? `?after=${page.nextAfter}` : "";
  } while (query);
  return found;
}

const body = (await readFile(process.argv[2] ?? "my-course.json", "utf8")).replace(/^\uFEFF/, "");
const send = { method: "POST", headers: { "content-type": "application/json" }, body };
const found = await findCourses(JSON.parse(body).course.title.trim());
const matches = found.filter((course) => !course.archived);

if (matches.length > 1) {
  console.error("Two or more courses have this title. Rename one on the site.");
  process.exit(1);
}

if (matches.length === 0 && found.length > 0) {
  console.error(`Stopped: this course is archived. Restore it first: ${SITE}${found[0].editUrl}`);
  process.exit(1);
}

if (matches.length === 0) {
  console.log("Imported:", await call("/api/v1/courses/import", send));
} else {
  const [course] = matches;
  if (course.editedOnSite === true) {
    console.error(`Stopped: someone edited this course on the site. Open ${SITE}${course.editUrl}`);
    process.exit(1);
  }
  const query = new URLSearchParams({ courseId: course.courseId, expectedVersion: String(course.version) });
  if (course.updateId) query.set("updateId", course.updateId);
  console.log("Replaced:", await call(`/api/v1/courses/replace?${query}`, send));
}
```

Run it in the folder with `my-course.json`.

PowerShell:

```powershell
node update-course.mjs my-course.json
```

bash or zsh:

```bash
node update-course.mjs my-course.json
```

## A Python file

This file does the same as the JavaScript file, with Python's standard library only. It sends its own `User-Agent`, because Cloudflare may refuse Python's default one.

Save it as `update_course.py`:

```python
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

SITE = "https://site.invalid"
KEY = os.environ.get("ELEARNING_API_KEY")


def call(path, body=None):
    headers = {"Authorization": f"Bearer {KEY}", "User-Agent": "elearning-course-script/1.0"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(SITE + path, data=body, headers=headers)
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        sys.exit(f"{error.code} {error.read().decode('utf-8', 'replace')}")


def find_courses(title):
    found = []
    query = ""
    while True:
        page = call("/api/v1/courses" + query)
        found += [course for course in page["courses"] if course["title"] == title]
        if not page["nextAfter"]:
            return found
        query = "?after=" + page["nextAfter"]


def main():
    if not KEY:
        sys.exit("Set ELEARNING_API_KEY first.")
    path = sys.argv[1] if len(sys.argv) > 1 else "my-course.json"
    with open(path, encoding="utf-8-sig") as file:
        text = file.read()
    body = text.encode("utf-8")
    found = find_courses(json.loads(text)["course"]["title"].strip())
    matches = [course for course in found if not course["archived"]]
    if len(matches) > 1:
        sys.exit("Two or more courses have this title. Rename one on the site.")
    if found and not matches:
        sys.exit(f"Stopped: this course is archived. Restore it first: {SITE}{found[0]['editUrl']}")
    if not matches:
        print("Imported:", call("/api/v1/courses/import", body))
        return
    course = matches[0]
    if course["editedOnSite"] is True:
        sys.exit(f"Stopped: someone edited this course on the site. Open {SITE}{course['editUrl']}")
    query = {"courseId": course["courseId"], "expectedVersion": course["version"]}
    if course["updateId"]:
        query["updateId"] = course["updateId"]
    print("Replaced:", call("/api/v1/courses/replace?" + urllib.parse.urlencode(query), body))


main()
```

Run it in the folder with `my-course.json`.

PowerShell:

```powershell
python update_course.py my-course.json
```

bash or zsh:

```bash
python3 update_course.py my-course.json
```

## Limits

| Limit | Value |
| --- | --- |
| Calls a minute from one connection, list, import and replace | {{apiCallsPerMinute}} |
| Calls a minute from one connection, check | {{checkCallsPerMinute}} |
| Calls per key | {{keyCallsPerHour}}, then the key rests until an hour has passed since its last allowed call |
| Size of a course sent | {{maxUpload}} |
| Courses in one page of the list | {{coursesPerPage}} |
| Key lifetime | {{keyDays}} days, {{keyDefaultDays}} by default |
| Keys that have not expired, per author | {{maxKeys}} |
| Making a key | Needs a sign-in within the last {{signInHours}} hours |

The limits inside a course, such as the number of lessons and picture sizes, are on [Course format](https://site.invalid/course-format#limits-heading).

## Errors

Every error is JSON with `code`, `status`, `message` and `data.requestId`. A 429 has a `retry-after` header with the seconds to wait. Give the `requestId` when you ask for help.

| Code | Status | Meaning | What to do |
| --- | --- | --- | --- |
| `VALIDATION_FAILED` | 400 | The address or the JSON has the wrong shape | Read the message and fix that part |
| `COURSE_FILE_INVALID` | 400 | The course has problems, and nothing was saved | Fix what `data.problems` lists. See [Course format](https://site.invalid/course-format#problems-heading) |
| `API_KEY_INVALID` | 401 | The key is missing, wrong, expired or revoked | Make a new key on the API keys page |
| `FORBIDDEN` | 403 | The key may not do this, or you are no longer an author | Make a key with “Replace drafts”. If you are no longer an author, ask the site owner |
| `COURSE_NOT_FOUND` | 404 | No course of yours has this id | List your courses and use a listed `courseId` |
| `CATEGORY_NOT_FOUND` | 404 | The category was removed while your file was sent | Send again |
| `VERSION_CONFLICT` | 409 | The course changed since your version, or an open `updateId` was left out | List again. See the table under Replace |
| `COURSE_NOT_DRAFT` | 409 | The course left draft while your file was sent | List again and send with the new `version` |
| `COURSE_ARCHIVED` | 409 | The author archived this course, so it is read-only | Restore it on its page, then list again |
| `COURSE_HAS_LEARNERS` | 409 | Learners have used this draft, so it cannot be replaced | Tell the author |
| `LENGTH_REQUIRED` | 411 | The request has a body but no valid `Content-Length` | Send the file with its length, not as a stream. `curl --data-binary @file` does |
| `PAYLOAD_TOO_LARGE` | 413 | The course is over {{maxUpload}} | Make it smaller, for example smaller pictures |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | The `content-type` is not allowed | Send `application/zip` or `application/json` |
| `RATE_LIMITED` | 429 | Too many calls | Wait the seconds in `retry-after` |
| `INTERNAL` | 500 | Something broke on the site | Wait and send again. A save may have happened, so list first |
| `UNAVAILABLE` | 503 | A part of the site is not ready | Wait and try again later |

A 403 with a web page instead of JSON comes from Cloudflare, not from this API. Send your own `User-Agent`.

## A lost answer

An import may have been saved even when you got no answer. List your courses and look for the title before you send it again. If the key cannot list, look in the author area.

A replace may also have been saved. List your courses and check the `version` of the course before you send again.

## A leaked key

Open the [API keys page](https://site.invalid/author/api-keys) and press “Revoke” next to the key. It stops working at once. Then make a new one.

At most, someone with the key could have made new drafts. With “Replace drafts”, they could also have seen the titles of all your courses. They could have overwritten your drafts or filled a live course's private update. They cannot publish or delete. Learners see nothing until you publish.
