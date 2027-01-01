import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import LoginForm from "@/components/account/LoginForm";
import BrandMark from "@/components/layout/BrandMark";
import { SetupNotice } from "@/components/account/FormAlert";
import { getSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isProductReturnPath } from "@/lib/auth-return";
import { sanitizeNextPath } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Login — CITYMarket",
  description: "Sign in to manage your CITYMarket account and listings.",
};

function initialErrorMessage(value: string | string[] | undefined) {
  if (value === "callback") {
    return "We could not complete that sign-in link. Please sign in again.";
  }
  if (value === "confirmation") {
    return "That confirmation link is invalid or has expired. Sign in below to request a new one.";
  }
  return undefined;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(
    typeof params.next === "string" ? params.next : null
  );
  const returningToProduct = isProductReturnPath(nextPath);
  const configured = isSupabaseConfigured();

  if (configured) {
    const { user } = await getSessionUser();
    if (user) redirect(nextPath);
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <BrandMark className="mb-5 h-12 w-auto" priority />
        <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {returningToProduct
            ? "Sign in to continue where you left off. We'll take you back to the product you were viewing."
            : "Sign in to manage your profile, orders and listings."}
        </p>

        {configured ? (
          <LoginForm
            nextPath={nextPath}
            initialError={initialErrorMessage(params.error)}
            initialSuccess={
              params.reset === "1"
                ? "Your password has been updated. Sign in with your new password."
                : undefined
            }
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
