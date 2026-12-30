import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import RegisterForm from "@/components/account/RegisterForm";
import BrandMark from "@/components/layout/BrandMark";
import { SetupNotice } from "@/components/account/FormAlert";
import { getSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isProductReturnPath } from "@/lib/auth-return";
import { sanitizeNextPath } from "@/lib/validation";
import { getLocationDirectory } from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Create Account — CITYMarket",
  description: "Create a free CITYMarket account to buy and sell.",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const sellerMode = params.type === "seller";
  const nextPath = sellerMode
    ? sanitizeNextPath(typeof params.next === "string" ? params.next : "/account/my-listings/new")
    : sanitizeNextPath(typeof params.next === "string" ? params.next : null);
  const directory = sellerMode ? await getLocationDirectory() : null;
  const returningToProduct = isProductReturnPath(nextPath);
  const configured = isSupabaseConfigured();

  if (configured) {
    const { user } = await getSessionUser();
    if (user) redirect(nextPath);
  }

  if (params.choose === "1") {
    return (
      <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
        <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
          <BrandMark className="mb-5 h-12 w-auto" priority />
          <h1 className="text-2xl font-bold tracking-tight">Join CITYMarket</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Choose the type of free account you want to create.
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Link
              href="/register"
              className="rounded-xl border border-border p-5 transition-colors hover:border-primary hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-light text-primary-text" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h2l2.2 11.2a2 2 0 002 1.6h7.6a2 2 0 002-1.6L21 8H6M10 20h.01M18 20h.01" />
                </svg>
              </span>
              <span className="mt-3 block text-base font-semibold text-foreground">I&apos;m a Buyer</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted">
                Create an account to shop, save products and manage your orders.
              </span>
              <span className="mt-4 block text-sm font-semibold text-primary-text">Create buyer account →</span>
            </Link>
            <Link
              href="/register?type=seller"
              className="rounded-xl border border-border p-5 transition-colors hover:border-primary hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-light text-primary-text" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 10l1.5-6h15L21 10M4 10v10h16V10M3 10a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0M9 20v-6h6v6" />
                </svg>
              </span>
              <span className="mt-3 block text-base font-semibold text-foreground">I&apos;m a Seller</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted">
                Register to advertise products and manage your shop.
              </span>
              <span className="mt-4 block text-sm font-semibold text-primary-text">Create seller account →</span>
            </Link>
          </div>
          <p className="mt-6 text-center text-sm text-muted">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-primary-text hover:text-primary-text-hover">Login</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <BrandMark className="mb-5 h-12 w-auto" priority />
        <h1 className="text-2xl font-bold tracking-tight">
          {sellerMode ? "Create your seller account" : "Create your account"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {returningToProduct
            ? "Create your CITYMarket account to continue. We'll take you back to the product you were viewing."
            : sellerMode
              ? "Create your seller account with only the details needed to start posting items."
              : "Join CITYMarket to place orders and manage your customer account."}
        </p>

        {configured ? (
          <RegisterForm
            nextPath={nextPath}
            sellerMode={sellerMode}
            districts={directory?.districts ?? []}
          />
        ) : (
          <div className="mt-6 space-y-4">
            <SetupNotice />
            <Link
              href="/products"
              className="flex w-full items-center justify-center rounded-lg border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Continue browsing listings
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
