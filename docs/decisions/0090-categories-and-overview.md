# 0090. Categories are cards sorted in a dialog, and the Overview lists work, not boxes

Accepted on 2026-12-30 (the owner asked for both redesigns and approved the plan).

## Context

The order of categories was a number typed by hand, the slug was always in the way, and the form to add one sat under the
list. On the Overview a "0" took as much room as real work, and the site's numbers led nowhere.

## Decision

- **Categories are cards**, 3 or 4 in a row. **Sort** opens a dialog: drag a row, or use the arrow keys on its handle, then
  Save order. `category.reorder` takes the whole list with every version, in one statement. One stale version or a missing
  category refuses it all (409), and the dialog shows the latest list.
- **Add and edit share a dialog.** The address follows a new category's name; an existing one changes only by hand.
- **Course counts come from `admin.category.list`, for the admin only.** They take in drafts and open updates, because
  those stop a delete too, and `category.list` is open to every account.
- **The Overview** lists only what waits, links each number to its page, and shows the 5 newest audit events.
- **Reset filters** (`ResetFilters`) is on every admin list while something is filtered. It clears the address in one step.
- **Reports are two tabs**, Courses and Nicknames (`?tab=nicknames`), with how many wait on each. A decision reads the
  counts again, so the tabs and the menu agree. A card shows 3 notes until asked for the rest.
- **Accounts are filtered by tabs with counts**, not a select. A phone shows the account and its status only.
- **Courses are cards**, without pictures, under status tabs with counts. A button switches to a compact list; the choice
  stays in the browser, not in the address. The counts come with `admin.course.list` and follow the search. Take down is
  in the row's menu; Restore keeps its own button.
- **The author's courses are the same kind of cards**, under a tab for each status that has courses. Learner counts come from
  `stats.overview` after the list, and the cards do without them if that fails. A search shows from 7 courses.
- **The audit log is a box per day**, each row time, action, then person. One person's repeats of an action within 10
  minutes are one row that opens to every time. Only serious actions (delete, take down, suspend, revoke) are in colour.
- **An empty admin list is `ListEmpty`:** it says why it is empty and offers the way out (reset, or the first page).

## Alternatives

- **Dragging in the page, saved at each move** (built first): the owner preferred cards, which are poor to drag.
- **Trends such as "+3 this week":** the server has only totals today.
