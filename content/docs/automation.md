---
title: Automation
description: Keep a course up to date from a file in your repository, without opening the site for each change.
---

## What you will do

You will keep your course file in a repository. When the file changes, a job sends it to the site. You still review and publish the course yourself. A key can't do that.

The course file in your repository is the one source. Make your changes there, not on the site.

## What you need

- An API key with “Replace drafts”. [Quick start](https://site.invalid/docs#make-a-key) shows how to make one.
- Your course as `my-course.json`, like the one in [Quick start](https://site.invalid/docs#save-a-small-course).
- The script `update-course.mjs` from [API reference](https://site.invalid/docs/api#a-javascript-file), or [the Python file](https://site.invalid/docs/api#a-python-file).
- A private repository. The course file holds the answers of every quiz and exam.

## What one run does

1. The script lists your courses.
2. It looks for the title in your course file. The title must match exactly. If two courses have that title, it stops.
3. If no course has that title, it imports the file as a new draft.
4. If a person edited that course on the site, it stops and changes nothing.
5. If not, it replaces the course. A draft changes at once. A published course gets the file in its private update.
6. You open the course, review it and publish it. Learners see no change before that.

## Two traps

### Put the category in the file

Add `category` inside `course`, next to `title`. Use the name of a category on the site. Capital letters don't matter.

```json
"category": "Programming"
```

A course needs a category before you can publish it. Don't choose it on the site instead:

- Choosing it there counts as an edit. While the course is a draft, the next run stops.
- A file without a category clears the category when it replaces a draft. A published course keeps its own.

### A new title makes a new course

The script finds your course by its title. Change the title in the file, and the next run imports a second course. Rename the course on the site, and the same happens.

## What the script can't see

The script only sees edits that you have not published. After you publish, it can't tell that you edited the course first.

The next run then puts the file in the private update, without those edits. So copy your edits into the file. Read the changes on the review page before you publish.

## Run it with GitHub Actions

Put `my-course.json` and `update-course.mjs` in the top folder of your repository. Save this as `.github/workflows/send-course.yml`. If your default branch is not `main`, change it.

```yaml
name: Send my course

on:
  push:
    branches: [main]
    paths:
      - my-course.json
      - update-course.mjs
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: send-my-course

jobs:
  send:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - name: Send the course file
        run: node update-course.mjs my-course.json
        env:
          ELEARNING_API_KEY: ${{ secrets.ELEARNING_API_KEY }}
```

Then add the key as a secret:

1. In your repository, open Settings, then “Secrets and variables”, then “Actions”.
2. Press “New repository secret”.
3. Type the name `ELEARNING_API_KEY`, paste your key and save.

The workflow runs when you push a change to the course file or the script. To run it by hand, open the Actions tab, choose the workflow and press “Run workflow”.

- `permissions` lets the job read your repository and nothing else.
- `concurrency` makes a second run wait for the first. Two runs at once could import the course twice.
- Only the step that sends the course gets the key.
- Never use the `pull_request_target` event for this. It can give your key to code from a stranger.

For the Python file, use `update_course.py` in `paths`. Use `python3 update_course.py my-course.json` in `run`.

## Several courses

Make one workflow file for each course. Give each one its own `name`, `group`, course file, `paths` and `run` line. Then only a changed course is sent. A change to the script runs all of them.

One run uses about 2 calls. See [the limits](https://site.invalid/docs/api#limits).

## Run it on a schedule

Do this only when something makes a new course file before each run. Replacing a published course opens a private update to review, even with the same file.

Add these lines under `on`:

```yaml
  schedule:
    - cron: "17 20 * * 0"
```

- The times are in UTC by default. 20:17 UTC on Sunday is 03:17 on Monday in Cambodia.
- A run can start late.
- In a public repository, GitHub turns schedules off after 60 days with no activity.

## Other tools

Any tool that runs commands can do this. It needs the course file, the script and a safe place for a secret. Give the key to the script in `ELEARNING_API_KEY`.

## When a run fails

Open the run and read the last lines of its log.

| What you see | What to do |
| --- | --- |
| `Stopped: someone edited this course on the site` | Copy the edits into the file. Then send it once with the replace command of the API reference. It overwrites the site's version. The next run works again |
| `Stopped: this course is archived` | Restore it on the site, then run it again |
| `Two or more courses have this title` | Rename or delete the other course on the site |
| `Set ELEARNING_API_KEY first` | Add the secret with that exact name |
| `400` | Fix the problems the message lists |
| `401` | The key is wrong, expired or revoked. Make a new one |
| `403` | The key has no “Replace drafts”, or you are no longer an author |
| `409 VERSION_CONFLICT` or `409 COURSE_NOT_DRAFT` | The course changed during the run. Run it again |
| `409 COURSE_ARCHIVED` | The course was archived during the run. Restore it on the site, then run it again |
| `409 COURSE_HAS_LEARNERS` | Running again gives the same answer. Make your change on the site, in the editor |
| `429` | Too many calls. Wait, then run it again |
| No answer | Run it again. The script lists first, so it finds a course that was saved |

The replace command is under [Replace a course](https://site.invalid/docs/api#replace-a-course). Read [every error](https://site.invalid/docs/api#errors), [a lost answer](https://site.invalid/docs/api#a-lost-answer) and [a leaked key](https://site.invalid/docs/api#a-leaked-key) there too.

## Change the key in time

A key ends after {{keyDays}} days, as you chose.

- **A {{keyEmailedDays}}-day key:** we email you {{keyEndEmailDays}} days before it ends.
- **A {{keyNotEmailedDays}}-day key:** you get no email.

An email can be late or land in spam, so don't wait for it. Set your own reminder too.

1. Make a new key.
2. Change the `ELEARNING_API_KEY` secret.
3. Run the workflow by hand and check that it passes.
4. Revoke the old key.
