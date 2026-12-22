# 0063: One card for a new picture, a width in percent, no description field

Status: accepted (2026-12-21, owner's choice).

## Context

The owner found the image box of [0061](0061-pictures-from-a-file-or-a-link.md) hard to use: a bar with a popover under
it, a refused save for a missing description, an error for a photo just over 2 MB, a text toolbar on a selected picture,
hard selection outlines, and no way to size a picture.

## Decision

- **One card** in the text holds the tabs (Upload, Link, Pexels), takes dropped and pasted files, and shows its own
  errors. "Try again" shows only when the same picture could work. Replace shows the same picker in a popover.
- **No description field.** The description is the photo's own or the file's name in words, else "Image". A save fills in
  one that is missing or can't be saved (`normalize-document.ts`). The server and the public format still require one.
- **Width:** an image may carry `{width="60"}`, a whole percentage of the text's width from 20 to 100. Side handles, arrow
  keys and a double click (original size) set it. Percent, not pixels, so it fits a phone.
- **The parser reads only that attribute, only right after an image** (`image-width` in `shared/documents/markdown.ts`).
  Comark's own attribute rule stays off: it would read `{.class}` and `style` too. The allowlist checks the value, and
  `LessonImage` checks it again.
- **A file over 2 MB is made smaller in the browser** (`shrink-image.ts`). The server's limit doesn't change.
- **The selected block's ring** is Nuxt UI's own soft focus ring, on every block (`selected.ts`).
- **The bubble toolbar** shows for selected text only.

## Consequences

- A file name says less to a screen reader than a real description, and an author can't write a better one in the editor;
  only a lesson file (.md) can carry one.
- `width` joins lesson/v1 as an optional prop, which [0052](0052-public-lesson-format-v1.md) allows.
- A picture from a link over 2 MB is still refused: the server reads it, and doesn't resize.
- An animated WebP over 2 MB loses its animation when it is made smaller.
- Added by [0076](0076-pictures-made-small-in-the-browser.md): every picture is made small, not only one over 2 MB, and the page keeps its place while it loads.
