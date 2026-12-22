import { isValiError } from "valibot";

// Structured logs for Workers observability. One JSON object per line.
// Never log names, emails, one-time links or request bodies.

export interface LogFields {
  requestId?: string;
  [key: string]: unknown;
}

/**
 * An error's message, safe to log or store (job_runs.last_error, outbox_messages.last_error).
 * A Valibot error's message quotes the value it rejected ("Invalid email: Received \"x@\""), which may be an
 * email or a one-time link, so only the failing field paths are kept: "VALIDATION_FAILED at to, subject".
 */
export function safeErrorMessage(error: unknown) {
  if (isValiError(error)) {
    const paths = error.issues.map((issue) => issue.path?.map((item) => String(item.key)).join(".") || "(root)");
    return `VALIDATION_FAILED at ${[...new Set(paths)].join(", ")}`;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function errorFields(error: unknown) {
  // A Valibot error's stack starts with its message, which quotes the value: leave the stack out too.
  if (isValiError(error)) return { error: safeErrorMessage(error) };
  if (error instanceof Error) return { error: error.message, stack: error.stack };
  return { error: String(error) };
}

interface LogInfoOptions {
  message: string;
  fields?: LogFields;
}

export function logInfo(options: LogInfoOptions) {
  const { message, fields = {} } = options;
  console.log(JSON.stringify({ level: "info", message, ...fields }));
}

interface LogErrorOptions {
  message: string;
  error: unknown;
  fields?: LogFields;
}

export function logError(options: LogErrorOptions) {
  const { message, error, fields = {} } = options;
  console.error(JSON.stringify({ level: "error", message, ...fields, ...errorFields(error) }));
}
