import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import ListingForm from "@/components/account/ListingForm";
import type { SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
} from "@/lib/marketplace";
import {
  computeOnboardingProgress,
  isSellerRestricted,
  onboardingMeta,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "Sell a Product — CITYMarket",
  description: "Add a product for sale on CITYMarket.",
};

export default async function NewListingPage() {
  const { supabase, user } = await requireUser();

  const [sellerResult, categories, directory, photoCheck] = await Promise.all([
    supabase
      .from("seller_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    getPublicCategories(),
    getLocationDirectory(),
    supabase
      .from("listing_photos")
      .select("id", { count: "exact", head: true }),
  ]);

  const seller = (sellerResult.data ?? null) as SellerProfile | null;
  const progress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const approved = progress?.status === "approved";
  const restricted = progress ? isSellerRestricted(progress.status) : false;
  const badge = progress ? onboardingMeta(progress.status) : null;
  const categoriesReady = isDatabaseCategories(categories);
  const locationsReady = directory.source === "database";
  const photosEnabled = !photoCheck.error;
  const ready = categoriesReady && locationsReady;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/account/my-listings"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my products
        </Link>
        {seller ? (
          <Link
            href="/account/seller/dashboard"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            Seller home →
          </Link>
        ) : null}
      </div>

      {!seller ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h1 className="text-xl font-bold sm:text-2xl">
            You do not have a seller account yet
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Selling products on CITYMarket needs a seller account. You can set
            one up now, or post an advertisement (flyer, poster, job, service,
            event or offer) with your normal account — no seller account
            needed.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/account/seller"
              className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Become a seller
            </Link>
            <Link
              href="/advertisements/new"
              className="inline-flex min-h-12 items-center rounded-xl border border-border px-5 py-2.5 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Post an Advertisement instead
            </Link>
          </div>
        </section>
      ) : restricted ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold sm:text-2xl">
              Selling is paused on this account
            </h1>
            {badge ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            New products cannot be added right now. Check your seller status or
            contact CITYMarket support.
          </p>
          <Link
            href="/account/seller/dashboard"
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Go to seller home
          </Link>
        </section>
      ) : !ready ? (
        <FormAlert tone="warning">
          Adding products is not available right now. Please try again later.
        </FormAlert>
      ) : (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            What are you selling?
          </h1>
          <p className="mt-1.5 text-base leading-relaxed text-muted">
            Add your pictures, write a few words and set your price. It only
            takes a couple of minutes.
          </p>
          {!approved ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
              <span className="font-semibold">
                Your product is saved privately for now.
              </span>{" "}
              Buyers cannot see it yet. Complete your seller information (a few
              details and a live photo of yourself) and your products go live
              automatically.{" "}
              <Link
                href="/account/seller/dashboard"
                className="font-semibold underline"
              >
                Complete your seller information
              </Link>
            </div>
          ) : null}
          <div className="mt-5">
            <ListingForm
              categories={categories.filter((item) => item.id !== null)}
              locations={directory.districts}
              userId={user.id}
              photosEnabled={photosEnabled}
              onboardingApproved={approved}
            />
          </div>
        </section>
      )}
    </div>
  );
}
