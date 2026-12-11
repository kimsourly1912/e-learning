import type { H3Event } from "h3";

/**
 * Who is calling, as the server knows it. Never built from anything the client sends about itself.
 * M3 reads the Better Auth session here; until then every caller is a visitor.
 */
export type Actor =
  | { kind: "visitor" }
  | { kind: "user"; userId: string; emailVerified: boolean; isAuthor: boolean };

export const VISITOR: Actor = { kind: "visitor" };

export async function getActor(_event: H3Event): Promise<Actor> {
  return VISITOR;
}
