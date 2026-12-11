// Structured logs for Workers observability. One JSON object per line.
// Never log names, emails, one-time links or request bodies.

export interface LogFields {
  requestId?: string;
  [key: string]: unknown;
}

function errorFields(error: unknown) {
  if (error instanceof Error) return { error: error.message, stack: error.stack };
  return { error: String(error) };
}

export function logInfo(message: string, fields: LogFields = {}) {
  console.log(JSON.stringify({ level: "info", message, ...fields }));
}

export function logError(message: string, error: unknown, fields: LogFields = {}) {
  console.error(JSON.stringify({ level: "error", message, ...fields, ...errorFields(error) }));
}
