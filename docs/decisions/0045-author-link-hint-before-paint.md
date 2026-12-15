# 0045: The author's header link, with a hint before paint

Status: accepted (2026-12-15, asked by the owner). Extends [0043](0043-signed-in-hint-before-paint.md).

## Decision

- The header links the author's account to the author area on every page, in place of My learning. The signed-in
  summary (`me.summary`) says whether the account is the author's (`isAuthor`, from the session).
- Like the signed-in hint, the browser keeps the last answer in localStorage (`auth:author`) and the head script puts
  the `is-author` class on `<html>` before paint. Until the summary answers, the header renders both links, marked
  `author-only` and `learner-only`, and `main.css` hides the one the class rules out. The answer rewrites the hint; a
  sign-out clears it.

## Why

- The author had no link to the author area from learner pages, and the summary arrives after the page loads, so the
  link swapped from My learning to Author area on every load.

## Consequences

- `isAuthor` only picks a link; every author call is still checked on the server.
- The first page after the author signs in in a browser has no hint yet and swaps once.
