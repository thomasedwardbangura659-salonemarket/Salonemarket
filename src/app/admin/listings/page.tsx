/* eslint-disable @next/next/no-img-element */

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import { formatPrice } from "@/data/catalog";
import {
  formatAccountDate,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import {
  isMissingColumnError,
  isMissingRelationError,
  sanitizeSearchTerm,
} from "@/lib/db-errors";
import { requireAdminPermission } from "@/lib/admin-permissions";
import { listingPhotoPublicUrl } from "@/lib/listing-photos";
import {
  formatDirectoryLocation,
  getLocationDirectory,
  getPublicCategories,
} from "@/lib/marketplace";
import { moderateListingAction } from "../actions";

export const metadata: Metadata = {
  title: "Listings — Founder Admin",
  description: "Review and moderate CTMarket seller listings.",
};

const PAGE_SIZE = 20;

const BASE_COLUMNS =
  "id, slug, title, price, price_unit, condition, status, seller_id, seller_name, category_id, subcategory_id, district_id, locality_id, area, created_at";
const MODERATION_COLUMNS = "moderation_note, moderated_at";

type AdminListing = {
  id: string;
  slug: string;
  title: string;
  price: number | string;
  price_unit: string | null;
  condition: string;
  status: string;
  seller_id: string;
  seller_name: string | null;
  category_id: string;
  subcategory_id: string | null;
  district_id: string | null;
  locality_id: string | null;
  area: string | null;
  created_at: string;
  moderation_note?: string | null;
  moderated_at?: string | null;
};

type PhotoRow = {
  listing_id: string;
  storage_path: string;
};

type SellerLookup = Pick<
  SellerProfile,
  "user_id" | "store_name" | "verification_status"
> & { onboarding_status?: string | null };

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "published", label: "Published" },
  { value: "unpublished", label: "Unpublished" },
  { value: "pending_onboarding", label: "Private — profile incomplete" },
  { value: "removed", label: "Removed" },
];

const VALID_STATUSES = [
  "published",
  "unpublished",
  "pending_onboarding",
  "removed",
];

const MODERATED_MESSAGES: Record<string, string> = {
  published: "Listing published. It is now visible on the public marketplace.",
  unpublished: "Listing unpublished. Buyers can no longer see it.",
  removed: "Listing removed. The seller can see the moderation note.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have permission to moderate listings.",
  invalid:
    "That request was invalid. Check the note is under 500 characters and try again.",
  "not-found": "That listing could not be found.",
  migration:
    "Listing moderation is not available right now. Please try again later.",
  unknown: "The change could not be saved. Please try again.",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return sanitizeSearchTerm(firstParam(value), 80);
}

