import type { H3Event } from "h3";
import { setResponseHeader, setResponseStatus } from "h3";
import { apiErrorBody } from "./api-error";
import type { ApiErrorOptions } from "./api-error";

interface SendApiErrorOptions extends ApiErrorOptions {
  event: H3Event;
}

/** Ends a request with an API error. Return its result from a handler or middleware. */
export function sendApiError(input: SendApiErrorOptions) {
  const { event, ...options } = input;
  setResponseStatus(event, options.status);
  setResponseHeader(event, "content-type", "application/json");
  return JSON.stringify(apiErrorBody({ ...options, path: event.path, requestId: event.context.requestId }));
}
