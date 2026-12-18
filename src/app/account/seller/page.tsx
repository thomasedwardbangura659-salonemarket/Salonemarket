import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import CategorySuggestionForm from "@/components/account/CategorySuggestionForm";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import {
  formatAccountDate,
  sellerTypeLabel,
  verificationMeta,
  type SellerProfile,
} from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  directorySlugsForIds,
  formatDirectoryLocation,
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
  slugsForLegacyCity,
} from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Seller Dashboard — CTMarket",
  description: "Set up and manage your CTMarket seller profile.",
};

function statusMessage(status: SellerProfile["verification_status"]): string {
  switch (status) {
    case "verified":
      return "Your seller profile is verified. Buyers can see that your account has been reviewed.";
    case "rejected":
      return "Your seller profile needs attention. Review your details, then save to put it back into the review queue.";
    case "suspended":
      return "Your seller profile is suspended. Please contact CTMarket support for help.";
    default:
      return "Your seller profile is awaiting review. Verification is never granted automatically.";
  }
}

export default async function SellerAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();

  const [sellerResult, directory, categories, suggestionResult] =
    await Promise.all([
      supabase
        .from("seller_profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      getLocationDirectory(),
      getPublicCategories(),
      supabase
        .from("category_suggestions")
        .select(
          "id, name, description, status, admin_note, parent_id, created_category_id, created_at"
        )
        .eq("suggested_by", user.id)
        .order("created_at", { ascending: false }),
    ]);

  const { data: sellerData, error } = sellerResult;
  const seller = (sellerData ?? null) as SellerProfile | null;
  const submitted = params.submitted === "1";
  const updated = params.updated === "1";
  const onboarding = params.onboarding === "1";
  const badge = seller ? verificationMeta(seller.verification_status) : null;

  const suggestionUnavailable =
    suggestionResult.error?.code === "42P01" ||
    suggestionResult.error?.code === "PGRST205";
  const suggestions = (suggestionResult.data ?? []) as {
    id: string;
    name: string;
    description: string;
    status: string;
    admin_note: string | null;
    parent_id: string | null;
    created_category_id: string | null;
    created_at: string;
  }[];
  const categoryById = new Map(
    categories.filter((item) => item.id).map((item) => [item.id as string, item])
  );
  const categoriesReady = isDatabaseCategories(categories);
  const sellerLocation = seller
    ? formatDirectoryLocation(
        directory,
        seller.district_id,
        seller.locality_id,
        seller.city
      )
    : "";
  const sellerSlugs = seller
    ? seller.district_id || seller.locality_id
      ? directorySlugsForIds(directory, seller.district_id, seller.locality_id)
      : slugsForLegacyCity(directory, seller.city)
    : { district: "", locality: "" };

  return (
    <div className="space-y-4">
      {submitted ? (
        <FormAlert tone="success">
          Your seller profile was submitted. It is now pending review — we will
          never verify a seller automatically.
        </FormAlert>
      ) : null}
      {updated ? (
        <FormAlert tone="success">
          Your seller details were saved.
        </FormAlert>
      ) : null}
      {onboarding ? (
        <FormAlert tone="info">
          Your seller account is ready. Complete the profile below and submit it
          for verification.
        </FormAlert>
      ) : null}
      {error?.code === "42P01" ? (
        <FormAlert tone="warning">
          The seller profile tables are not set up yet. Apply the SQL migrations
          in <code className="font-mono text-xs">supabase/migrations</code>{" "}
          before submitting.
        </FormAlert>
      ) : null}

      {seller ? (
        <>
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {seller.store_name}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {sellerTypeLabel(seller.seller_type)} · {sellerLocation}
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

            <p className="mt-4 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm leading-relaxed text-foreground">
              {statusMessage(seller.verification_status)}
            </p>

            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Contact phone</dt>
                <dd className="mt-0.5 font-medium">{seller.contact_phone}</dd>
              </div>
              <div>
                <dt className="text-muted">Area</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.area || "Not specified"}
                </dd>
              </div>
              {seller.seller_type === "business" ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted">Business address</dt>
                  <dd className="mt-0.5 font-medium">
                    {seller.business_address || "Not specified"}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted">Submitted</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Verified</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.verified_at)}
                </dd>
              </div>
            </dl>

            <div className="mt-4">
              <p className="text-sm text-muted">About the store</p>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">
                {seller.description}
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Edit seller details</h2>
            <p className="mt-1 text-sm text-muted">
              You can update your details at any time. Verification status is
              controlled by CTMarket, not by this form.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="edit"
                locations={directory.districts}
                defaults={{
                  sellerType: seller.seller_type,
                  storeName: seller.store_name,
                  contactPhone: seller.contact_phone,
                  district: sellerSlugs.district,
                  locality: sellerSlugs.locality,
                  area: seller.area ?? "",
                  description: seller.description,
                  businessAddress: seller.business_address ?? "",
                }}
              />
            </div>
            {seller.verification_status === "verified" ? (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Link
                  href="/account/my-listings/new"
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                >
                  Post a new listing
                </Link>
                <Link
                  href="/account/seller/dashboard"
                  className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  Seller dashboard
                </Link>
                <Link
                  href="/account/seller/inventory"
                  className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  Manage inventory
                </Link>
                <Link
                  href="/account/seller/orders"
                  className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  View orders
                </Link>
                <Link
                  href="/account/my-listings"
                  className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  My listings
                </Link>
              </div>
            ) : (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Link
                  href="/account/seller/dashboard"
                  className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  Open seller dashboard →
                </Link>
              </div>
            )}
          </section>

          <section
            id="suggest-category"
            className="scroll-mt-24 rounded-xl border border-border bg-white p-5 sm:p-6"
          >
            <h2 className="text-base font-semibold">Suggest a new category</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              If no existing category fits your products, suggest one here. An
              administrator reviews every suggestion before it becomes public.
            </p>

            {suggestionUnavailable ? (
              <FormAlert tone="warning">
                Category suggestions are not set up yet. Apply{" "}
                <code className="font-mono text-xs">
                  supabase/migrations/20261214120100_categories.sql
                </code>{" "}
                to enable them.
              </FormAlert>
            ) : !categoriesReady ? (
              <div className="mt-4">
                <FormAlert tone="warning">
                  Category suggestions need the category database migration.
                  Apply{" "}
                  <code className="font-mono text-xs">
                    supabase/migrations/20261214120100_categories.sql
                  </code>{" "}
                  first.
                </FormAlert>
              </div>
            ) : (
              <div className="mt-5">
                <CategorySuggestionForm categories={categories} />
              </div>
            )}

            {suggestions.length > 0 ? (
              <div className="mt-6 border-t border-border pt-4">
                <h3 className="text-sm font-semibold">Your suggestions</h3>
                <ul className="mt-3 space-y-2">
                  {suggestions.map((suggestion) => {
                    const statusStyles =
                      suggestion.status === "approved"
                        ? "border-green-200 bg-green-50 text-green-800"
                        : suggestion.status === "rejected"
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-amber-200 bg-amber-50 text-amber-800";
                    const statusLabel =
                      suggestion.status === "approved"
                        ? "Approved"
                        : suggestion.status === "rejected"
                          ? "Rejected"
                          : "Pending review";
                    const parentName = suggestion.parent_id
                      ? categoryById.get(suggestion.parent_id)?.name
                      : null;
                    const createdCategory = suggestion.created_category_id
                      ? categoryById.get(suggestion.created_category_id)
                      : null;
                    return (
                      <li
                        key={suggestion.id}
                        className="rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{suggestion.name}</p>
                            <p className="mt-0.5 text-xs text-muted">
                              {parentName
                                ? `Subcategory of ${parentName}`
                                : "Top-level category"}{" "}
                              · {formatAccountDate(suggestion.created_at)}
                            </p>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusStyles}`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        {suggestion.admin_note ? (
                          <p className="mt-2 text-xs leading-relaxed text-muted">
                            Admin note: {suggestion.admin_note}
                          </p>
                        ) : null}
                        {suggestion.status === "approved" && createdCategory ? (
                          <Link
                            href={`/categories/${createdCategory.slug}`}
                            className="mt-2 inline-block text-xs font-semibold text-primary-text hover:text-primary-text-hover"
                          >
                            View category →
                          </Link>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Become a seller</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Add a seller profile to tell buyers who you are and where you
              operate. Individual sellers and registered businesses are both
              welcome.
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Choose individual or business selling.
              </li>
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Submit details for verification — no automatic approval.
              </li>
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Update your details whenever your business changes.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Seller profile</h2>
            <p className="mt-1 text-sm text-muted">
              All fields marked required are needed for review.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="create"
                locations={directory.districts}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
