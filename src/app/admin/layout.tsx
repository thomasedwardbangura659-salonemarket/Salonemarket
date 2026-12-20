import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import SignOutButton from "@/components/account/SignOutButton";
import AdminNav from "@/components/admin/AdminNav";
import { requireAdminAccess } from "@/lib/admin-permissions";
import { buildAdminNavTabs } from "@/lib/admin-nav-tabs";

export const metadata: Metadata = {
  title: "Admin — CITYMarket",
  description: "Private marketplace administration for CITYMarket.",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const access = await requireAdminAccess();
  const { user, isFounder } = access;
  const tabs = buildAdminNavTabs(access);

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
              {isFounder ? "Founder admin" : "Staff admin"}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              CTMarket control room
            </h1>
            <p className="mt-1 text-sm text-muted">
              Signed in as {user.email}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              View site
            </Link>
            <SignOutButton className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-white hover:text-foreground" />
          </div>
        </div>

        <AdminNav tabs={tabs} />

        <div className="mt-6">{children}</div>

        <p className="mt-10 border-t border-border pt-4 text-xs text-muted">
          Private administration area. Access is checked on the server for every
          request against your account role and individually assigned
          permissions.
        </p>
      </div>
    </div>
  );
}
