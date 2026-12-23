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
   carry them (a path like `images/a.png` gives `IMAGE_NOT_UPLOADED`). A course file can: see Whole courses.

## Rules

- Front matter: flat `key: value` lines only: `format` and `title` required; `description`, `minutes`,
  `version` optional. `slug` is deprecated: ignored, the site makes the address (leave it out). Any other field is
  refused. Quote values that contain `: `.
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

## Whole courses (course/v1)

To write a whole course, make a course file: a .zip of one folder with `course.json`, `lessons/` and
`images/`. The author imports it on the Courses page (Import course); every import makes a new draft.

1. Read the course manifest: https://learn.angder.app/course-format/v1.json (layout, fields, limits, problem codes) and the
   JSON Schema: https://learn.angder.app/course-format/course.schema.json. An example folder that passes the check:
   https://learn.angder.app/course-format/example/course.json (with lessons/01-what-is-sql.md, lessons/02-where.md,
   images/cover.png and images/users-table.png).
2. Write `course.json` (sections in order; document, video and quiz lessons; exam questions per section)
   and one lesson file per document lesson. In a course file a lesson file needs `minutes`, and may show an image of
   the course file by a path relative to itself: `![What it shows](../images/a.png)`.
3. Zip the folder and check it, until `ok` is true:

   ```bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST https://learn.angder.app/api/course-format/v1/check -H 'content-type: application/zip' --data-binary @my-course.zip
   ```

   Each problem has a `message` naming the file and the place (section, lesson and question by number and title).
   The check allows 5 calls a minute: fix every problem of one answer first.
4. Give the .zip to the author to import, or import it yourself with the author's API key:
   https://learn.angder.app/course-format/SKILL.md.

Limits: 50 sections, 200 lessons, 1,000 questions (100 per quiz), 100 images of up to 2 MB (12,000 pixels on a side and 50 million in all), a 10 MB zip.

Save pictures as WebP, at most 1,600 pixels wide and under 300 KB: the site removes hidden data such as a photo's location but doesn't make them smaller, and readers can download them.

Course problem codes:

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
