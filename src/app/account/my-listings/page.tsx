import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import ListingStatusForm from "@/components/account/ListingStatusForm";
import RemoveListingForm from "@/components/account/RemoveListingForm";
import CopyProductLink from "@/components/account/CopyProductLink";
import Pagination from "@/components/Pagination";
import { formatPrice, getProduct } from "@/data/catalog";
import {
  formatAccountDate,
  type SellerProfile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  formatDirectoryLocation,
  getLocationDirectory,
  getPublicCategories,
} from "@/lib/marketplace";
import {
  canManageListings,
  computeOnboardingProgress,
  isSellerRestricted,
  onboardingMeta,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "My Products — CITYMarket",
  description: "Manage the products you sell on CITYMarket.",
};

const PAGE_SIZE = 20;

const BASE_COLUMNS =
  "id, slug, title, price, price_unit, condition, status, category_id, subcategory_id, district_id, locality_id, area, created_at";
const MODERATION_COLUMNS = "moderation_note, moderated_at";

type OwnListing = {
  id: string;
  slug: string;
  title: string;
  price: number | string;
  price_unit: string | null;
  condition: string;
  status: string;
  category_id: string;
  subcategory_id: string | null;
  district_id: string | null;
  locality_id: string | null;
  area: string | null;
  created_at: string;
  moderation_note?: string | null;
  moderated_at?: string | null;
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function myListingsHref(page: number): string {
  return page > 1 ? `/account/my-listings?page=${page}` : "/account/my-listings";
}

function statusMeta(status: string): { label: string; className: string } {
  switch (status) {
    case "published":
      return {
        label: "Live",
        className: "border-green-200 bg-green-50 text-green-800",
      };
    case "unpublished":
      return {
        label: "Hidden",
        className: "border-gray-300 bg-gray-100 text-gray-700",
      };
    case "pending_onboarding":
      return {
        label: "Private — not live yet",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    default:
      return {
        label: "Removed",
        className: "border-red-200 bg-red-50 text-red-700",
      };
  }
}

export default async function MyListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();

  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  function listingQuery(columns: string) {
    return supabase
      .from("listings")
      .select(columns, { count: "exact" })
      .eq("seller_id", user.id)
      .neq("status", "removed")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
  }

  const [sellerResult, initialListingResult, categories, directory] =
    await Promise.all([
      supabase
        .from("seller_profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      listingQuery(`${BASE_COLUMNS}, ${MODERATION_COLUMNS}`),
      getPublicCategories(),
      getLocationDirectory(),
    ]);

  let listingResult = initialListingResult;
  if (
    listingResult.error &&
    isMissingColumnError(listingResult.error.code)
  ) {
    listingResult = await listingQuery(BASE_COLUMNS);
  }

  const seller = (sellerResult.data ?? null) as SellerProfile | null;
  const listingError = listingResult.error;
  const listingsUnavailable =
    isMissingRelationError(listingError?.code) ||
    isMissingColumnError(listingError?.code);
  const listingsFailed = Boolean(listingError) && !listingsUnavailable;

  const total = listingResult.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total > 0 && requestedPage > totalPages) {
    redirect(myListingsHref(totalPages));
  }
  const page = Math.min(requestedPage, totalPages);
  const listings = (listingResult.data ?? []) as unknown as OwnListing[];
  const categoryById = new Map(
    categories
      .filter((item) => item.id)
      .map((item) => [item.id as string, item])
  );

  const created = params.created === "1";
  const createdPrivate = params.private === "1";
  const published = params.published === "1";
  const unpublished = params.unpublished === "1";
  const edited = params.edited === "1";
  const removed = params.removed === "1";
  const photoError = params.photoError === "1";
  const stockError = params.stockError === "1";
  const progress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const canSell = progress ? canManageListings(progress.status) : false;
  const restricted = progress ? isSellerRestricted(progress.status) : false;
  const sellerBadge = progress ? onboardingMeta(progress.status) : null;

  return (
    <div className="space-y-4">
      {created && createdPrivate && photoError ? (
        <FormAlert tone="warning">
          Your product was saved privately, but the pictures could not be
          saved. Edit the product to try adding them again.
        </FormAlert>
      ) : created && createdPrivate ? (
        <FormAlert tone="info">
          Your product was saved privately. It goes live automatically when you
          complete your seller information.
        </FormAlert>
      ) : created && photoError ? (
        <FormAlert tone="warning">
          Your product is live, but the pictures could not be saved. Edit the
          product to try adding them again.
        </FormAlert>
      ) : created ? (
        <FormAlert tone="success">
          Your product is live and people can now see it on CITYMarket.
        </FormAlert>
      ) : null}
      {removed ? (
        <FormAlert tone="success">Your product has been removed from the marketplace.</FormAlert>
      ) : null}
      {stockError ? (
        <FormAlert tone="warning">
          Your product was saved, but the number available could not be saved.
          You can set how many you have in Manage my products.
        </FormAlert>
      ) : null}
      {edited && photoError ? (
        <FormAlert tone="warning">
          Your changes were saved, but the picture update did not work. Your
          old pictures were kept.
        </FormAlert>
      ) : edited ? (
        <FormAlert tone="success">Your product changes were saved.</FormAlert>
      ) : null}
      {published ? (
        <FormAlert tone="success">Your product is live again.</FormAlert>
      ) : null}
      {unpublished ? (
        <FormAlert tone="info">
          Your product is hidden. People cannot see it until you make it live
          again.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">My products</h2>
            <p className="mt-1 text-sm text-muted">
              {progress?.status === "approved"
                ? "Products you add are shown to buyers as soon as you post them."
                : "Products you add now are kept private until you complete your seller information."}
            </p>
          </div>
          {canSell ? (
            <Link
              href="/account/my-listings/new"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              + ADD YOUR PRODUCT
            </Link>
          ) : null}
        </div>

        {!seller ? (
          <div className="mt-4 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm leading-relaxed text-foreground">
            You need a seller account before you can sell products.{" "}
            <Link
              href="/account/seller"
              className="font-semibold text-primary-text hover:text-primary-text-hover"
            >
              Become a seller
            </Link>
            . Or{" "}
            <Link
              href="/advertisements/new"
              className="font-semibold text-primary-text hover:text-primary-text-hover"
            >
              post an advertisement
            </Link>{" "}
            with your normal account.
          </div>
        ) : progress && progress.status === "incomplete" ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-900">
            {sellerBadge ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${sellerBadge.className}`}
              >
                {sellerBadge.label}
              </span>
            ) : null}
            <span>
              Your seller information is {progress.percent}% complete. You can
              add products now — they stay private until your information is
              complete.
            </span>
            <Link
              href="/account/seller/dashboard"
              className="font-semibold underline"
            >
              Complete your seller information
            </Link>
          </div>
        ) : restricted && sellerBadge ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm leading-relaxed text-foreground">
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${sellerBadge.className}`}
            >
              {sellerBadge.label}
            </span>
            <span>
              Selling is paused on this account. You can hide live products,
              but you cannot add or edit products right now.
            </span>
            <Link
              href="/account/seller/dashboard"
              className="font-semibold text-primary-text hover:text-primary-text-hover"
            >
              Seller home
            </Link>
          </div>
        ) : null}
      </section>

      {listingsUnavailable ? (
        <FormAlert tone="warning">
          Products are not available right now. Please try again later.
        </FormAlert>
      ) : listingsFailed ? (
        <FormAlert tone="error">
          Your products could not be loaded right now. Refresh the page to try
          again.
        </FormAlert>
      ) : listings.length === 0 ? (
        <section className="rounded-xl border border-border bg-white p-8 text-center">
          <h3 className="text-lg font-bold">No products yet</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            {progress?.status === "approved"
              ? "Add your first product with a name, pictures, price and location so buyers across Sierra Leone can find it."
              : canSell
                ? "You can add your first product now. It stays private and goes live automatically once you complete your seller information."
                : "Selling is paused for this account right now."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {canSell ? (
              <Link
                href="/account/my-listings/new"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                + ADD YOUR PRODUCT
              </Link>
            ) : (
              <Link
                href="/account/seller/dashboard"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                Go to seller home
              </Link>
            )}
            <Link
              href="/products"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-6 py-2.5 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Browse products
            </Link>
          </div>
        </section>
      ) : (
        <div className="space-y-3">
          {listings.map((listing) => {
            const badge = statusMeta(listing.status);
            const categoryLabel =
              categoryById.get(listing.category_id)?.name ?? "Category";
            const subcategoryLabel = listing.subcategory_id
              ? categoryById.get(listing.subcategory_id)?.name
              : null;
            const area = listing.area?.trim();
            const location = formatDirectoryLocation(
              directory,
              listing.district_id,
              listing.locality_id,
              "Sierra Leone"
            );
            const publicSlug = getProduct(listing.slug)
              ? `listing-${listing.slug}`
              : listing.slug;
            const moderationNote = listing.moderation_note?.trim();
            const editable =
              canSell &&
              (listing.status === "published" ||
                listing.status === "unpublished" ||
                listing.status === "pending_onboarding");
            const canToggleStatus =
              canSell &&
              (listing.status === "published" ||
                listing.status === "unpublished" ||
                (listing.status === "pending_onboarding" &&
                  progress?.status === "approved"));
            const canTakeDown =
              restricted && listing.status === "published";
            return (
              <article
                key={listing.id}
                className="rounded-xl border border-border bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      {categoryLabel}
                      {subcategoryLabel ? ` · ${subcategoryLabel}` : ""}
                    </p>
                    <h3 className="mt-1 text-base font-semibold">
                      {listing.title}
                    </h3>
                    <p className="mt-1 text-sm text-muted">
                      {location}
                      {area ? ` · ${area}` : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {moderationNote ? (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-800">
                    <span className="font-semibold">
                      Note from CITYMarket:
                    </span>{" "}
                    {moderationNote}
                    {listing.moderated_at ? (
                      <span className="mt-1 block text-red-700/80">
                        {formatAccountDate(listing.moderated_at)}
                      </span>
                    ) : null}
                  </div>
                ) : listing.status === "removed" ? (
                  <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-800">
                    This product was removed by CITYMarket moderation and can no
                    longer be edited.
                  </p>
                ) : listing.status === "pending_onboarding" ? (
                  <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                    {progress?.status === "approved"
                      ? "This product was held back when it was checked automatically because it did not meet CITYMarket rules. Edit it to fix the problem and save to publish."
                      : "This product is private and buyers cannot see it yet. It goes live automatically once you complete your seller information, if it meets CITYMarket rules."}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-base font-bold text-primary-text">
                      {formatPrice(Number(listing.price))}
                      {listing.price_unit ? (
                        <span className="ml-1 text-xs font-normal text-muted">
                          {listing.price_unit}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {listing.condition} · Posted{" "}
                      {formatAccountDate(listing.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {listing.status === "published" ? (
                      <>
                        <Link
                          href={`/products/${publicSlug}`}
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                        >
                          View product
                        </Link>
                        <CopyProductLink
                          url={`https://ctmarket.vercel.app/products/${encodeURIComponent(publicSlug)}`}
                        />
                      </>
                    ) : null}
                    {editable ? (
                      <Link
                        href={`/account/my-listings/${listing.id}/edit`}
                        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                      >
                        Edit
                      </Link>
                    ) : null}
                    {canToggleStatus ? (
                      <ListingStatusForm
                        listingId={listing.id}
                        status={
                          listing.status === "published"
                            ? "published"
                            : listing.status === "pending_onboarding"
                              ? "pending_onboarding"
                              : "unpublished"
                        }
                      />
                    ) : null}
                    {listing.status !== "removed" ? (
                      <RemoveListingForm listingId={listing.id} title={listing.title} />
                    ) : null}
                    {!canSell && canTakeDown ? (
                      <ListingStatusForm
                        listingId={listing.id}
                        target="unpublished"
                        label="Take down"
                      />
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        buildHref={myListingsHref}
      />
    </div>
  );
}