function listingsHref(status: string, term: string, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (term) params.set("q", term);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/listings?${query}` : "/admin/listings";
}

function statusMeta(status: string): { label: string; className: string } {
  switch (status) {
    case "published":
      return {
        label: "Published",
        className: "border-green-200 bg-green-50 text-green-800",
      };
    case "unpublished":
      return {
        label: "Unpublished",
        className: "border-gray-300 bg-gray-100 text-gray-700",
      };
    case "pending_onboarding":
      return {
        label: "Private — profile incomplete",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    default:
      return {
        label: "Removed",
        className: "border-red-200 bg-red-50 text-red-700",
      };
  }
}

// Store names can differ: SellerProfile.user_id is looked up per listing seller.
type ListingSellerProfile = Pick<
  SellerProfile,
  "store_name" | "verification_status"
> & { user_id: string; onboarding_status?: string | null };

export default async function AdminListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminPermission("product_moderation");
  const { supabase } = access;
  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);

  const statusParam = firstParam(params.status);
  const status = VALID_STATUSES.includes(statusParam) ? statusParam : "";
  const term = cleanTerm(params.q);
  const moderated = firstParam(params.moderated);
  const errorParam = firstParam(params.error);
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  function listingsQuery(columns: string) {
    let query = supabase
      .from("listings")
      .select(columns, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (status) query = query.eq("status", status);
    if (term) {
      query = query.or(
        `title.ilike.%${term}%,seller_name.ilike.%${term}%,area.ilike.%${term}%`
      );
    }
    return query;
  }

  let result = await listingsQuery(`${BASE_COLUMNS}, ${MODERATION_COLUMNS}`);
  let moderationAvailable = true;
  if (result.error && isMissingColumnError(result.error.code)) {
    moderationAvailable = false;
    result = await listingsQuery(BASE_COLUMNS);
  }

  const listingError = result.error;
  const listingsMissing = isMissingRelationError(listingError?.code);
  const loadFailed = Boolean(listingError) && !listingsMissing;

  const total = result.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (total > 0 && requestedPage > totalPages) {
    redirect(listingsHref(status, term, totalPages));
  }

  const page = Math.min(requestedPage, totalPages);
  const listings = (result.data ?? []) as unknown as AdminListing[];

  const categoryById = new Map(
    categories
      .filter((item) => item.id)
      .map((item) => [item.id as string, item])
  );

  const photoByListing = new Map<string, string>();
  const sellerByUser = new Map<string, ListingSellerProfile>();

  if (listings.length > 0) {
    const listingIds = listings.map((item) => item.id);
    const sellerIds = [...new Set(listings.map((item) => item.seller_id))];

    const [photoResult, sellerResult] = await Promise.all([
      supabase
        .from("listing_photos")
        .select("listing_id, storage_path")
        .in("listing_id", listingIds)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("seller_profiles")
        .select("user_id, store_name, verification_status, onboarding_status")
        .in("user_id", sellerIds),
    ]);

    let sellerRows = (sellerResult.data ?? []) as SellerLookup[];
    if (sellerResult.error && isMissingColumnError(sellerResult.error.code)) {
      const legacySellers = await supabase
        .from("seller_profiles")
        .select("user_id, store_name, verification_status")
        .in("user_id", sellerIds);
      sellerRows = (legacySellers.data ?? []) as SellerLookup[];
    }

    if (!photoResult.error) {
      for (const row of (photoResult.data ?? []) as PhotoRow[]) {
        if (photoByListing.has(row.listing_id)) continue;
        const url = listingPhotoPublicUrl(row.storage_path);
        if (url) photoByListing.set(row.listing_id, url);
      }
    }

    for (const row of sellerRows) {
      sellerByUser.set(row.user_id, {
        user_id: row.user_id,
        store_name: row.store_name,
        verification_status: row.verification_status as VerificationStatus,
        onboarding_status: row.onboarding_status,
      });
    }
  }

  return (
    <div className="space-y-4">
      {moderated && MODERATED_MESSAGES[moderated] ? (
        <FormAlert tone="success">{MODERATED_MESSAGES[moderated]}</FormAlert>
      ) : null}
      {errorParam ? (
        <FormAlert tone="error">
          {ERROR_MESSAGES[errorParam] ?? ERROR_MESSAGES.unknown}
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Listings</h2>
            <p className="mt-1 text-sm text-muted">
              Review seller listings and publish, unpublish or remove them.
              Moderation notes are shown to the seller in My Listings.
            </p>
          </div>
          <p className="text-sm text-muted">
            {total} {total === 1 ? "listing" : "listings"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((filter) => {
            const active = filter.value === status;
            return (
              <Link
                key={filter.value || "all"}
                href={listingsHref(filter.value, term, 1)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-10 items-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary-light text-primary-text"
                    : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
                }`}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>

        <form method="get" className="mt-3 flex flex-wrap gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={term}
            placeholder="Search title, seller or area"
            aria-label="Search listings"
            className="min-w-0 flex-1 rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term || status ? (
            <Link
              href="/admin/listings"
              className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {listingsMissing ? (
        <FormAlert tone="warning">
          Listings are not available right now. Please try again later.
        </FormAlert>
      ) : loadFailed ? (
        <FormAlert tone="error">
          Listings could not be loaded right now. Refresh the page to try again.
        </FormAlert>
      ) : (
        <>
          {!moderationAvailable ? (
            <FormAlert tone="warning">
              Moderation notes are not available yet. Apply{" "}
              <code className="font-mono text-xs">
                supabase/migrations/20261215120000_listing_photos_and_moderation.sql
              </code>{" "}
              to enable listing moderation.
            </FormAlert>
          ) : null}

          {listings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
              <h2 className="text-base font-semibold">No listings found</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                {term || status
                  ? "No listings match these filters."
                  : "Listings posted by approved sellers will appear here."}
              </p>
            </div>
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
                const photo = photoByListing.get(listing.id);
                const seller = sellerByUser.get(listing.seller_id);
                const moderationNote = listing.moderation_note?.trim();

                return (
                  <article
                    key={listing.id}
                    className="rounded-xl border border-border bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        {photo ? (
                          <img
                            src={photo}
                            alt=""
                            loading="lazy"
                            className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
                          />
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 px-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted">
                            No photo
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            {categoryLabel}
                            {subcategoryLabel ? ` · ${subcategoryLabel}` : ""}
                          </p>
                          <h3 className="mt-0.5 text-base font-semibold">
                            {listing.title}
                          </h3>
                          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                            <span>
                              {seller?.store_name ??
                                listing.seller_name ??
                                "Unknown seller"}
                            </span>
                            {seller ? (
                              <SellerStatusBadge
                                status={seller.verification_status}
                                onboardingStatus={seller.onboarding_status}
                              />
                            ) : null}
                          </p>
                          <p className="mt-1 text-xs text-muted">
                            {location}
                            {area ? ` · ${area}` : ""} ·{" "}
                            {formatPrice(Number(listing.price))}
                            {listing.price_unit
                              ? ` ${listing.price_unit}`
                              : ""}{" "}
                            · {listing.condition} · Posted{" "}
                            {formatAccountDate(listing.created_at)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {moderationNote || listing.moderated_at ? (
                      <div className="mt-3 rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs leading-relaxed text-foreground">
                        {moderationNote ? (
                          <p>
                            <span className="font-semibold">
                              Last moderation note:
                            </span>{" "}
                            {moderationNote}
                          </p>
                        ) : null}
                        {listing.moderated_at ? (
                          <p className="mt-1 text-muted">
                            Last moderated{" "}
                            {formatAccountDate(listing.moderated_at)}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {moderationAvailable ? (
                      <form
                        action={moderateListingAction}
                        className="mt-4 space-y-2 border-t border-border pt-3"
                      >
                        <input
                          type="hidden"
                          name="listingId"
                          value={listing.id}
                        />
                        <input
                          type="hidden"
                          name="returnStatus"
                          value={status}
                        />
                        <input
                          type="hidden"
                          name="returnQuery"
                          value={term}
                        />
                        <input
                          type="hidden"
                          name="returnPage"
                          value={String(page)}
                        />
                        <label
                          htmlFor={`note-${listing.id}`}
                          className="block text-xs font-medium text-muted"
                        >
                          Moderation note (optional, shown to the seller)
                        </label>
                        <textarea
                          id={`note-${listing.id}`}
                          name="note"
                          rows={2}
                          maxLength={500}
                          defaultValue={listing.moderation_note ?? ""}
                          placeholder="Explain why the listing is being changed."
                          className="w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
                        />
                        <div className="flex flex-wrap gap-2">
                          {listing.status !== "published" ? (
                            <button
                              type="submit"
                              name="decision"
                              value="published"
                              className="inline-flex min-h-10 items-center rounded-lg border border-primary bg-primary px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary-hover"
                            >
                              Publish
                            </button>
                          ) : null}
                          {listing.status === "published" ? (
                            <button
                              type="submit"
                              name="decision"
                              value="unpublished"
                              className="inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
                            >
                              Unpublish
                            </button>
                          ) : null}
                          {listing.status !== "removed" ? (
                            <button
                              type="submit"
                              name="decision"
                              value="removed"
                              className="inline-flex min-h-10 items-center rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}

          <Pagination
            page={page}
            totalPages={totalPages}
            buildHref={(target) => listingsHref(status, term, target)}
          />
        </>
      )}
    </div>
  );
}
