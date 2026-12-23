import { isUniqueViolation } from "#server/utils/db-errors";
import { publicNameNotAllowedError, publicNameReservedError, publicNameTakenError } from "./authors.errors";
import { isPublicNameKeyTaken } from "./authors.repository";
import type { UserOptions } from "./authors.repository";
import { publicNameKey, publicNameProblem } from "./authors.rules";

// The one check of an author's public name (M28, decision 0078), asked wherever one is set: a request, its approval, the
// admin's grant and the author's own change.

/** The name with its key, or the refusal: a reserved or banned word, or another author's name. */
export async function requirePublicName(options: UserOptions & { publicName: string }) {
  const { db, userId, publicName } = options;
  const problem = publicNameProblem(publicName);
  if (problem === "reserved") throw publicNameReservedError();
  if (problem === "not_allowed") throw publicNameNotAllowedError();
  const key = publicNameKey(publicName);
  if (await isPublicNameKeyTaken({ db, userId, publicNameKey: key })) throw publicNameTakenError();
  return { publicName, publicNameKey: key };
}

/** True when a batch failed because another author took the name after requirePublicName. */
export function isPublicNameTaken(error: unknown) {
  return isUniqueViolation({ error, indexName: "author_profiles.public_name_key" });
}
