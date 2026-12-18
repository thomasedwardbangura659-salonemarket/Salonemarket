import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import ListingForm from "@/components/account/ListingForm";
import { verificationMeta, type SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
} from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Post a Listing — CTMarket",
  description: "Create a new marketplace listing as a verified seller.",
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
  const badge = seller ? verificationMeta(seller.verification_status) : null;
  const categoriesReady = isDatabaseCategories(categories);
  const locationsReady = directory.source === "database";
  const photosEnabled = !photoCheck.error;
  const ready = categoriesReady && locationsReady;

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/account/my-listings"
          className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my listings
        </Link>
      </div>

      {!seller ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold">Become a verified seller first</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You need a verified seller profile before you can post a listing.
          </p>
          <Link
            href="/account/seller"
            className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
          >
            Set up seller profile
          </Link>
        </section>
      ) : seller.verification_status !== "verified" ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Seller verification required</h2>
            {badge ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Only verified sellers can post listings. Keep your seller details up
            to date while an administrator reviews your profile.
          </p>
          <Link
            href="/account/seller"
            className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
          >
            Go to seller dashboard
          </Link>
        </section>
      ) : !ready ? (
        <FormAlert tone="warning">
          Listing creation needs the marketplace database migrations. Apply the
          SQL migrations in{" "}
          <code className="font-mono text-xs">supabase/migrations</code>{" "}
          (locations, categories and listings) before posting a listing.
        </FormAlert>
      ) : (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold">Post a new listing</h2>
          <p className="mt-1 text-sm text-muted">
            All fields marked required are shown to buyers in search results and
            on your listing page.
          </p>
          <div className="mt-5">
            <ListingForm
              categories={categories.filter((item) => item.id !== null)}
              locations={directory.districts}
              userId={user.id}
              photosEnabled={photosEnabled}
            />
          </div>
        </section>
      )}
    </div>
  );
}
