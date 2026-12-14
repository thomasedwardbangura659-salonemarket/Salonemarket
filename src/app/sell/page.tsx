import type { Metadata } from "next";
import Link from "next/link";
import { SetupNotice } from "@/components/account/FormAlert";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import {
  verificationMeta,
  type SellerProfile,
} from "@/lib/account-types";
import { getSessionUser } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sell on Salone Market",
  description:
    "Post an ad on Salone Market and reach buyers across Sierra Leone.",
};

const steps = [
  {
    title: "Create an account",
    description:
      "Sign up free with your email, confirm your address and choose to join as a seller.",
  },
  {
    title: "Set up your seller profile",
    description:
      "Tell us whether you sell as an individual or a business. Every profile is reviewed before verification.",
  },
  {
    title: "List your items",
    description:
      "Listing creation arrives in the next stage. Once enabled you will add photos, a price in Leones and a location.",
  },
];

export default async function SellPage() {
  const { supabase, user } = await getSessionUser();
  const configured = isSupabaseConfigured();

  let seller: SellerProfile | null = null;
  if (supabase && user) {
    const { data } = await supabase
      .from("seller_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    seller = (data ?? null) as SellerProfile | null;
  }

  const badge = seller ? verificationMeta(seller.verification_status) : null;

  return (
    <div className="bg-gray-50">
      <section className="bg-gradient-to-br from-primary via-primary to-primary-dark">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-green-100">
            Sell
          </p>
          <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Reach buyers across Sierra Leone
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-green-50 sm:text-base">
            Post your ad for free and get discovered by buyers in Freetown, Bo,
            Kenema, Makeni and beyond.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {!configured ? (
              <>
                <Link
                  href="/register?next=/sell"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-green-50"
                >
                  Create an account
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-white/40 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  See sample listings
                </Link>
              </>
            ) : user && !seller ? (
              <>
                <Link
                  href="#seller-profile"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-green-50"
                >
                  Set up seller profile
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-white/40 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  See sample listings
                </Link>
              </>
            ) : user && seller ? (
              <>
                <Link
                  href="/account/seller"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-green-50"
                >
                  Open seller dashboard
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-white/40 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  See sample listings
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register?next=/sell"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-green-50"
                >
                  Create seller account
                </Link>
                <Link
                  href="/login?next=/sell"
                  className="rounded-lg border border-white/40 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Sign in
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-white/40 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  See sample listings
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        {!configured ? <SetupNotice className="mb-6" /> : null}

        {configured && user && seller ? (
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                  Your seller profile
                </p>
                <h2 className="mt-1 text-xl font-bold tracking-tight">
                  {seller.store_name}
                </h2>
                <p className="mt-1 text-sm text-muted">{seller.city}</p>
              </div>
              {badge ? (
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                >
                  {badge.label}
                </span>
              ) : null}
            </div>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              {seller.verification_status === "verified"
                ? "Your profile has been reviewed. Listing creation will open in the next stage."
                : seller.verification_status === "rejected"
                  ? "Your profile needs attention. Review your details in the seller dashboard and save them to re-enter the review queue."
                  : "Your profile is in the review queue. You can keep your details up to date while you wait."}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/account/seller"
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
              >
                Go to seller dashboard
              </Link>
              <Link
                href="/account"
                className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                View account
              </Link>
            </div>
          </section>
        ) : null}

        {configured && user && !seller ? (
          <section
            id="seller-profile"
            className="scroll-mt-24 rounded-xl border border-border bg-white p-5 sm:p-6"
          >
            <h2 className="text-xl font-bold tracking-tight">
              Set up your seller profile
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              You are signed in as {user.email}. Complete these details and
              submit them for review. Verification is granted by Salone Market,
              never automatically.
            </p>
            <div className="mt-5">
              <SellerProfileForm mode="create" />
            </div>
          </section>
        ) : null}

        {!user ? (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              {steps.map((step, index) => (
                <div
                  key={step.title}
                  style={{ animationDelay: `${index * 80}ms` }}
                  className="animate-rise rounded-xl border border-border bg-white p-5"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-light text-sm font-bold text-primary-dark">
                    {index + 1}
                  </span>
                  <h2 className="mt-3 text-base font-semibold">{step.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>

            {configured ? (
              <div className="mt-8 rounded-xl border border-green-200 bg-green-50 p-5">
                <h2 className="text-sm font-semibold text-green-900">
                  Ready to start selling?
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-green-800">
                  Create a free account, confirm your email and set up your
                  seller profile. You can browse sample listings while you wait
                  for verification.
                </p>
                <Link
                  href="/register?next=/sell"
                  className="mt-3 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
                >
                  Create seller account
                </Link>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
