import type { Metadata } from "next";
import Link from "next/link";
import ForgotPasswordForm from "@/components/account/ForgotPasswordForm";
import BrandMark from "@/components/layout/BrandMark";
import { SetupNotice } from "@/components/account/FormAlert";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Forgot Password — CITYMarket",
  description: "Request a password reset link for your CITYMarket account.",
};

export default function ForgotPasswordPage() {
  const configured = isSupabaseConfigured();

  return (
    <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <BrandMark className="mb-5 h-12 w-auto" priority />
        <h1 className="text-2xl font-bold tracking-tight">Forgot your password?</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Enter your account email and we will send you a link to choose a new
          password.
        </p>

        {configured ? (
          <ForgotPasswordForm />
        ) : (
          <div className="mt-6 space-y-4">
            <SetupNotice />
            <Link
              href="/login"
              className="flex w-full items-center justify-center rounded-lg border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Back to sign in
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
