import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import RegisterForm from "@/components/account/RegisterForm";
import { SetupNotice } from "@/components/account/FormAlert";
import { getSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sanitizeNextPath } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Create Account — Salone Market",
  description: "Create a free Salone Market account to buy and sell.",
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(
    typeof params.next === "string" ? params.next : null
  );
  const configured = isSupabaseConfigured();

  if (configured) {
    const { user } = await getSessionUser();
    if (user) redirect(nextPath);
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gray-50 px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">
          Create your account
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Join Salone Market to save listings, contact sellers and open a seller
          profile across Sierra Leone.
        </p>

        {configured ? (
          <RegisterForm nextPath={nextPath} />
        ) : (
          <div className="mt-6 space-y-4">
            <SetupNotice />
            <Link
              href="/products"
              className="flex w-full items-center justify-center rounded-lg border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
            >
              Continue browsing listings
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
