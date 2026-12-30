import * as v from "valibot";

// Email and password values both sides need. Better Auth on the server enforces the password limits
// (server/auth/auth.ts reads these constants); the sign-in, sign-up and reset forms use the schemas for early
// messages only.

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Better Auth's error code when a suspended account signs in (M28): a 403, or `?error=` after Google. */
export const ACCOUNT_SUSPENDED = "ACCOUNT_SUSPENDED";

export const emailSchema = v.pipe(
  v.string(),
  v.trim(),
  v.nonEmpty("Enter your email"),
  v.email("Enter a valid email address"),
);

/** A new password (a new account, a reset). */
export const newPasswordSchema = v.pipe(
  v.string(),
  v.minLength(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`),
  v.maxLength(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters`),
);

/** The current password (sign-in): only present. Its length is the server's business, so an old password still works. */
export const currentPasswordSchema = v.pipe(v.string(), v.nonEmpty("Enter your password"));

export const signInSchema = v.object({ email: emailSchema, password: currentPasswordSchema });
/** Every form that asks for an email to send a link to: sign-up, "Send a new link" and a password reset. */
export const emailFormSchema = v.object({ email: emailSchema });
export const setPasswordSchema = v.object({ newPassword: newPasswordSchema });
