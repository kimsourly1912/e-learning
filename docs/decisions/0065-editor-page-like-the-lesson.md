# 0065: The editor page looks like the lesson, with tools where you point

Status: accepted (2026-12-22, owner's choice). M25, after the blocks of [0064](0064-editor-blocks-drawn-as-learners-see-them.md).

## Context

The blocks are drawn as learners see them (M24), but the page around them still reads as a form field: a border, a
toolbar that scrolls away on a long lesson, no way to add a block beside a line, and no way to change a block's kind
without typing it again. A video shows a grey box, so an author can't see which one it is. An image's `title` is stored
and never drawn.

## Decision

- **The toolbar is a floating pill at the bottom.** It never scrolls away. No box around the text; the lesson's typography.
- **A + button beside the grip** opens the block menu at that line.
- **Turn into**, in the grip's menu, changes a block's kind (`turn-into.ts`). Its targets are the catalog's text, list and
  callout blocks, so a new callout joins by itself.
  - It never loses words. A callout or a quote into another keeps its content; text or a list into one is wrapped; a list
    into Text gives a paragraph per item, nested items too; a soft line break
    becomes a space in a heading, as Markdown already shows it.
  - It is refused, and changes nothing, where the schema or Markdown can't hold the result: in a table cell, on the first
    line of a list item, for a heading, quote or callout anywhere in a list item (Markdown doesn't always read one back
    there), for a task with two paragraphs, for more than one line into a heading
    (a hard line break included), and on every block that isn't text, a
    list, a quote or a callout.
  - A new list next to a list of its kind joins it: Markdown reads the two as one.
- **A pasted video link becomes a video block** (`paste-video.ts`) when a YouTube or Vimeo address is pasted alone on an
  empty top-level line. Undo gives the pasted text back. Only a full address counts: `parseVideoLink` also takes a bare
  id, and an ordinary 11-letter word looks like one.
- **The image's title is its caption**, under the picture and no wider than it, on the lesson page and in the editor. An
  image sits in a paragraph, so the caption is a `span`, not a `figure`. The `title` attribute goes, or it is read twice.
- **The caption can be edited** under the picture: one line, at most 300 characters. A Pexels photo starts with its
  credit (owner, Dec 22).
- **The course outline opens the lesson editor with a full page load** (owner, Dec 22), because a page keeps the CSP it
  was loaded with. Unsaved course edits are asked about by the browser's own leave prompt.
- **More than one line into a heading stays refused** (owner, Dec 22): joining lines would change the text.
- **YouTube thumbnails in the editor.** The CSP of `/author/courses/<course id>/lessons/<lesson id>` adds `i.ytimg.com` to
  `img-src`: no frames, no scripts, no other page.

## Alternatives

- **The toolbar on top**, sticky: it covers the text being read, and it looks like a form.
- **A Notion-style side menu only:** the toolbar's blocks and undo would be out of sight for a new author.
- **A new caption field in lesson/v1:** the format has `title` already, so files and agents need nothing new.

## Consequences

- lesson/v1, the render tree and the database don't change.
- Titles already stored now show. A Pexels photo's title is its credit, so the credit shows under the photo.
- A start time in a pasted link (`?t=42`) is dropped: a video block has none.
- Reaching the editor without a page load (the browser's Back button) leaves thumbnails blocked, so a thumbnail that
  fails to load shows the play box.
