---
title: AI agents
description: Let an AI make or update your courses, and stay in control of what it saves.
---

## If you are an AI agent

Follow one file. Choose it by what you have.

| What you have | Follow |
| --- | --- |
| No API key | [ai.md](https://site.invalid/ai.md): you show a code and the person presses Allow |
| `ELEARNING_API_KEY` is set | [SKILL.md](https://site.invalid/course-format/SKILL.md): check, import, list and replace with the key |
| You need the details of a call | [API reference](https://site.invalid/docs/api.md) |

Never print a key or a token, and never write one in a file of the project.

## What you will do

You will ask an AI to make a course, or to update one. It saves a draft. You review it and publish it yourself.

## What you need

- An author account on this site.
- An AI app. One that can run commands does the whole job. A chat app can make a file that you import by hand.

## Which way to choose

| Way | Choose it when | What you keep |
| --- | --- | --- |
| Allow | You are there to press a button | Nothing |
| An API key | The AI or a script works without you | A secret key |
| A .zip by hand | Your chat app can't run commands | Nothing |

For a chat app, follow [the steps on Course format](https://site.invalid/course-format#chat-heading).

## The Allow way

Paste this message to your AI. Put your topic in it.

```text
Make a course about <your topic>. Follow https://site.invalid/ai.md
```

1. Your AI shows you a code and a link.
2. Open the link and sign in to your author account.
3. Check that the page shows the same code.
4. Choose “New draft”, or the course to update.
5. Press Allow, then go back to your AI.

The code lasts {{codeMinutes}} minutes. After Allow, your AI gets a token that lasts {{tokenMinutes}} minutes. One token saves one course.

> **Only allow a code your own AI just showed you.** If someone sent you the link, press Deny.

## The key way

First [make a key](https://site.invalid/docs#make-a-key). Then [set it in your terminal](https://site.invalid/docs#keep-the-key-safe) and start your agent from the same window. Quick start has the sentence to paste for a new course.

If your course has pictures, make them ready first: WebP, at most 1,600 pixels wide and under 300 KB. The site removes hidden data, such as a photo's location, but doesn't make them smaller, and readers can download them.

To update a course, the key needs “Replace drafts”. A key can't read your lessons, so the agent needs your course file. Then paste this sentence:

```text
Read https://site.invalid/course-format/SKILL.md. Then update my course from the course file in this folder. Check it first. If someone edited the course on the site, stop and tell me. My API key is in the ELEARNING_API_KEY environment variable: never print it and never write it in a file.
```

A replace writes over the whole course. To update again and again without an AI, see [Automation](https://site.invalid/docs/automation).

## Save it as a skill

If your agent supports skills, you can save [SKILL.md](https://site.invalid/course-format/SKILL.md) as one. Your agent's own documentation says where skills go.

## Stay in control

- Never paste a key in a chat.
- Give a key the shortest life that works, and revoke it when you are done.
- Read the draft before you publish it. Check the lessons, the answers and the links.
- An AI can be wrong, even when it sounds sure.

A key or a token can never publish. Only you can.

## What the site offers to agents

- [llms.txt](https://site.invalid/llms.txt): the list of every file for agents.
- [ai.md](https://site.invalid/ai.md): make or update a course with Allow.
- [SKILL.md](https://site.invalid/course-format/SKILL.md): make or update a course with a key.
- [Quick start in Markdown](https://site.invalid/docs.md): make a key and import a first course.
- [Automation in Markdown](https://site.invalid/docs/automation.md): send a course file when it changes.
- [API reference in Markdown](https://site.invalid/docs/api.md): the calls, limits and errors.
- [This page in Markdown](https://site.invalid/docs/ai-agents.md): which way to choose.
- [Course manifest](https://site.invalid/course-format/v1.json): every field, limit and problem code of a course file.
- [Lesson manifest](https://site.invalid/lesson-format/v1.json): every block of a lesson file.

## When the AI is stuck

| Problem | What to do |
| --- | --- |
| It can't run commands | Ask for a .zip and import it by hand |
| It can't find `ELEARNING_API_KEY` | Set the variable, then start the agent from the same window |
| The code ran out | Ask it for a new code |
| `UPLOAD_TOKEN_INVALID` | Look in your author area first. If the course is not there, start again with a new code |
| `COURSE_FILE_INVALID` | Ask it to fix every problem in the answer and send again |
| `429` | Wait a minute, then ask it to try again |
| It says it sent the course, but you see no draft | Ask for the site's answer and the `editUrl`. No `editUrl` means nothing was saved |
