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

/**
 * True if the error is a unique constraint failure on `indexName` (SQLite: "UNIQUE constraint failed:
 * index 'profiles_nickname_unique'"). Used to turn a lost race into a clear 409 instead of a 500.
 */
export function isUniqueViolation(error: unknown, indexName: string) {
  return messages(error).some((message) => message.includes("UNIQUE constraint failed") && message.includes(indexName));
}
