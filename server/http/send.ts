import type { H3Event } from "h3";
import { setResponseHeader, setResponseStatus } from "h3";
import type { CourseApiResponse } from "./course-api";

/** Writes a course API answer to the H3 event. */
export function sendCourseApiResponse(event: H3Event, response: CourseApiResponse) {
  setResponseStatus(event, response.status);
  for (const [name, value] of Object.entries(response.headers)) setResponseHeader(event, name, value);
  return JSON.stringify(response.body);
}
