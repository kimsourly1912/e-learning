import type { AdminUserItem } from "#shared/contracts/admin";

/** The roles and states an account has, as badges. */
export function userBadges(user: Pick<AdminUserItem, "isAdmin" | "authorStatus" | "suspendedAt">) {
  const badges: { label: string; color: "neutral" | "success" | "warning" | "error" }[] = [];
  if (user.isAdmin) badges.push({ label: "Admin", color: "neutral" });
  if (user.authorStatus === "active") badges.push({ label: "Author", color: "success" });
  if (user.authorStatus === "revoked") badges.push({ label: "Revoked author", color: "warning" });
  if (user.suspendedAt !== null) badges.push({ label: "Suspended", color: "error" });
  return badges;
}
