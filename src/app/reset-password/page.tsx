import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert, SetupNotice } from "@/components/account/FormAlert";
import BrandMark from "@/components/layout/BrandMark";
import ResetPasswordForm from "@/components/account/ResetPasswordForm";
import { getSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Choose a New Password — CITYMarket",
  description: "Set a new password for your CITYMarket account.",
};

export default async function ResetPasswordPage() {
  const configured = isSupabaseConfigured();
  const { user } = configured
    ? await getSessionUser()
    : { user: null };

  return (
    <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <BrandMark className="mb-5 h-12 w-auto" priority />
        <h1 className="text-2xl font-bold tracking-tight">
          Choose a new password
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Pick a strong password for your CITYMarket account. You will use it
          the next time you sign in.
        </p>

        {!configured ? (
          <div className="mt-6 space-y-4">
            <SetupNotice />
            <Link
              href="/login"
              className="flex w-full items-center justify-center rounded-lg border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Back to sign in
            </Link>
          </div>
        ) : !user ? (
          <div className="mt-6 space-y-4">
            <FormAlert tone="error">
              That password reset link is invalid or has expired. Request a new
              link to continue.
            </FormAlert>
            <Link
              href="/forgot-password"
              className="flex w-full items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
            >
              Request a new reset link
            </Link>
            <p className="text-center text-sm text-muted">
              <Link
                href="/login"
                className="font-semibold text-primary-text hover:text-primary-text-hover"
              >
                Back to sign in
              </Link>
            </p>
          </div>
        ) : (
          <>
            {user.email ? (
              <p className="mt-4 text-sm text-muted">
                Account:{" "}
                <span className="font-medium text-foreground">
                  {user.email}
                </span>
              </p>
            ) : null}
            <ResetPasswordForm />
          </>
        )}
      </div>
    </div>
  );
}
