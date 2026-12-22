import type { H3Event } from "h3";
import { setResponseHeader, setResponseStatus } from "h3";
import type { ApiResponse } from "./api-response";

interface SendCourseApiResponseOptions {
  event: H3Event;
  response: ApiResponse;
}

/** Writes a plain HTTP API answer to the H3 event. */
export function sendCourseApiResponse(options: SendCourseApiResponseOptions) {
  const { event, response } = options;
  setResponseStatus(event, response.status);
  for (const [name, value] of Object.entries(response.headers)) setResponseHeader(event, name, value);
  return JSON.stringify(response.body);
}
