import { ORPCError, ValidationError } from "@orpc/server";
import { isAppError } from "#server/utils/errors";
import { logError } from "#server/utils/log";

interface ToClientErrorOptions {
  error: unknown;
  requestId: string;
  path: readonly string[];
}

function internalError(requestId: string) {
  // A 5xx carries only the request id. The cause is in the log under the same id.
  return new ORPCError("INTERNAL", { status: 500, message: "Internal error", data: { requestId } });
}

/**
 * The only place an oRPC error becomes what the client sees. Every error carries data.requestId, the same
 * format server/utils/api-error.ts gives errors made before oRPC runs.
 * - App errors (shared or feature codes) keep their code, status and safe data; 5xx lose details.
 * - oRPC's input validation error becomes VALIDATION_FAILED with the issue paths and messages.
 * - Anything else is logged and becomes INTERNAL with the request id.
 */
export function toClientError(options: ToClientErrorOptions) {
  const { error, requestId, path } = options;
  const where = { requestId, path: path.join(".") };

  if (isAppError(error)) {
    if (error.status >= 500) {
      logError({ message: "app error", error, fields: where });
      return internalError(requestId);
    }
    return new ORPCError(error.code, { status: error.status, message: error.message, data: { ...error.data, requestId } });
  }

  if (error instanceof ORPCError && error.code === "BAD_REQUEST" && error.cause instanceof ValidationError) {
    const issues = error.cause.issues.map((issue) => ({
      path: issue.path?.map((segment) => (typeof segment === "object" ? segment.key : segment)) ?? [],
      message: issue.message,
    }));
    return new ORPCError("VALIDATION_FAILED", { status: 400, message: "Input is not valid", data: { issues, requestId } });
  }

  if (error instanceof ORPCError && error.status < 500) {
    const data = typeof error.data === "object" && error.data !== null ? error.data : {};
    return new ORPCError(error.code, { status: error.status, message: error.message, data: { ...data, requestId } });
  }

  logError({ message: "unhandled error", error, fields: where });
  return internalError(requestId);
}
