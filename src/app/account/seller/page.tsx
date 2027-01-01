import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import CategorySuggestionForm from "@/components/account/CategorySuggestionForm";
import SellerOnboardingStatus from "@/components/account/SellerOnboardingStatus";
import SellerProfileForm from "@/components/account/SellerProfileForm";
import SellerWhatsAppNotifications from "@/components/account/SellerWhatsAppNotifications";
import VerificationPhotoCapture from "@/components/account/VerificationPhotoCapture";
import {
  formatAccountDate,
  sellerTypeLabel,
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
import {
  canManageListings,
  canManageSellerProfile,
  computeOnboardingProgress,
  onboardingMeta,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "Seller Profile — CITYMarket",
  description: "Complete your seller profile and manage your CITYMarket seller details.",
};

export default async function SellerAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();
  const email = user.email ?? "";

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

  const progress = seller
    ? computeOnboardingProgress(seller, email)
    : null;
  const migrationPending =
    seller !== null && typeof seller.onboarding_status !== "string";

  const sellerLocation = seller
    ? formatDirectoryLocation(
        directory,
        seller.district_id,
        seller.locality_id,
        seller.city ?? ""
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
          Your seller details were saved.
        </FormAlert>
      ) : null}
      {updated ? (
        <FormAlert tone="success">
          Your seller details were saved.
        </FormAlert>
      ) : null}
      {error && (error.code === "42P01" || error.code === "PGRST205") ? (
        <FormAlert tone="warning">
          Seller profiles are not available right now. Please try again later.
        </FormAlert>
      ) : null}

      {seller && progress ? (
        <>
          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {seller.store_name}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {sellerTypeLabel(seller.seller_type)}
                  {sellerLocation ? ` · ${sellerLocation}` : ""}
                </p>
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  onboardingMeta(progress.status).className
                }`}
              >
                {onboardingMeta(progress.status).label}
              </span>
            </div>
          </section>

          <SellerOnboardingStatus progress={progress} seller={seller} />

          {migrationPending ? (
            <FormAlert tone="warning">
              Your seller profile is missing some newer features. Please try
              again later.
            </FormAlert>
          ) : null}

          <section
            id="business-details"
            className="scroll-mt-24 rounded-xl border border-border bg-white p-5 sm:p-6"
          >
            <h2 className="text-base font-semibold">Business information</h2>
            <p className="mt-1 text-sm text-muted">
              These details stay private until your seller profile is complete.
            </p>

            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Full legal name</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.legal_name?.trim() || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Business category</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.business_category?.trim() || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Contact phone / WhatsApp</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.contact_phone || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Email address</dt>
                <dd className="mt-0.5 break-all font-medium">
                  {email || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Business location</dt>
                <dd className="mt-0.5 font-medium">
                  {sellerLocation || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Area</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.area || "Not specified"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted">Physical business address</dt>
                <dd className="mt-0.5 font-medium">
                  {seller.business_address || "Not provided"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Profile submitted</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.onboarding_submitted_at ?? null)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Approved on</dt>
                <dd className="mt-0.5 font-medium">
                  {formatAccountDate(seller.onboarding_approved_at ?? null)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted">About the store</dt>
                <dd className="mt-1 whitespace-pre-line text-sm leading-relaxed">
                  {seller.description || "Not provided"}
                </dd>
              </div>
            </dl>

            <p className="mt-4 text-sm leading-relaxed text-muted">
              Your contact phone / WhatsApp number is shared with buyers so
              they can call you or send WhatsApp order enquiries. Keep it up to
              date; use a number that has WhatsApp.
            </p>

            <div className="mt-5 border-t border-border pt-5">
              {canManageSellerProfile(progress.status) ? (
                <>
                  <h3 className="text-sm font-semibold">
                    {progress.status === "approved"
                      ? "Update seller details"
                      : "Complete your business information"}
                  </h3>
                  <p className="mt-1 text-sm text-muted">
                    You can update these details at any time. Your status only
                    changes when everything is complete or when a founder
                    restricts the account.
                  </p>
                  <div className="mt-4">
                    <SellerProfileForm
                      mode="edit"
                      locations={directory.districts}
                      email={email}
                      defaults={{
                        sellerType: seller.seller_type,
                        storeName: seller.store_name,
                        legalName: seller.legal_name ?? "",
                        contactPhone: seller.contact_phone ?? "",
                        district: sellerSlugs.district,
                        locality: sellerSlugs.locality,
                        area: seller.area ?? "",
                        description: seller.description ?? "",
                        businessAddress: seller.business_address ?? "",
                        businessCategory: seller.business_category ?? "",
                      }}
                    />
                  </div>
                </>
              ) : (
                <FormAlert tone="warning">
                  {progress.status === "suspended"
                    ? "Business information cannot be edited while your seller account is suspended. Contact CITYMarket support for help."
                    : "Business information cannot be edited because your seller privileges have been revoked. Contact CITYMarket support if you believe this was a mistake."}
                </FormAlert>
              )}
            </div>
          </section>

          <SellerWhatsAppNotifications
            enabled={seller.whatsapp_order_notifications_opt_in === true}
          />

          <section
            id="live-photo"
            className="scroll-mt-24 rounded-xl border border-border bg-white p-5 sm:p-6"
          >
            <h2 className="text-base font-semibold">Verification photo</h2>
            {progress.status === "approved" ? (
              seller.profile_photo_path ? (
                <div className="mt-3 space-y-2 text-sm">
                  <p className="rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-green-900">
                    Your verification photo was submitted on{" "}
                    {formatAccountDate(
                      seller.profile_photo_submitted_at ?? null
                    )}
                    . It is stored privately and is never shown on your public
                    seller profile or product listings.
                  </p>
                  <p className="text-xs text-muted">
                    Photo storage permission recorded{" "}
                    {formatAccountDate(seller.profile_photo_consent_at ?? null)}.
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Your account was approved before verification photos were
                  introduced, so a photo is not required for your current
                  approved status.
                </p>
              )
            ) : progress.status === "incomplete" ? (
              <>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Take a live photo with your device camera. The photo is stored
                  privately, needs your permission, and is never used as a
                  public product or profile picture.
                </p>
                <div className="mt-4">
                  <VerificationPhotoCapture userId={user.id} />
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {progress.status === "suspended"
                  ? "Verification photo capture is not available while your seller account is suspended."
                  : "Verification photo capture is not available because your seller privileges have been revoked."}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Seller tools</h2>
            {canManageListings(progress.status) ? (
              <>
                <p className="mt-1 text-sm text-muted">
                  {progress.status === "approved"
                    ? "Your shop is live. Manage your products, stock and orders below."
                    : "You can add products and stock now. Your products are saved privately until your seller profile is complete."}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Link
                    href="/account/my-listings/new"
                    className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-2.5 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
                  >
                    {progress.status === "approved"
                      ? "Add a new product"
                      : "Add a product (saved privately)"}
                  </Link>
                  <Link
                    href="/account/seller/dashboard"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                  >
                    Seller home
                  </Link>
                  <Link
                    href="/account/my-listings"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                  >
                    My products
                  </Link>
                  <Link
                    href="/account/seller/inventory"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                  >
                    Manage stock
                  </Link>
                  <Link
                    href="/account/seller/orders"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                  >
                    View orders
                  </Link>
                </div>
              </>
            ) : (
              <div className="mt-3">
                <p className="text-sm text-muted">
                  Selling tools are restricted while your account is{" "}
                  {progress.status === "suspended" ? "suspended" : "revoked"}.
                  You can still review your dashboard and order history.
                </p>
                <Link
                  href="/account/seller/dashboard"
                  className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                >
                  Open seller home →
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
                Category suggestions are not available right now. Please try
                again later.
              </FormAlert>
            ) : !categoriesReady ? (
              <div className="mt-4">
                <FormAlert tone="warning">
                  Category suggestions are not available right now. Please try
                  again later.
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
                            className="mt-2 inline-flex min-h-9 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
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
            <h2 className="text-lg font-bold">
              Complete your seller profile
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Welcome! Complete your seller profile to start selling on CITYMarket.
              Add your business information first, then take your live
              verification photo.
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Choose individual or business selling and add your business
                details.
              </li>
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Take your live verification photo with your device camera.
              </li>
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Your seller profile is approved automatically once everything is
                complete — no waiting for an admin.
              </li>
              <li className="flex gap-2">
                <span className="text-primary-text">✓</span>
                Your products are saved privately until your seller profile is
                complete.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold">Seller profile</h2>
            <p className="mt-1 text-sm text-muted">
              Fill in all the fields below to complete your seller profile.
            </p>
            <div className="mt-5">
              <SellerProfileForm
                mode="create"
                locations={directory.districts}
                email={email}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
