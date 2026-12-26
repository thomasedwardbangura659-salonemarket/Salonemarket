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
  title: "Create Account — CTMarket",
  description: "Create a free CTMarket account to buy and sell.",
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
