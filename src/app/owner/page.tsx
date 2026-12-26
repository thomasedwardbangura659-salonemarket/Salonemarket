import Link from "next/link";
import { requireFounderAccess } from "@/lib/admin-permissions";

const sections = [
  { title: "Marketplace overview", description: "Review marketplace activity, account summaries and recent seller activity.", href: "/admin", action: "Open overview" },
  { title: "Buyer and seller accounts", description: "Review registered accounts and account status before making changes.", href: "/admin/accounts", action: "Manage accounts" },
  { title: "Seller management", description: "Review seller applications, verification and seller access.", href: "/admin/sellers", action: "Manage sellers" },
  { title: "Product and listing moderation", description: "Review marketplace listings and moderate inappropriate or inaccurate content.", href: "/admin/listings", action: "Moderate listings" },
  { title: "Advertisements", description: "Review and manage marketplace advertisements.", href: "/admin/advertisements", action: "Manage advertisements" },
  { title: "Orders", description: "Review and manage marketplace orders.", href: "/admin/orders", action: "Manage orders" },
  { title: "Categories", description: "Maintain the product categories available to buyers and sellers.", href: "/admin/categories", action: "Manage categories" },
  { title: "Locations", description: "Maintain districts and localities used across the marketplace.", href: "/admin/locations", action: "Manage locations" },
  { title: "Transport services", description: "Oversee transport registrations and verification.", href: "/transport/admin", action: "Manage transport" },
  { title: "Staff and permissions", description: "Appoint staff, assign individual permissions, suspend staff and review staff access history.", href: "/admin/staff", action: "Manage staff" },
  { title: "Security and audit records", description: "Review administrative actions and security events.", href: "/admin/audit", action: "View audit records" },
];

export default async function OwnerDashboardPage() {
  const { user } = await requireFounderAccess();

  return (
    <div className="space-y-7">
      <section className="rounded-2xl border border-orange-300/20 bg-gradient-to-br from-orange-400/15 to-slate-900 p-6">
        <p className="text-sm font-semibold text-orange-200">Highest authority · Founder only</p>
        <h2 className="mt-2 text-2xl font-bold">Welcome to your CITYMarket owner dashboard</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
          This is the main private control centre for the marketplace. All platform management tools are gathered below. Staff members use a separate dashboard and can only access the permissions you assign.
        </p>
        <p className="mt-4 text-xs text-slate-400">Owner account: {user.email}</p>
        <Link href="/staff-admin" className="mt-5 inline-flex rounded-xl border border-orange-200/30 px-4 py-2.5 text-sm font-semibold text-orange-100 hover:bg-orange-300/10">
          Preview staff dashboard
        </Link>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-lg font-semibold">All marketplace controls</h2>
          <p className="mt-1 text-sm text-slate-400">Only your founder account can open this owner area. Each management page also checks access on the server.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((section) => (
            <article key={section.href} className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.04] p-5">
              <h3 className="font-semibold">{section.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-400">{section.description}</p>
              <Link href={section.href} className="mt-4 inline-flex w-fit rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-orange-400">
                {section.action}
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5">
        <h2 className="font-semibold text-amber-100">Account and data protection</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          No accounts have been deleted as part of this dashboard work. Before removing an account, review linked seller profiles, listings, orders and audit history. The founder account and marketplace configuration must remain protected.
        </p>
      </section>
    </div>
  );
}
