import type { AdminNavTab } from "@/components/admin/AdminNav";
import type { AdminAccess, AdminPermission } from "./admin-permissions";

type AdminNavDefinition = {
  href: string;
  label: string;
  permission?: AdminPermission;
  permissions?: AdminPermission[];
  founderOnly?: boolean;
};

const ADMIN_NAV_TABS: AdminNavDefinition[] = [
  { href: "/admin", label: "Overview", permission: "dashboard_statistics" },
  { href: "/admin/orders", label: "Orders", permission: "order_management" },
  { href: "/admin/listings", label: "Listings", permission: "product_moderation" },
  {
    href: "/admin/advertisements",
    label: "Advertisements",
    permission: "advertisement_moderation",
  },
  {
    href: "/admin/sellers",
    label: "Seller review",
    permissions: ["seller_verification", "seller_account_management"],
  },
  {
    href: "/admin/categories",
    label: "Categories",
    permission: "category_management",
  },
  {
    href: "/admin/locations",
    label: "Locations",
    permission: "location_management",
  },
  {
    href: "/admin/accounts",
    label: "Accounts",
    permissions: ["buyer_account_management", "seller_account_management"],
  },
  { href: "/admin/audit", label: "Audit", permission: "audit_records" },
  { href: "/admin/tickets", label: "Ticket control", founderOnly: true },
  { href: "/admin/tasks", label: "Worker tasks", founderOnly: true },
  { href: "/admin/staff", label: "Staff", founderOnly: true },
  { href: "/admin/finance", label: "Financial control", founderOnly: true },
  { href: "/admin/delivery-agents", label: "Delivery agents", founderOnly: true },
  { href: "/admin/account-closures", label: "Account closures", founderOnly: true },
  {
    href: "/transport/admin",
    label: "Transport",
    permission: "transport_verification",
  },
];

export function buildAdminNavTabs(access: AdminAccess): AdminNavTab[] {
  return ADMIN_NAV_TABS.filter((tab) => {
    if (tab.founderOnly) return access.isFounder;
    if (tab.permission) return access.has(tab.permission);
    if (tab.permissions) return access.hasAny(tab.permissions);
    return true;
  }).map(({ href, label }) => ({ href, label }));
}
