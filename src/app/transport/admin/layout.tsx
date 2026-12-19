import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import SignOutButton from "@/components/account/SignOutButton";
import BrandMark from "@/components/layout/BrandMark";
import AdminNav from "@/components/admin/AdminNav";
import { getFounderState } from "@/lib/founder";

export const metadata: Metadata = {
  title: "Transport control — CITYMarket",
  description: "Private founder transport monitoring for CITYMarket.",
  robots: { index: false, follow: false },
};

export default async function TransportAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const state = await getFounderState();
  if (!state.supabase || !state.available) notFound();
  if (!state.user) redirect("/login?next=/transport/admin");
  if (!state.isFounder) notFound();

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <BrandMark className="mb-3 h-10 w-auto" />
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
              Founder admin · Transport
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Transport control room
            </h1>
            <p className="mt-1 text-sm text-muted">
              Signed in as {state.user.email}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Marketplace admin
            </Link>
            <SignOutButton className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-white hover:text-foreground" />
          </div>
        </div>

        <AdminNav />

        <div className="mt-6">{children}</div>

        <p className="mt-10 border-t border-border pt-4 text-xs text-muted">
          Private administration area. Every transport action and every view of
          live or historical location data is checked against the founder role
          on the server and recorded in the transport audit log.
        </p>
      </div>
    </div>
  );
}
