import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import AccountTabs from "@/components/account/AccountTabs";
import BrandMark from "@/components/layout/BrandMark";
import { SetupNotice } from "@/components/account/FormAlert";
import SignOutButton from "@/components/account/SignOutButton";
import { getSessionUser } from "@/lib/auth";

export default async function AccountLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { supabase, user } = await getSessionUser();

  if (!supabase) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold tracking-tight">My account</h1>
        <p className="mt-2 text-sm text-muted">
          Accounts are not available until the account system is configured.
        </p>
        <SetupNotice className="mt-6" />
        <Link
          href="/products"
          className="mt-6 inline-block rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Continue browsing
        </Link>
      </div>
    );
  }

  if (!user) {
    redirect("/login?next=/account");
  }

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <BrandMark className="mb-3 h-10 w-auto" />
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
              Account
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              My account
            </h1>
            <p className="mt-1 text-sm text-muted">
              Signed in as {user.email}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/products"
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Browse listings
            </Link>
            <SignOutButton className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-white hover:text-foreground" />
          </div>
        </div>

        <AccountTabs />

        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
