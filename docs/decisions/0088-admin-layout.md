# 0088. The admin area is one centred block, with a menu button on a small screen

Accepted on 2026-12-28 (the owner asked for a tighter, centred admin layout and no scrolling tabs; the details are the
agent's pick). Changes the menus in [0084](0084-menus-by-role.md).

## Context

The menu was a grey column in the middle of a wide screen, pages had different widths, a form beside the authors list made
the table wrap, and below 1024px the eight pages were tabs that scrolled out of sight.

## Decision

- **The menu and the page share the site's 1200px container**, so they sit together in the middle and the header doesn't
  move between the site and the admin area. The menu has icons and no box of its own.
- **Every admin page fills the space beside the menu.** One account and one request use two columns.
- **Below 1024px a button names the current page and opens the whole menu.** It is the same component, so there is one list.
- **Tighter pages:** a smaller title (`AuthorPageHeader compact`), smaller gaps and lower table rows.
- **Make an author is a button that opens a dialog**, not a form beside the list.

## Alternatives

- **The whole window's width with the menu on the left edge.** Tried and dropped: on a 2560px screen the page sat far to
  the left with more than half the window empty.
