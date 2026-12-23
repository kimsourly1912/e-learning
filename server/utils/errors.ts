// Shared error codes. Features add their own codes in <feature>.errors.ts with the same factory.
// Services throw these; only the oRPC layer (server/orpc) turns a code into an HTTP status.
// Made with a factory function, not a class (project rule).

export const SHARED_ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  EMAIL_NOT_VERIFIED: 403,
  /** The session signed in more than 24 hours ago: sign in again, then retry. */
  REAUTH_REQUIRED: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  INVALID_STATE: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  /** A required platform piece (for example an auth rate limiter) is missing, so the request is refused. */
  UNAVAILABLE: 503,
} as const;

export type SharedErrorCode = keyof typeof SHARED_ERROR_STATUS;

export interface AppErrorOptions {
  code: string;
  /** HTTP status. Shared codes have a fixed one; feature codes must give theirs. */
  status: number;
  message?: string;
  /** Safe details for the client (ids, versions). Never sent for a 5xx. */
  data?: Record<string, unknown>;
  cause?: unknown;
}

export type AppError = Error & {
  readonly isAppError: true;
  readonly code: string;
  readonly status: number;
  readonly data?: Record<string, unknown>;
};

/** Makes an error with a code and status. Feature error files call this. */
export function appError(options: AppErrorOptions): AppError {
  const { code, status, message, data, cause } = options;
  const error = new Error(message ?? code, { cause });
  return Object.assign(error, { isAppError: true as const, code, status, data });
}

export interface SharedErrorOptions {
  code: SharedErrorCode;
  message?: string;
  data?: Record<string, unknown>;
  cause?: unknown;
}

/** Makes one of the shared errors, for example `sharedError({ code: "VERSION_CONFLICT" })`. */
export function sharedError(input: SharedErrorOptions) {
  const { code, ...options } = input;
  return appError({ code, ...options, status: SHARED_ERROR_STATUS[code] });
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof Error && (value as Partial<AppError>).isAppError === true;
}
