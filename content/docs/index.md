---
title: Quick start
description: Make an API key, import a small course as a draft, and publish it yourself.
---

## What you will do

You will make an API key. Then you will send a small course to the site with one command. The course arrives as a draft. You review it and publish it yourself.

## What you need

- An author account on this site.
- A terminal: PowerShell on Windows, or bash or zsh on macOS and Linux.
- `curl`. Windows 10 and later, macOS and most Linux systems already have it.

You do not need to know how to code. Follow the steps in order.

## What a key can do

An API key is a long secret password for one job. It lets a script or an AI agent send a course to your drafts. Nobody has to open the site.

- Every key can import a course as a new draft.
- A key with “Replace drafts” can also replace a draft with a new course file.
- That option also lets the key list your courses with their titles, drafts included.
- On a live course, a replace does not change what learners see. It fills the course's private update. You review and publish it yourself.

A key can never publish or delete. It can never edit single lessons. It can never read lessons, questions or answers.

## Key, or no key

You do not always need a key. An AI that can run commands can follow [ai.md](https://site.invalid/ai.md) instead. It shows you a code and a link. You open the link, check the code and press Allow.

Make a key when a script must send courses again and again, without you.

[AI agents](https://site.invalid/docs/ai-agents) helps you choose.

## Make a key

1. Sign in to your author account. You must have signed in within the last {{signInHours}} hours.
2. Open the [API keys page](https://site.invalid/author/api-keys) and press “Create API key”.
3. Type a name, for example the name of your script. It helps you tell your keys apart.
4. Choose how long the key lasts: {{keyDays}} days. A shorter time is safer. We email you before a {{keyEmailedDays}}-day key ends.
5. Turn on “Replace drafts” only if the key must replace a course later.
6. Copy the key at once. It is shown only one time. If you lose it, make a new one.

You can have {{maxKeys}} keys that have not expired.

## Keep the key safe

The key works like your password for this one job. Never put it in a file, a chat or a commit.

Keep it in an environment variable called `ELEARNING_API_KEY`. An environment variable is a name your computer remembers while the terminal window is open.

Run one of these commands. Then paste your key and press Enter.

PowerShell:

```powershell
$env:ELEARNING_API_KEY = Read-Host "Paste your key, then press Enter"
```

bash or zsh:

```bash
printf 'Paste your key, then press Enter: '; read -rs ELEARNING_API_KEY; export ELEARNING_API_KEY; echo
```

To give the key to an AI agent, set the variable first. Start the agent from the same window, so it can read the variable. Then paste this sentence:

```text
Read https://site.invalid/course-format/SKILL.md. Then write my course, check it and import it as a draft. My API key is in the ELEARNING_API_KEY environment variable: never print it and never write it in a file.
```

The agent reads the file, writes the course, checks it and sends it to your drafts. You open the draft and review it.

## Save a small course

Save this text as `my-course.json` in the folder where your terminal is. It has one reading lesson and one quiz, and no pictures. A JSON course needs no zip step.

```json
{
  "course": {
    "format": "course/v1",
    "title": "My first course",
    "summary": "A tiny course sent with an API key.",
    "sections": [
      {
        "title": "Start here",
        "lessons": [
          { "type": "document", "file": "lessons/01-hello.md" },
          {
            "type": "quiz",
            "title": "Check yourself",
            "minutes": 2,
            "questions": [{ "type": "true_false", "prompt": "An API key can publish a course.", "correct": false, "explanation": "Only you can publish." }]
          }
        ]
      }
    ]
  },
  "lessons": {
    "lessons/01-hello.md": "---\nformat: lesson/v1\ntitle: Hello\nminutes: 3\n---\n\n## Welcome\n\nThis is my first lesson.\n"
  }
}
```

## Import the course

Run one command in the same folder.

PowerShell:

```powershell
curl.exe -sS -X POST "https://site.invalid/api/v1/courses/import" -H "Authorization: Bearer $env:ELEARNING_API_KEY" -H "content-type: application/json" --data-binary "@my-course.json"
```

bash or zsh:

```bash
curl -sS -X POST "https://site.invalid/api/v1/courses/import" -H "Authorization: Bearer $ELEARNING_API_KEY" -H "content-type: application/json" --data-binary @my-course.json
```

A good answer has `courseId`, `version`, `updateId`, `editUrl` and `notes`. Every import makes a new draft.

## Review and publish

1. Open `https://site.invalid` followed by the `editUrl` from the answer.
2. Read the course. Choose a category, because a course needs one before you can publish it.
3. Press Publish when you are happy. A key can never do this for you.

## What comes next

- [API reference](https://site.invalid/docs/api): replace a course, keep it up to date with a script, and read every error.
- [Automation](https://site.invalid/docs/automation): send your course file each time it changes.
- [AI agents](https://site.invalid/docs/ai-agents): let an AI make or update your courses.
- [Course format](https://site.invalid/course-format): everything a course file can hold, and its limits.
- [Lesson format](https://site.invalid/lesson-format): how to write a lesson file.
- [ai.md](https://site.invalid/ai.md): let an AI make a course after you press Allow.
