import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import SignOutButton from "@/components/account/SignOutButton";
import { requireFounderAccess } from "@/lib/admin-permissions";

export const metadata: Metadata = {
  title: "Owner Control — CITYMarket",
  description: "Private founder-only owner control area for CITYMarket.",
  robots: { index: false, follow: false },
};

export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const { user } = await requireFounderAccess();

  return (
    <div className="min-h-full bg-slate-950 text-white">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">CITYMarket · Founder only</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Owner Control Centre</h1>
            <p className="mt-2 text-sm text-slate-300">Private ownership and platform oversight</p>
            <p className="mt-1 text-xs text-slate-400">Signed in as {user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/staff-admin" className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10">Staff dashboard</Link>
            <Link href="/" className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10">Public site</Link>
            <SignOutButton className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white" />
          </div>
        </div>
        <main className="py-6">{children}</main>
        <p className="border-t border-white/10 pt-4 text-xs text-slate-400">Owner-only area. Every request is checked on the server against the protected founder role.</p>
      </div>
    </div>
  );
}
