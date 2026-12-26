import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import SignOutButton from "@/components/account/SignOutButton";
import { requireAdminAccess } from "@/lib/admin-permissions";

export const metadata: Metadata = {
  title: "Staff Administration — CITYMarket",
  description: "Private permission-based administration dashboard for CITYMarket staff.",
  robots: { index: false, follow: false },
};

export default async function StaffAdminLayout({ children }: { children: ReactNode }) {
  const { user, isFounder } = await requireAdminAccess();
  if (isFounder) redirect("/owner");

  return (
    <div className="min-h-full bg-slate-950 text-white">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">CITYMarket · Private staff area</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Staff Administration</h1>
            <p className="mt-2 text-sm text-slate-300">Access is limited to the modules assigned to your account.</p>
            <p className="mt-1 text-xs text-slate-400">Signed in as {user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            {isFounder ? <Link href="/owner" className="rounded-xl border border-orange-300/30 px-4 py-2 text-sm font-semibold text-orange-200 hover:bg-orange-300/10">Owner dashboard</Link> : null}
            <Link href="/" className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10">Public site</Link>
            <SignOutButton className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white" />
          </div>
        </header>
        <main className="py-6">{children}</main>
        <p className="border-t border-white/10 pt-4 text-xs text-slate-400">Private staff area. Permissions are verified on the server for every request and administrative action.</p>
      </div>
    </div>
  );
}
