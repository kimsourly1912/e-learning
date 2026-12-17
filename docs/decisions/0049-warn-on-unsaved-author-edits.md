# 0049. Warn when leaving would lose unsaved author edits

Accepted on 2026-12-17.

## Context

Course authors can edit several forms while moving between Outline, Details and Final exam. Some editors already
compare their current and saved values. The author needs a warning if leaving would discard work.

## Decision

Compare the form's current values with its saved values or the defaults it opened with. Prompt when leaving would
lose a difference. During in-app navigation, offer **Keep editing** and **Discard**. For a full page reload or tab
close, request the browser's built-in confirmation while edits are unsaved.

## Alternatives

Tracking field interactions would also warn after a focus and blur or after the author restored the original value.
Comparing values lets the author leave freely in both cases.

## Consequences

Successful saves establish a new baseline. Failed saves keep the current edit protected. Tab switches that preserve
the draft can proceed. This decision covers when to warn about unsaved input.
