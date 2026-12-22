import { createAuthClient } from "better-auth/vue";

// Better Auth's browser client. Same origin (/api/auth); the session lives in an HttpOnly cookie the page
// can't read. The server decides who is signed in; this only asks it.
export const authClient = createAuthClient();
