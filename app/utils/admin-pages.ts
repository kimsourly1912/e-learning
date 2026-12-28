// The admin area's pages, in the order their menu shows them (AdminMenu). The menu draws a line between the groups.

export interface AdminPage {
  label: string;
  to: string;
  /** The end of its test id, admin-menu-<id>. */
  id: string;
  /** Beside the name. */
  icon: string;
  /** Addresses under this one that are still this page, such as one user's. */
  under?: string;
  /** Which count of waiting work shows beside it (useAdminOverview). */
  waits?: "authors" | "reports";
}

export const ADMIN_PAGE_GROUPS: AdminPage[][] = [
  [
    { label: "Overview", to: "/admin", id: "overview", icon: "i-lucide-layout-dashboard" },
    { label: "Authors", to: "/admin/authors", id: "authors", icon: "i-lucide-square-pen", under: "/admin/applications/", waits: "authors" },
    { label: "Courses", to: "/admin/courses", id: "courses", icon: "i-lucide-book-open" },
    { label: "Reports", to: "/admin/reports", id: "reports", icon: "i-lucide-flag", waits: "reports" },
    { label: "Accounts", to: "/admin/users", id: "accounts", icon: "i-lucide-users", under: "/admin/users/" },
  ],
  [
    { label: "Categories", to: "/admin/categories", id: "categories", icon: "i-lucide-folder" },
    { label: "Certificates", to: "/admin/certificates", id: "certificates", icon: "i-lucide-award" },
    { label: "Audit log", to: "/admin/audit", id: "audit", icon: "i-lucide-scroll-text" },
  ],
];

interface IsCurrentOptions {
  page: AdminPage;
  path: string;
}

/** Not a plain prefix match: "/admin" starts every address here. */
export function isAdminPageCurrent(options: IsCurrentOptions) {
  const { page, path } = options;
  return path === page.to || (page.under !== undefined && path.startsWith(page.under));
}
