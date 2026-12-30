# 0092. A new account's password is chosen with the emailed link

Accepted on 2026-12-30 (the owner set the rules; "agent pick" marks the rest). Replaces the
parts of [0091](0091-verify-before-sign-in.md) about the emailed link and a repeated sign-up.

## Context

An account belongs to the person who can read its mail, so that person is the one who chooses its password.

## Decision

- **Sign-up asks for the email only.** A `hooks.before` gives the new account a random password nobody sees, whatever the
  request sent.
- **The emailed link opens "Choose your password"** (`/verify-email?token=...`). Opening it changes nothing. Saving the
  password verifies the email, runs `afterEmailVerification`, signs in and goes back to `returnTo`.
- **The link is a password reset token that lives 24 hours.** Better Auth 1.7.30's `/reset-password` takes any unexpired
  `reset-password:<token>` row, so `chooseLinkSteps` writes one in the batch that counts and queues the email. At 5 emails a
  day none of it is written, and the last link still works. A password reset link stays at 1 hour.
- **A saved password is the account's only one.** Every session and every open password link of the account ends, reset links
  too. The first save leaves the password as the only login (agent pick); Google can be linked after it.
- **Signing in is a `hooks.after` on `/reset-password`,** only for a save that has just verified an account with a "choose"
  token (its prefix). It makes the session through `beforeSession`, so a suspended account gets none. A plain reset still
  signs nobody in.
- **Better Auth's `/verify-email` is off:** nothing needs it. The address leads to the page that sends a new link.
- **A sign-up for an unverified address sends one more link to the same account.** Google's replacement and the daily cleanup stay.
- **A new link starts the account's 24 hours again** (`created_at`, agent pick): else the cleanup could delete the account
  while its newest link still works. The same statement refuses a verified account and an admin's.
- **The sign-in page has no "Send a new link"** (agent pick): nobody knows the password of an unverified account.
  "Forgot password" finishes such an account too.

## Consequences

- A link emailed before the deploy leads to the page that sends a new one.
- `created_at` of an unverified account is the time of its newest link.
- Better Auth still signs a verification token at each sign-up. It is never sent, and no endpoint accepts it.
- Check three things when Better Auth is upgraded: that `/reset-password` accepts our row, that `onPasswordReset` and
  `hooks.after` get the same request object, and that `disabledPaths` still covers `/verify-email`. Tests fail if not.

## Alternatives

- **Our own endpoint that saves the password:** a second copy of the token, hashing and session steps the library has.
- **Better Auth's verify link, then a page that asks for a password:** opening the link would already sign in.
- **A magic link plugin:** the same, and the account would have no password.
