---
name: lesson-file
description: Write, check and fix lesson files (format lesson/v1) for https://learn.angder.app. Use when asked to write or edit a lesson for this site as a .md file.
---

# Lesson files (lesson/v1)

A lesson is one `.md` file: front matter, then the body in Comark Markdown. The author imports it in the lesson
editor (Import .md) and presses Save. You can't save it yourself: there is no write API for agents.

## Steps

1. Read the manifest: https://learn.angder.app/lesson-format/v1.json (blocks, props, front matter fields, problem codes). An
   example that uses every block: https://learn.angder.app/lesson-format/example.md.
2. Write the file. Start with:

   ```markdown
   ---
   format: lesson/v1
   title: "Your lesson title"
   ---

   ## First section
   ```

   To change an existing lesson, start from the file the author exported (Export .md) and keep its `version` line,
   so a stale copy can't overwrite newer work.
3. Check it, and repeat until `ok` is true:

   ```bash
   curl -sS -X POST https://learn.angder.app/api/lesson-format/v1/check -H 'content-type: text/markdown' --data-binary @my-lesson.md
   ```

   The answer is `{ "ok": false, "problems": [{ "code": "IMAGE_ALT_MISSING", "element": "img" }] }` and so on. Fix
   every problem using the list below, then check again. The check needs no account, stores nothing and allows
   20 calls a minute: fix all problems of one answer before checking again.
4. Give the file to the author to import. Images: tell the author which images to upload in the editor; a file can't
   carry them (a path like `images/a.png` gives `IMAGE_NOT_UPLOADED`).

## Rules

- Front matter: flat `key: value` lines only: `format` and `title` required; `description`, `minutes`,
  `version` optional. `slug` is deprecated: ignored, the site makes the address (leave it out). Any other field is
  refused. Quote values that contain `: `.
- Headings `##` to `####`. Raw HTML is shown as text, never rendered.
- Links: `https://`, `http://`, `mailto:`, `/courses/...` or `#heading-slug` only.
- Code blocks need a language from the manifest's list (`text` for plain code); `mermaid` draws a diagram.
- Every image needs a real description: `![What the image shows](...)`.
- At most 100,000 characters of body.

## Blocks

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

## Problem codes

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
