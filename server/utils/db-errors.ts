// Recognizing database constraint errors. D1, libsql and drizzle word and wrap them differently, so
// look through the cause chain for SQLite's own text.

function messages(error: unknown) {
  const found: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
    found.push(current.message);
    current = current.cause;
  }
  return found;
}

interface IsUniqueViolationOptions {
  error: unknown;
  indexName: string;
}

/**
 * True if the error is a unique constraint failure on `indexName`. SQLite names an expression index
 * ("UNIQUE constraint failed: index 'profiles_nickname_unique'") but a plain column index by its columns
 * ("UNIQUE constraint failed: categories.slug"), so pass whichever SQLite will print.
 * Used to turn a lost race into a clear 409 instead of a 500.
 */
export function isUniqueViolation(options: IsUniqueViolationOptions) {
  const { error, indexName } = options;
  return messages(error).some((message) => message.includes("UNIQUE constraint failed") && message.includes(indexName));
}

/**
 * True if the error is a foreign key failure (SQLite: "FOREIGN KEY constraint failed"). SQLite doesn't say which
 * key, so callers use it only where one kind of key can fail, such as a `restrict` key blocking a delete.
 */
export function isForeignKeyViolation(error: unknown) {
  return messages(error).some((message) => message.includes("FOREIGN KEY constraint failed"));
}

interface IsTriggerAbortOptions {
  error: unknown;
  message: string;
}

/** True if a trigger's `RAISE(ABORT, '<message>')` stopped the statement (for example `CERTIFICATE_NAME_LOCKED`). */
export function isTriggerAbort(options: IsTriggerAbortOptions) {
  const { error, message } = options;
  return messages(error).some((text) => text.includes(message));
}
