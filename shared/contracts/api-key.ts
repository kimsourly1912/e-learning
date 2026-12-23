import * as v from "valibot";
import { API_KEY_EXPIRY_DAYS, API_KEY_NAME_MAX, API_KEY_SCOPES } from "#shared/api-keys";
import { contractBase } from "./base";

// API keys for course import (M22, decision 0058). The author only. A key is answered in full once, by create; list
// never returns it or its hash.

export const apiKeyScopeSchema = v.picklist(API_KEY_SCOPES);

export const apiKeyCreateInputSchema = v.strictObject({
  name: v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty("Give the key a name"),
    v.maxLength(API_KEY_NAME_MAX, `Use at most ${API_KEY_NAME_MAX} characters`),
  ),
  /** 7, 30 or 90 days. */
  expiresInDays: v.picklist(API_KEY_EXPIRY_DAYS, "Choose 7, 30 or 90 days"),
  /** course:import is always added; course:replace only when listed. */
  scopes: v.optional(v.pipe(v.array(apiKeyScopeSchema), v.maxLength(API_KEY_SCOPES.length)), []),
});

/** Better Auth's key ids are random strings, not UUIDs. */
export const apiKeyRevokeInputSchema = v.strictObject({ id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)) });

export const apiKeyViewSchema = v.object({
  id: v.string(),
  name: v.string(),
  /** The key's first characters ("el_" and a few letters), to tell keys apart. */
  start: v.nullable(v.string()),
  scopes: v.array(apiKeyScopeSchema),
  /** UTC milliseconds. */
  createdAt: v.number(),
  expiresAt: v.number(),
  /** The last call the key was allowed, or null if never used. */
  lastUsedAt: v.nullable(v.number()),
});

export const apiKeyCreatedSchema = v.object({
  ...apiKeyViewSchema.entries,
  /** The full key. Shown once; the site keeps only its hash. */
  key: v.string(),
});

export type ApiKeyCreateInput = v.InferOutput<typeof apiKeyCreateInputSchema>;
export type ApiKeyRevokeInput = v.InferOutput<typeof apiKeyRevokeInputSchema>;
export type ApiKeyView = v.InferOutput<typeof apiKeyViewSchema>;
export type ApiKeyCreated = v.InferOutput<typeof apiKeyCreatedSchema>;

export const apiKeyContract = {
  /** The author's keys, oldest first, expired ones included until they are deleted. Never the key or its hash. */
  list: contractBase.meta({ policy: "apiKey.list" }).output(v.array(apiKeyViewSchema)),
  /**
   * A new key, answered in full once. 403 REAUTH_REQUIRED when the session signed in more than 24 hours ago; 409
   * API_KEY_LIMIT with 5 unexpired keys already.
   */
  create: contractBase.meta({ policy: "apiKey.create" }).input(apiKeyCreateInputSchema).output(apiKeyCreatedSchema),
  /** Deletes one of the author's keys at once. 404 API_KEY_NOT_FOUND for another user's or a deleted key. */
  revoke: contractBase.meta({ policy: "apiKey.revoke" }).input(apiKeyRevokeInputSchema).output(v.object({ ok: v.literal(true) })),
};
