# 0091. Verify the email before the first sign-in

Accepted on 2026-12-30 (the owner set the rules; "agent pick" marks the rest). Replaces the part of
[0006](0006-points-paid-on-email-verification.md) that lets learners study before verifying.

**Changed by [0092](0092-password-chosen-with-the-emailed-link.md):** the emailed link leads to "Choose your password", and
saving it verifies and signs in. A repeated sign-up sends one more link to the same account. The sign-in page has no
"Send a new link". Google's replacement and the cleanup stay as written here.

## Context

An email address belongs to the person who can read its mail. A sign-up nobody verified can't be used, can't stand in the
way of the address's owner, and disappears.

## Decision

**Verify before sign-in**

- `requireEmailVerification` is on. A sign-up makes no session and answers the same for a new and an existing address. The
  page then shows "Check your email" with "Send a new link".
- The right password of an unverified account gets `EMAIL_NOT_VERIFIED` and the same button. A wrong one gets the usual
  answer.
- `/verify-email` is open to visitors: a small form sends a new link and always answers "sent",
  with a "Sign up again" link for every address, because the cleanup may have deleted the sign-up
  (changes [0060](0060-route-guards-for-guest-and-signed-in-pages.md)).
- The emailed link verifies, signs in and leads back to `returnTo`. A finished password reset proves the mailbox too: it
  marks the email verified and runs the same step as the link.
- A session of an unverified user is over (`sessionHasEnded`, `server/auth/session.ts`), on `/rpc` and `/api/auth/*`.
- A sign-up for an address that has an account it can't replace changes nothing. The address gets "You already have an
  account" with links to sign in and to reset the password, within the 5 emails a day of
  [0090](0090-one-front-door.md). That makes three emails ([0085](0085-fewer-emails.md) had two).

**A new sign-up replaces an unverified one**

- The old account is removed and a new one made, so its password, link and reset tokens never work again. The hook is
  Better Auth's `hooks.before` on `/sign-up/email`, after Turnstile. It runs before Better Auth checks the body, so it
  checks the body first: a sign-up that will be refused removes nothing.
- When the address has had its 5 emails today nothing is replaced, and the answer is the same: the last link must work.
- Google does the same for an address Google has verified, and never links the two. The hook is the Google provider's
  `getAccountFields`, which Better Auth 1.7.30 awaits after it has checked Google's answer and before it looks for an
  account (agent pick: a before hook on the callback can't know the address yet). The email limit doesn't apply there,
  because no email is needed (agent pick).

**Unverified accounts are deleted after 24 hours**

- The daily cleanup deletes them, at most 500 a run, one batch each. It runs once a day, so an account can live up to
  about 48 hours.
- Never deleted or replaced: an admin, a suspended account (deleting it would lift the suspension), anyone who was made an
  author (revoked ones too, agent pick) and a course owner. The log has the two counts, never an address.

**One removal** (`removeUnverifiedAccount`, `server/features/accounts`) serves all three. It reuses the account deletion's
statements for the outbox, reset tokens and audit rows. The delete itself asks for a row that is still unverified, else
the whole batch rolls back. The link marks its own account verified by id first (`beforeEmailVerification`), so when both
land at once either the account is verified and stays, or it is gone and the link fails.

## Consequences

- Nobody signed in has an unverified email. The `emailVerified` checks for points, certificates and the leaderboard stay
  as a second line, and so does the replay of 0006.
- Two sign-ups for one address at the same moment, with one email left that day, can leave an account without an email. A
  sign-up the next day or a Google sign-in replaces it.
- Watched videos stay in the browser until the first sign-in, so a link opened in another browser doesn't bring them.
- `getAccountFields` is meant for extra account fields and here only runs the removal: check it when Better Auth is
  upgraded. A test fails if it is no longer called.

## Alternatives

- **Change the password of the unverified account instead of replacing it:** its old links, reset tokens and rows would
  have to be found and undone one by one.
- **Link Google to the unverified account:** its password would then open an account that Google verified.
- **Clean up more often than daily:** another cron for accounts that can't be used and are replaceable at once.
