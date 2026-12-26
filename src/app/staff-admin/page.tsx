import Link from "next/link";
import { requireAdminAccess } from "@/lib/admin-permissions";
import { buildAdminNavTabs } from "@/lib/admin-nav-tabs";

const descriptions: Record<string, string> = {
  "/admin": "View the operational overview and marketplace activity.",
  "/admin/orders": "Review and manage marketplace orders.",
  "/admin/listings": "Review and moderate marketplace listings.",
  "/admin/advertisements": "Review and manage advertisements.",
  "/admin/sellers": "Review seller applications and seller access.",
  "/admin/categories": "Maintain marketplace categories.",
  "/admin/locations": "Maintain districts and localities.",
  "/admin/accounts": "Review buyer and seller account records.",
  "/admin/audit": "Review administrative activity and security records.",
  "/admin/staff": "Founder-only staff appointment and permission controls.",
  "/transport/admin": "Review and verify transport service registrations.",
};

export default async function StaffAdminDashboardPage() {
  const access = await requireAdminAccess();
  const tabs = buildAdminNavTabs(access);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-orange-300/20 bg-gradient-to-br from-orange-400/15 to-slate-900 p-6">
        <p className="text-sm font-semibold text-orange-200">{access.isFounder ? "Founder access" : "Assigned staff access"}</p>
        <h2 className="mt-2 text-2xl font-bold">Your administration workspace</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
          Open only the work areas available to your account. If you need another module, ask the CITYMarket founder to assign the relevant permission.
        </p>
        <p className="mt-4 text-xs text-slate-400">{tabs.length} available {tabs.length === 1 ? "module" : "modules"}</p>
      </section>
      {tabs.length === 0 ? (
        <p className="rounded-xl border border-white/10 p-5 text-sm text-slate-300">No administration modules are currently assigned to this account.</p>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tabs.map((tab) => (
            <article key={tab.href} className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.04] p-5">
              <h3 className="font-semibold">{tab.label}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-400">{descriptions[tab.href] ?? "Open your assigned administration module."}</p>
              <Link href={tab.href} className="mt-4 inline-flex w-fit rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-orange-400">Open module</Link>
            </article>
          ))}
        </section>
      )}
      {!access.isFounder ? <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs leading-5 text-slate-400">Staff accounts cannot manage founder ownership or appoint other staff. The staff management module is not available to staff accounts.</p> : null}
    </div>
  );
}
