import { defineEventHandler, setResponseHeader } from "h3";
import { newId } from "#server/utils/ids";

// A fresh id for every request, sent back as x-request-id and carried by 5xx errors and logs.
// An id sent by the client is ignored, so nobody can plant text in our logs.
export default defineEventHandler((event) => {
  const requestId = newId();
  event.context.requestId = requestId;
  setResponseHeader(event, "x-request-id", requestId);
});
