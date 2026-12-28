import type { AdminUserView } from "#shared/contracts/admin";

export type UserAction = "suspend" | "unsuspend" | "revoke" | "restore";

export interface UserActionText {
  /** The button on the page and in the dialog. */
  label: string;
  title: (email: string) => string;
  description: string;
  /** Who reads the reason (decision 0085). */
  reasonHelp: string;
  done: string;
  danger: boolean;
}

/** Lifting and restoring clear the row, so their reason stays nowhere. */
export const REASON_NOT_KEPT = "This isn't saved, and nobody else sees it.";

/** A takedown, from the course list and from the reports. */
export const TAKE_DOWN_REASON_HELP = "The author reads this on the course's page.";

export const USER_ACTIONS: Record<UserAction, UserActionText> = {
  suspend: {
    label: "Suspend",
    title: (email) => `Suspend ${email}?`,
    description: "They are signed out everywhere and can't sign in. Their points and certificates stay.",
    reasonHelp: "Only admins see this. The person is told their account is suspended, without the reason.",
    done: "Account suspended",
    danger: true,
  },
  unsuspend: {
    label: "Lift suspension",
    title: (email) => `Lift the suspension of ${email}?`,
    description: "They can sign in again. Their courses return to the catalog unless their author access is revoked.",
    reasonHelp: REASON_NOT_KEPT,
    done: "Suspension lifted",
    danger: false,
  },
  revoke: {
    label: "Revoke author",
    title: (email) => `Revoke ${email} as an author?`,
    description: "Their courses leave the catalog; learners who started one can finish it.",
    reasonHelp: "They read this on the Become an author page.",
    done: "Author revoked",
    danger: true,
  },
  restore: {
    label: "Restore author",
    title: (email) => `Restore ${email} as an author?`,
    description: "They get the author area back, and their courses return to the catalog unless the account is suspended.",
    reasonHelp: REASON_NOT_KEPT,
    done: "Author restored",
    danger: false,
  },
};

/** What fits the account's state. None for an admin, oneself included: the server refuses those. */
export function userActions(user: Pick<AdminUserView, "isAdmin" | "authorStatus" | "suspendedAt">): UserAction[] {
  if (user.isAdmin) return [];
  const actions: UserAction[] = [user.suspendedAt === null ? "suspend" : "unsuspend"];
  if (user.authorStatus === "active") actions.push("revoke");
  if (user.authorStatus === "revoked") actions.push("restore");
  return actions;
}
