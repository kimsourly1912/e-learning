import type { AdminApplicationItem, AdminApplicationView } from "#shared/contracts/admin";
import type { AuthorProfileView, MyApplication } from "#shared/contracts/author";
import type { ApplicationRow } from "./authors.repository";
import { nextPublicNameChangeAt } from "./authors.rules";

// What leaves the server. Listed fields only: no user ids and no emails, not even to the admin, and never who decided.

export function toMyApplication(row: ApplicationRow): MyApplication {
  return {
    id: row.id,
    status: row.status,
    publicName: row.publicName,
    teaches: row.teaches,
    sampleUrl: row.sampleUrl,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    decisionReason: row.decisionReason,
    version: row.version,
  };
}

export function toAdminApplicationItem(row: AdminApplicationItem): AdminApplicationItem {
  return { id: row.id, status: row.status, publicName: row.publicName, createdAt: row.createdAt, decidedAt: row.decidedAt };
}

export interface AdminApplicationParts {
  row: ApplicationRow;
  account: { createdAt: number; emailVerified: boolean };
  coursesFinished: number;
}

export function toAdminApplicationView(parts: AdminApplicationParts): AdminApplicationView {
  const { row, account, coursesFinished } = parts;
  return {
    ...toAdminApplicationItem(row),
    teaches: row.teaches,
    sampleUrl: row.sampleUrl,
    decisionReason: row.decisionReason,
    version: row.version,
    account: { createdAt: account.createdAt, emailVerified: account.emailVerified, coursesFinished },
  };
}

export interface AuthorProfileParts {
  row: { publicName: string; publicNameChangedAt: number | null; bio: string; version: number };
  now: number;
}

export function toAuthorProfileView(parts: AuthorProfileParts): AuthorProfileView {
  const { row, now } = parts;
  return {
    publicName: row.publicName,
    bio: row.bio,
    version: row.version,
    nextPublicNameChangeAt: nextPublicNameChangeAt({ changedAt: row.publicNameChangedAt, now }),
  };
}
