# 0048: The reorder board saves the whole outline in one write

Status: accepted (2026-12-17). Replaces the outline's arrow and "Move to section" buttons (M4).

## Decision

- The course editor's Outline tab has a **Reorder** button. It opens a board (`ReorderBoard.vue`) listing every
  section and lesson as a short row. The author drags rows by their handle (SortableJS through `vue-draggable-plus`
  0.6.1), or focuses a handle and presses the up and down arrow keys; a lesson moves past the edge of its section
  into the next one. A live region reads out each keyboard move. Nothing is saved until **Save order**.
- **`section.arrange`** (policy `author`) takes the course version and every live section with every live lesson it
  should hold, in order (at most 200 sections and 500 lessons). The lists must hold exactly the live ids (otherwise
  409 `VERSION_CONFLICT`). One batch: the course version (guarded), every section's order, the version of each
  section whose lessons changed (guarded by the version read), each of those sections' lessons placed (live, same
  course), and one audit event `outline.arrange`. The same order writes nothing.
- A lesson keeps its version when the board moves it, unlike `lesson.move`. The move changes no content, so a tab
  editing the lesson keeps saving, and a document's render tree (keyed by version) stays valid.
- On 409 the board loads the latest course, shows it on the page and on the board, and asks for the moves again.

## Why

- With arrows a lesson moves one place per click, and each click is its own request. In a long course, moving
  something far takes many clicks.
- One write for the whole order cannot half-succeed, unlike a chain of `section.reorder`, `lesson.reorder` and
  `lesson.move` calls.

## Consequences

- A new dependency, `vue-draggable-plus` (SortableJS). It sets inline styles through the DOM, which the CSP allows
  (no `style` attribute in the HTML).
- Sections whose lessons changed move their version on, so a lesson reorder from an older tab gets 409.
- The outline list has no move controls left (no arrows, no "Move to section"): it adds, renames, opens and removes,
  and its rows look the same on a phone. `section.reorder`, `lesson.reorder` and `lesson.move` stay in the API, unused
  by the app.
