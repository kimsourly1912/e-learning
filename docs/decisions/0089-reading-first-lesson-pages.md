# 0089. Lesson pages put reading first: the list of lessons opens from a bar

Accepted on 2026-12-28 (the owner found lessons hard to read and picked this layout from three).

## Context

On a wide screen a lesson had three columns: the list of lessons, the text and "On this page". The list stood beside the
text all the time and competed with it, the site header and the preview note took more height, and the text was the narrow
part of the page.

## Decision

- **The list of lessons is closed until the learner presses "Lessons"**, at every width. It slides in from the left, as it
  already did on a phone, so there is one behaviour and one list.
- **A 48px lesson bar sticks to the top**: "Lessons 4 of 12", the lesson's title, and arrows to the previous and next
  lesson. The site header scrolls away on these pages.
- **The text is in the middle**, at most 42rem (it was 40rem), with "On this page" on its right from `xl`.
- **An author's preview note is one thin line.**

The button that hid the list, and the state that remembered it, are gone.

## Consequences

- The server's HTML of a public lesson page links the previous and next lesson and the course page, not every lesson.
  The course page and the sitemap still list them.
- A learner's percent done is in the list, so it takes one press to see it.

## Alternatives

- **Two columns:** the list with only the current section open, and "On this page" as a button. The list still stands
  beside the text all the time.
- **The same three columns, tidied up.** The smallest change, and the smallest improvement.
