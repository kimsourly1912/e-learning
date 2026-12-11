import { ORPCError } from "@orpc/client";
import { StandardRPCJsonSerializer, StandardRPCSerializer } from "@orpc/client/standard";

// One error format for every API error, wherever it starts: { code, status, message, data: { requestId } }.
// oRPC errors use it (server/orpc/errors.ts), and so do errors made before oRPC runs: the origin check,
// the rate limits and unknown RPC paths. On /rpc/* the body is wrapped the way oRPC's RPC protocol sends
// errors, so the app's oRPC client reads the code and request id like any other error.

const rpcSerializer = new StandardRPCSerializer(new StandardRPCJsonSerializer());

export interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  /** Extra safe fields. requestId is always added. */
  data?: Record<string, unknown>;
}

/** The error as JSON, for the given path. */
export function apiErrorBody(options: ApiErrorOptions & { path: string; requestId: string }) {
  const { status, code, message, data, path, requestId } = options;
  const error = { code, status, message, data: { ...data, requestId } };
  if (!path.startsWith("/rpc/")) return error;
  return rpcSerializer.serialize(new ORPCError(code, { status, message, data: error.data }).toJSON());
}
