import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import ListingForm from "@/components/account/ListingForm";
import { formatAccountDate, type SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingRelationError,
} from "@/lib/db-errors";
import { listingPhotoPublicUrl } from "@/lib/listing-photos";
import {
  directorySlugsForIds,
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
} from "@/lib/marketplace";
import {
  computeOnboardingProgress,
  isSellerRestricted,
  onboardingMeta,
} from "@/lib/seller-onboarding";
import { isUuid } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Edit Listing — CITYMarket",
  description: "Update a marketplace listing on CITYMarket.",
};

const BASE_COLUMNS =
  "id, slug, title, description, price, price_unit, condition, status, category_id, subcategory_id, district_id, locality_id, area, features";
const MODERATION_COLUMNS = `${BASE_COLUMNS}, moderation_note, moderated_at`;

type EditableListing = {
  id: string;
  slug: string;
  title: string;
  description: string;
  price: number | string;
  price_unit: string | null;
  condition: string;
  status: string;
  category_id: string;
  subcategory_id: string | null;
  district_id: string | null;
  locality_id: string | null;
  area: string | null;
  features: string[] | null;
  moderation_note?: string | null;
  moderated_at?: string | null;
};

type EditPhotoRow = {
  id: string;
  storage_path: string;
};

export default async function EditListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const { supabase, user } = await requireUser();

  const [sellerResult, listingResult, categories, directory, photosResult] =
    await Promise.all([
      supabase
        .from("seller_profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("listings")
        .select(MODERATION_COLUMNS)
        .eq("id", id)
        .eq("seller_id", user.id)
        .maybeSingle(),
      getPublicCategories(),
      getLocationDirectory(),
      supabase
        .from("listing_photos")
        .select("id, storage_path")
        .eq("listing_id", id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
    ]);

  let listingError = listingResult.error;
  let listing = listingResult.data as EditableListing | null;
  if (listingError && isMissingColumnError(listingError.code)) {
    const fallback = await supabase
      .from("listings")
      .select(BASE_COLUMNS)
      .eq("id", id)
      .eq("seller_id", user.id)
      .maybeSingle();
    listingError = fallback.error;
    listing = fallback.data as EditableListing | null;
  }

  if (listingError) {
    return (
      <div className="space-y-4">
        <Link
          href="/account/my-listings"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my listings
        </Link>
        <FormAlert tone="error">
          We could not load this listing right now. Please refresh the page or
          try again shortly.
        </FormAlert>
      </div>
    );
  }
  if (!listing) notFound();

  const seller = (sellerResult.data ?? null) as SellerProfile | null;
  const progress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const approved = progress?.status === "approved";
  const restricted = progress ? isSellerRestricted(progress.status) : false;
  const badge = progress ? onboardingMeta(progress.status) : null;
  const editableStatus =
    listing.status === "published" ||
    listing.status === "unpublished" ||
    listing.status === "pending_onboarding";
  const categoriesReady = isDatabaseCategories(categories);
  const locationsReady = directory.source === "database";
  const ready = categoriesReady && locationsReady;

  let photosEnabled = false;
  let existingPhotos: { id: string; path: string; url: string }[] = [];
  if (!photosResult.error) {
    photosEnabled = true;
    const rows = (photosResult.data ?? []) as EditPhotoRow[];
    existingPhotos = rows
      .map((row) => {
        const url = listingPhotoPublicUrl(row.storage_path);
        return url
          ? { id: row.id, path: row.storage_path, url }
          : null;
      })
      .filter(
        (photo): photo is { id: string; path: string; url: string } =>
          photo !== null
      );
  } else if (!isMissingRelationError(photosResult.error.code)) {
    photosEnabled = false;
  }

  const categoryById = new Map(
    categories
      .filter((item) => item.id)
      .map((item) => [item.id as string, item])
  );
  const rawCategory = categoryById.get(listing.category_id);
  const rawSubcategory = listing.subcategory_id
    ? categoryById.get(listing.subcategory_id)
    : undefined;
  let categorySlug = rawCategory?.slug ?? "";
  let subcategorySlug = rawSubcategory?.slug ?? "";
  if (rawCategory?.parentSlug) {
    categorySlug = rawCategory.parentSlug;
    subcategorySlug = rawCategory.slug;
  }

  const locationSlugs = directorySlugsForIds(
    directory,
    listing.district_id,
    listing.locality_id
  );
  const priceNumber = Number(listing.price);
  const priceDefault = Number.isFinite(priceNumber)
    ? String(priceNumber)
    : "";
  const moderationNote =
    typeof listing.moderation_note === "string"
      ? listing.moderation_note.trim()
      : "";

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/account/my-listings"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my listings
        </Link>
      </div>

      {listing.status === "removed" ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-red-800">
            This listing was removed
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-red-800">
            Marketplace staff removed this listing, so it can no longer be
            edited or republished. Contact CITYMarket support if you believe
            this was a mistake.
          </p>
          {moderationNote ? (
            <p className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-red-800">
              Note from marketplace staff: {moderationNote}
            </p>
          ) : null}
          {listing.moderated_at ? (
            <p className="mt-2 text-xs text-red-700">
              Removed {formatAccountDate(listing.moderated_at)}
            </p>
          ) : null}
        </section>
      ) : !seller ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold">
            Set up your seller profile first
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You need a seller profile before you can edit a listing.
          </p>
          <Link
            href="/account/seller"
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Set up seller profile
          </Link>
        </section>
      ) : restricted ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">
              Selling tools are restricted
            </h2>
            {badge ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
              >
                {badge.label}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Your seller account is currently restricted, so listings cannot be
            edited. Check your seller profile status on the seller dashboard.
          </p>
          <Link
            href="/account/seller/dashboard"
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Go to seller home
          </Link>
        </section>
      ) : !editableStatus ? (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold">This listing cannot be edited</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Only published, unpublished or private listings can be edited.
          </p>
          <Link
            href="/account/my-listings"
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Back to my products
          </Link>
        </section>
      ) : !ready ? (
        <FormAlert tone="warning">
          Editing products is not available right now. Please try again later.
        </FormAlert>
      ) : (
        <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold">Edit listing</h2>
          <p className="mt-1 text-sm text-muted">
            {approved
              ? "Update the listing details. Changes appear on the marketplace immediately."
              : "Update your private product. It stays hidden from buyers until your seller profile is complete and approved."}
          </p>
          {listing.status === "pending_onboarding" ? (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-900">
              {approved
                ? "This listing was held back during automatic publication. Saving it will publish it if it now meets marketplace rules."
                : "This product is saved privately and is not visible to buyers yet. It will be published automatically once your seller profile is approved."}
            </div>
          ) : null}
          {moderationNote ? (
            <div className="mt-4">
              <FormAlert tone="info">
                Note from marketplace staff: {moderationNote}
              </FormAlert>
            </div>
          ) : null}
          <div className="mt-5">
            <ListingForm
              categories={categories.filter((item) => item.id !== null)}
              locations={directory.districts}
              mode="edit"
              listingId={listing.id}
              userId={user.id}
              photosEnabled={photosEnabled}
              existingPhotos={existingPhotos}
              onboardingApproved={approved}
              defaults={{
                title: listing.title,
                description: listing.description,
                price: priceDefault,
                priceUnit: listing.price_unit ?? "",
                condition: listing.condition,
                categorySlug,
                subcategorySlug,
                districtSlug: locationSlugs.district,
                localitySlug: locationSlugs.locality,
                area: listing.area ?? "",
                features: (listing.features ?? []).join("\n"),
              }}
            />
          </div>
        </section>
      )}
    </div>
  );
}
