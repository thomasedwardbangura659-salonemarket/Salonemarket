import type { Metadata } from "next";
import Link from "next/link";
import { SetupNotice } from "@/components/account/FormAlert";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import type { SellerProfile } from "@/lib/account-types";
import { getSessionUser } from "@/lib/auth";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import {
  canManageListings,
  computeOnboardingProgress,
  onboardingMeta,
  onboardingWelcomeMessage,
} from "@/lib/seller-onboarding";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sell Something — CTMarket",
  description:
    "Post a product for sale on CTMarket and reach buyers across Sierra Leone.",
};

const steps = [
  {
    title: "Create a free account",
    description:
      "Enter your name, email, password, WhatsApp number and location. Then post your item.",
  },
  {
    title: "Complete your seller profile",
    description:
      "Your seller account is ready after registration. No extra personal or business profile is required before posting.",
  },
  {
    title: "Go live automatically",
    description:
      "Post your item, add its photos and price, and submit it for marketplace review.",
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

  const progress = seller
    ? computeOnboardingProgress(seller, user?.email ?? "")
    : null;
  const badge = progress ? onboardingMeta(progress.status) : null;
  const canSell = progress ? canManageListings(progress.status) : false;
  const approved = progress?.status === "approved";

  return (
    <div className="bg-gray-50">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground">
            Sell Something
          </p>
          <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Sell your products to buyers across Sierra Leone
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-foreground sm:text-base">
            Add your products for free and get discovered by buyers in Freetown,
            Bo, Kenema, Makeni and beyond. Just want to post an advertisement or
            flyer instead?{" "}
            <Link href="/advertisements/new" className="font-semibold underline">
              Post an Advertisement
            </Link>
            .
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {!configured ? (
              <>
                <Link
                  href="/register?type=seller&next=%2Faccount%2Fmy-listings%2Fnew"
                  className="inline-flex min-h-12 items-center rounded-xl bg-white px-6 py-3 text-base font-bold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Create an account
                </Link>
                <Link
                  href="/products"
                  className="inline-flex min-h-12 items-center rounded-xl border border-foreground/30 px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  See sample listings
                </Link>
              </>
            ) : user && !seller ? (
              <>
                <Link
                  href="#seller-profile"
                  className="inline-flex min-h-12 items-center rounded-xl bg-white px-6 py-3 text-base font-bold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Become a seller
                </Link>
                <Link
                  href="/products"
                  className="inline-flex min-h-12 items-center rounded-xl border border-foreground/30 px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  Browse products
                </Link>
              </>
            ) : user && seller ? (
              <>
                <Link
                  href="/account/my-listings/new"
                  className="inline-flex min-h-12 items-center rounded-xl bg-white px-6 py-3 text-base font-bold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  + ADD YOUR PRODUCT
                </Link>
                <Link
                  href="/account/seller/dashboard"
                  className="inline-flex min-h-12 items-center rounded-xl border border-foreground/30 px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  Seller home
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register?type=seller&next=%2Faccount%2Fmy-listings%2Fnew"
                  className="inline-flex min-h-12 items-center rounded-xl bg-white px-6 py-3 text-base font-bold text-primary-text shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-light"
                >
                  Create a free account
                </Link>
                <Link
                  href="/login?next=%2Faccount%2Fmy-listings%2Fnew"
                  className="inline-flex min-h-12 items-center rounded-xl border border-foreground/30 px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  Sign in
                </Link>
                <Link
                  href="/products"
                  className="inline-flex min-h-12 items-center rounded-xl border border-foreground/30 px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-white/30"
                >
                  Browse products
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
              {progress
                ? onboardingWelcomeMessage(progress.status)
                : "Complete your seller profile to start selling."}
              {!approved
                ? " Your products are saved privately until your seller profile is complete."
                : ""}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              {canSell ? (
                <Link
                  href="/account/my-listings/new"
                  className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                >
                  + ADD YOUR PRODUCT
                </Link>
              ) : null}
              <Link
                href="/account/seller"
                className={
                  canSell
                    ? "inline-flex min-h-12 items-center rounded-xl border border-border px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                    : "inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                }
              >
                {progress?.status === "incomplete"
                  ? "Complete your seller profile"
                  : "Seller profile"}
              </Link>
              <Link
                href="/account/seller/dashboard"
                className="inline-flex min-h-12 items-center rounded-xl border border-border px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
              >
                Seller home
              </Link>
              <Link
                href="/account"
                className="inline-flex min-h-12 items-center rounded-xl border border-border px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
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
              Complete your seller profile
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              You are signed in as {user.email}. Fill in a few details about
              yourself. As soon as everything is done — including your live
              photo — your seller account is approved automatically. You can
              start adding products straight away.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="create"
                locations={directory.districts}
                email={user.email ?? ""}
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
                  Create your seller account using the short registration form. You can post your first item immediately.
                </p>
                <Link
                  href="/register?type=seller&next=%2Faccount%2Fmy-listings%2Fnew"
                  className="mt-3 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                >
                  Create a free account
                </Link>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
