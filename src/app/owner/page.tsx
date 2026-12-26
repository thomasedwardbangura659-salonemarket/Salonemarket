import Link from "next/link";
import { requireFounderAccess } from "@/lib/admin-permissions";

const sections = [
  { title: "Administration dashboard", description: "Open the operational dashboard and available administration modules.", href: "/admin", action: "Open administration" },
  { title: "Staff and permissions", description: "Appoint administrators and staff, and assign or revoke individual permissions.", href: "/admin/staff", action: "Manage staff" },
  { title: "Buyer and seller accounts", description: "Review marketplace accounts and their current status before deciding what should be removed.", href: "/admin/accounts", action: "Review accounts" },
  { title: "Seller management", description: "Review seller applications, verification and seller access.", href: "/admin/sellers", action: "Manage sellers" },
  { title: "Security and audit records", description: "Review recorded administrative actions and security events.", href: "/admin/audit", action: "View audit records" },
];

export default async function OwnerDashboardPage() {
  const { user } = await requireFounderAccess();

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-orange-300/20 bg-gradient-to-br from-orange-400/15 to-slate-900 p-6">
        <p className="text-sm font-semibold text-orange-200">Highest authority</p>
        <h2 className="mt-2 text-2xl font-bold">Welcome to your owner dashboard</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
          This private area is reserved for the CITYMarket founder. Use it to oversee administration, manage staff access and review marketplace accounts before carrying out your account cleanup.
        </p>
        <p className="mt-4 text-xs text-slate-400">Owner account: {user.email}</p>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-lg font-semibold">Owner controls</h2>
          <p className="mt-1 text-sm text-slate-400">These links are available inside the private owner area only.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {sections.map((section) => (
            <article key={section.href} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
              <h3 className="font-semibold">{section.title}</h3>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-400">{section.description}</p>
              <Link href={section.href} className="mt-4 inline-flex rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-orange-400">
                {section.action}
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5">
        <h2 className="font-semibold text-amber-100">Account cleanup protection</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          Account removal is not performed from this landing page. Before deleting any account, review its linked seller profile, listings, orders and audit history. The founder account and marketplace configuration must remain protected.
        </p>
      </section>
    </div>
  );
}
