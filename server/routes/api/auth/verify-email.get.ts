import { defineEventHandler, sendRedirect } from "h3";

// Better Auth's endpoint at this address is off (decision 0092, server/auth/auth.ts). It leads to the page that sends a new
// link.
export default defineEventHandler((event) => sendRedirect(event, "/verify-email?error=INVALID_TOKEN"));
