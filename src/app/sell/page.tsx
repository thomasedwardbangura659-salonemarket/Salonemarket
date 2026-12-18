import type { Metadata } from "next";
import Link from "next/link";
import { SetupNotice } from "@/components/account/FormAlert";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import {
  verificationMeta,
  type SellerProfile,
} from "@/lib/account-types";
import { getSessionUser } from "@/lib/auth";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sell on CTMarket",
  description:
    "Post an ad on CTMarket and reach buyers across Sierra Leone.",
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
      "Once verified, post your items with a title, description, price in new Leones and the exact district, town or community.",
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
  const directory = await getLocationDirectory();

  const badge = seller ? verificationMeta(seller.verification_status) : null;

  return (
    <div className="bg-gray-50">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground">
            Sell
          </p>
          <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Reach buyers across Sierra Leone
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-foreground sm:text-base">
            Post your ad for free and get discovered by buyers in Freetown, Bo,
            Kenema, Makeni and beyond.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {!configured ? (
              <>
                <Link
                  href="/register?next=/sell"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Create an account
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-foreground/30 px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  See sample listings
                </Link>
              </>
            ) : user && !seller ? (
              <>
                <Link
                  href="#seller-profile"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Set up seller profile
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-foreground/30 px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  See sample listings
                </Link>
              </>
            ) : user && seller ? (
              <>
                <Link
                  href="/account/seller"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Open seller dashboard
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-foreground/30 px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  See sample listings
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register?next=/sell"
                  className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Create seller account
                </Link>
                <Link
                  href="/login?next=/sell"
                  className="rounded-lg border border-foreground/30 px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  Sign in
                </Link>
                <Link
                  href="/products"
                  className="rounded-lg border border-foreground/30 px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/30"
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
                <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
                  Your seller profile
                </p>
                <h2 className="mt-1 text-xl font-bold tracking-tight">
                  {seller.store_name}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {formatDirectoryLocation(
                    directory,
                    seller.district_id,
                    seller.locality_id,
                    seller.city
                  )}
                </p>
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
                ? "Your profile has been reviewed. You can now post listings using your verified seller profile."
                : seller.verification_status === "rejected"
                  ? "Your profile needs attention. Review your details in the seller dashboard and save them to re-enter the review queue."
                  : "Your profile is in the review queue. You can keep your details up to date while you wait."}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              {seller.verification_status === "verified" ? (
                <Link
                  href="/account/my-listings/new"
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                >
                  Post a listing
                </Link>
              ) : null}
              <Link
                href="/account/seller"
                className={
                  seller.verification_status === "verified"
                    ? "rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                    : "rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                }
              >
                Go to seller dashboard
              </Link>
              <Link
                href="/account"
                className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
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
              submit them for review. Verification is granted by CTMarket,
              never automatically.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="create"
                locations={directory.districts}
              />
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
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-light text-sm font-bold text-primary-text">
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
              <div className="mt-8 rounded-xl border border-primary/30 bg-primary-light p-5">
                <h2 className="text-sm font-semibold text-primary-text">
                  Ready to start selling?
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-foreground">
                  Create a free account, confirm your email and set up your
                  seller profile. You can browse sample listings while you wait
                  for verification.
                </p>
                <Link
                  href="/register?next=/sell"
                  className="mt-3 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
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
