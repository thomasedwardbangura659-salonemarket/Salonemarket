import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import SignOutButton from "@/components/account/SignOutButton";
import { requireFounderPortal } from "@/lib/founder";

export const metadata: Metadata = {
  title: "Founder office — CITYMarket",
  description: "Private founder control centre for CITYMarket.",
  robots: { index: false, follow: false },
};

const FOUNDER_NAV = [
  { href: "/founder", label: "Overview" },
  { href: "/admin/accounts", label: "Accounts" },
  { href: "/admin/sellers", label: "Sellers" },
  { href: "/admin/staff", label: "Staff" },
  { href: "/admin/listings", label: "Listings" },
  { href: "/admin/advertisements", label: "Advertisements" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/locations", label: "Locations" },
  { href: "/transport/admin", label: "Transport" },
  { href: "/admin/audit", label: "Audit & security" },
];

export default async function FounderLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { user } = await requireFounderPortal();

  return (
    <div className="min-h-full bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-orange-400">
              Private · Founder only
            </p>
            <p className="mt-0.5 text-lg font-bold tracking-tight text-white">
              CITYMarket founder office
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden text-xs text-slate-400 md:inline">
              {user.email}
            </span>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-orange-500/50 hover:text-orange-300"
            >
              Marketplace
            </Link>
            <SignOutButton className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-300 transition-colors hover:border-orange-500/50 hover:text-orange-300" />
          </div>
        </div>
        <nav
          aria-label="Founder sections"
          className="mx-auto max-w-6xl px-4 pb-3 sm:px-6 lg:px-8"
        >
          <ul className="flex flex-wrap gap-1.5">
            {FOUNDER_NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-9 items-center rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:border-orange-500/40 hover:bg-slate-950 hover:text-orange-300"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </div>

      <footer className="border-t border-slate-800 px-4 py-5 text-xs text-slate-500 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          Private founder area. Every page and administrative action re-checks
          the database founder role on the server. This address is excluded
          from search engines and is not linked from any public page.
        </div>
      </footer>
    </div>
  );
}
