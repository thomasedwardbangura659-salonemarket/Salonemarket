import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import SignOutButton from "@/components/account/SignOutButton";
import BrandMark from "@/components/layout/BrandMark";
import AdminNav from "@/components/admin/AdminNav";
import { requireFounder } from "@/lib/founder";

export const metadata: Metadata = {
  title: "Founder Admin — CTMarket",
  description: "Private founder administration for CTMarket.",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { user } = await requireFounder();

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <BrandMark className="mb-3 h-10 w-auto" />
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
              Founder admin
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              CTMarket control room
            </h1>
            <p className="mt-1 text-sm text-muted">
              Signed in as {user.email}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              View site
            </Link>
            <SignOutButton className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-white hover:text-foreground" />
          </div>
        </div>

        <AdminNav />

        <div className="mt-6">{children}</div>

        <p className="mt-10 border-t border-border pt-4 text-xs text-muted">
          Private administration area. Access requires the founder role in the
          database and is checked on the server for every request.
        </p>
      </div>
    </div>
  );
}
