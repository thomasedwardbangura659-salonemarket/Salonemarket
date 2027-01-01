import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import AccountTabs from "@/components/account/AccountTabs";
import AccountDashboardHeading from "@/components/account/AccountDashboardHeading";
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
        <h1 className="text-2xl font-bold tracking-tight">Buyer Dashboard</h1>
        <p className="mt-2 text-sm text-muted">
          Accounts are not available right now. Please try again later.
        </p>
        <SetupNotice className="mt-6" />
        <Link
          href="/products"
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse products
        </Link>
      </div>
    );
  }

  if (!user) {
    redirect("/login?next=/account");
  }

  const [{ data: profile }, { data: sellerProfile }] = await Promise.all([
    supabase.from("profiles").select("account_type").eq("id", user.id).maybeSingle(),
    supabase.from("seller_profiles").select("id").eq("user_id", user.id).maybeSingle(),
  ]);

  const isSeller =
    profile?.account_type === "seller" ||
    sellerProfile !== null ||
    user.user_metadata?.account_type === "seller";

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <AccountDashboardHeading />
            <p className="mt-1 text-sm text-muted">
              Signed in as {user.email}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/products"
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Browse products
            </Link>
            <SignOutButton className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition-colors hover:bg-white hover:text-foreground" />
          </div>
        </div>

        <AccountTabs isSeller={isSeller} />

        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
