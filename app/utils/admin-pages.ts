// The admin area's pages, in the order its two menus show them: the column from lg (AdminMenu) and the row of tabs below
// it (AdminSubBar). One list, so the two can't differ (decision 0084). The menu draws a line between the groups.

export interface AdminPage {
  label: string;
  to: string;
  /** The end of its test ids: admin-tab-<id> in the row, admin-menu-<id> in the column. */
  id: string;
  /** Addresses under this one that are still this page, such as one user's. */
  under?: string;
}

export const ADMIN_PAGE_GROUPS: AdminPage[][] = [
  [
    { label: "Applications", to: "/admin", id: "applications", under: "/admin/applications/" },
    { label: "Users", to: "/admin/users", id: "users", under: "/admin/users/" },
    { label: "Courses", to: "/admin/courses", id: "courses" },
    { label: "Reports", to: "/admin/reports", id: "reports" },
  ],
  [
    { label: "Categories", to: "/admin/categories", id: "categories" },
    { label: "Certificates", to: "/admin/certificates", id: "certificates" },
    { label: "Audit log", to: "/admin/audit", id: "audit" },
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
