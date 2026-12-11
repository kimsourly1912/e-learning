# 0025: A heartbeat is credited real time with a compare-and-set on the last beat

Status: accepted (2026-12-11, M8).

## Context

The plan (M8) says a heartbeat credits "at most the real time since the last beat", keeps the highest position,
and completes the lesson at 90% with 5 points in the same batch. The client reports the player's position; it
can lie, skip ahead, play at 2x, or send beats from two tabs at once. The owner decided (Dec 11) the allowance:
up to 2x real time plus a margin.

## Decision

- **Credit rule** (`creditBeat` in `server/features/progress/progress.rules.ts`): the stored position may move
  forward by at most `floor(elapsed seconds x 2) + 5`, where elapsed is the time since the last accepted beat (0 for
  the first beat, which credits only the 5 s margin), and never past the lesson's duration. The stored position never goes back.
  The lesson completes when the stored position reaches 90% of the duration (`pos * 10 >= dur * 9`).
- **The margin counts once per lesson, not once per beat** (M8 review). The position is also capped at
  `floor(seconds since the lesson's first beat x 2) + 5`, where the first beat is the row's `created_at` (a video
  lesson's row is made by its first beat, or by a carryover that is already done). Without this cap, beats sent
  every 200 ms would each add the 5 s margin: a 10-minute video was done after about 21 s of real time.
- **Two tabs can't add up.** The update is a compare-and-set on `last_beat_at` (`last_beat_at is ?`, which also
  matches null). A completing beat also needs `completed_at is null`. The statement must change one row
  (`expectRows: 1`); if another beat got there first, the whole batch, points included, rolls back and the
  client gets 409 `PROGRESS_CHANGED`. The player simply sends its next beat.
- **One batch per beat:** course activity (start or last lesson), the lesson row, and on completion the point award.
  The ledger's unique key `(user_id, reason, item_key)` is a second guard against double pay.

## Alternatives

- **Trust the reported position.** One request could complete every lesson. Rejected.
- **Credit exactly 1x real time.** Fails learners who watch at 1.5x or 2x; the owner chose 2x.
- **Add the elapsed time to a counter instead of a position.** Two tabs would each add their time. The
  compare-and-set on one row needs no counter.

## Consequences

- A learner skipping ahead must wait in real time (about half the video at 2x) before the lesson completes, however
  often the player sends beats.
- A refused beat costs at most one beat interval (20 s) of credit; the next beat makes it up.
