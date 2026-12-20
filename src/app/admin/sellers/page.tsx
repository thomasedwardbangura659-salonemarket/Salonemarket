import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import {
  formatAccountDate,
  sellerTypeLabel,
  type Profile,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import { isMissingColumnError } from "@/lib/db-errors";
import { requireAdminAny } from "@/lib/admin-permissions";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import {
  effectiveOnboardingStatus,
  VERIFICATION_PHOTO_BUCKET,
  verificationPhotoPathValid,
  type OnboardingStatus,
} from "@/lib/seller-onboarding";
import {
  reinstateSellerAction,
  reviewSellerAction,
  revokeSellerAction,
  suspendSellerAction,
} from "../actions";

export const metadata: Metadata = {
  title: "Seller profiles — Founder Admin",
  description: "Review and manage CTMarket seller profiles.",
};

type ProfileLookup = Pick<Profile, "id" | "full_name" | "email">;

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "incomplete", label: "Incomplete" },
  { value: "approved", label: "Approved" },
  { value: "suspended", label: "Suspended" },
  { value: "revoked", label: "Revoked" },
];

const VALID_STATUSES: OnboardingStatus[] = [
  "incomplete",
  "approved",
  "suspended",
  "revoked",
];

const REVIEWED_MESSAGES: Record<string, string> = {
  verified: "Seller approved. Eligible products are now published.",
  rejected: "Seller marked as needing attention. They can complete their seller profile again.",
  suspended: "Seller suspended. Their products are hidden from buyers.",
  reinstated: "Seller reinstated. Eligible products are visible again.",
  revoked: "Seller privileges revoked. Their products are hidden from buyers.",
};

const PAGE_SIZE = 20;

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have permission to manage sellers.",
  invalid: "That request was invalid. Refresh the page and try again.",
  "not-found": "That seller could not be found.",
  duplicate: "That change has already been recorded.",
  "invalid-choice": "That action is not allowed for this seller right now.",
  migration:
    "Seller administration is not available right now. Please try again later.",
  unknown: "The change could not be saved. Please try again.",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return firstParam(value)
    .replace(/[^a-zA-Z0-9\s'-]/g, "")
    .trim()
    .slice(0, 60);
}

function filterHref(status: string, term: string, page = 1): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (term) params.set("q", term);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/sellers?${query}` : "/admin/sellers";
}

function ReturnFields({
  status,
  term,
  page,
}: {
  status: string;
  term: string;
  page: number;
}) {
  return (
    <>
      <input type="hidden" name="returnStatus" value={status} />
      <input type="hidden" name="returnQuery" value={term} />
      <input type="hidden" name="returnPage" value={String(page)} />
    </>
  );
}

const reasonInputClass =
  "min-w-0 flex-1 rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";

export default async function AdminSellersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminAny([
    "seller_verification",
    "seller_account_management",
  ]);
  const { supabase } = access;
  const canVerify = access.has("seller_verification");
  const canManage = access.has("seller_account_management");
  const canOpenListings = access.has("product_moderation");
  const directory = await getLocationDirectory();

  const statusParam = firstParam(params.status);
  const status = VALID_STATUSES.includes(statusParam as OnboardingStatus)
    ? (statusParam as OnboardingStatus)
    : "";
  const term = cleanTerm(params.q);
  const reviewed = firstParam(params.reviewed);
  const errorParam = firstParam(params.error);
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  async function runQuery(onboardingQuery: boolean) {
    let query = supabase
      .from("seller_profiles")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (onboardingQuery) {
      if (status) query = query.eq("onboarding_status", status);
      if (term) {
        query = query.or(
          `store_name.ilike.%${term}%,city.ilike.%${term}%,legal_name.ilike.%${term}%,business_address.ilike.%${term}%`
        );
      }
    } else {
      const legacyStatus =
        status === "approved"
          ? "verified"
          : status === "suspended"
            ? "suspended"
            : status === "incomplete"
              ? "pending"
              : "";
      if (legacyStatus) query = query.eq("verification_status", legacyStatus);
      if (term) {
        query = query.or(
          `store_name.ilike.%${term}%,city.ilike.%${term}%`
        );
      }
    }
    return query;
  }

  let result = await runQuery(true);
  let onboardingColumnsAvailable = true;
  if (result.error && isMissingColumnError(result.error.code)) {
    onboardingColumnsAvailable = false;
    result = await runQuery(false);
  }

  const error = result.error;
  let sellers = (result.data ?? []) as SellerProfile[];
  let total = result.count ?? sellers.length;
  if (!onboardingColumnsAvailable && !error) {
    if (status === "revoked") {
      sellers = [];
      total = 0;
    } else if (status === "incomplete") {
      let filtered = supabase
        .from("seller_profiles")
        .select("*", { count: "exact" })
        .in("verification_status", ["pending", "rejected"])
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);
      if (term) {
        filtered = filtered.or(
          `store_name.ilike.%${term}%,city.ilike.%${term}%`
        );
      }
      const filteredResult = await filtered;
      if (!filteredResult.error) {
        sellers = (filteredResult.data ?? []) as SellerProfile[];
        total = filteredResult.count ?? sellers.length;
      }
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (!error && total > 0 && requestedPage > totalPages) {
    redirect(filterHref(status, term, totalPages));
  }
  const page = Math.min(requestedPage, totalPages);

  const userIds = sellers.map((seller) => seller.user_id);
  const profileById = new Map<string, ProfileLookup>();
  const photoUrlById = new Map<string, string>();

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);

    for (const profile of (profiles ?? []) as ProfileLookup[]) {
      profileById.set(profile.id, profile);
    }
  }

  if (onboardingColumnsAvailable && sellers.length > 0) {
    const withPhoto = sellers.filter((seller) =>
      verificationPhotoPathValid(seller.profile_photo_path, seller.user_id)
    );
    await Promise.all(
      withPhoto.map(async (seller) => {
        try {
          const { data: signed, error: signError } = await supabase.storage
            .from(VERIFICATION_PHOTO_BUCKET)
            .createSignedUrl(seller.profile_photo_path as string, 120);
          if (!signError && signed?.signedUrl) {
            photoUrlById.set(seller.id, signed.signedUrl);
          }
        } catch {
          // Short-lived signed URLs are best-effort; never expose the raw path.
        }
      })
    );
  }

  const showCount = total;

  return (
    <div className="space-y-4">
      {REVIEWED_MESSAGES[reviewed] ? (
        <FormAlert tone="success">{REVIEWED_MESSAGES[reviewed]}</FormAlert>
      ) : null}
      {ERROR_MESSAGES[errorParam] ? (
        <FormAlert tone="error">{ERROR_MESSAGES[errorParam]}</FormAlert>
      ) : null}
      {error ? (
        <FormAlert tone="warning">
          Seller profiles could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}
      {!onboardingColumnsAvailable && !error ? (
        <FormAlert tone="info">
          Some seller tools are not available right now. Legacy verification
          states are shown. Suspend, reinstate and revoke actions are
          unavailable.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Seller profiles</h2>
            <p className="mt-1 text-sm text-muted">
              Seller profiles are approved automatically once every requirement,
              including the live verification photo, is complete. Authorised
              staff can investigate accounts, approve as an override, suspend,
              reinstate or revoke seller privileges. Verification photos are
              private and shown with short-lived signed access.
            </p>
          </div>
          <p className="text-sm text-muted">
            {showCount} {showCount === 1 ? "seller" : "sellers"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((filter) => {
            const active = filter.value === status;
            return (
              <Link
                key={filter.value || "all"}
                href={filterHref(filter.value, term, 1)}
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
          {status ? (
            <input type="hidden" name="status" value={status} />
          ) : null}
          <input
            type="search"
            name="q"
            defaultValue={term}
            placeholder="Search store, legal name, address or city"
            aria-label="Search sellers"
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
              href="/admin/sellers"
              className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
          {access.has("audit_records") ? (
            <Link
              href="/admin/audit"
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Audit records
            </Link>
          ) : null}
        </form>
      </section>

      {sellers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No sellers found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {term || status
              ? "No sellers match these filters."
              : "Registered sellers will appear here."}
          </p>
        </div>
      ) : (
        <>
        <div className="space-y-3">
          {sellers.map((seller) => {
            const profile = profileById.get(seller.user_id);
            const onboardingStatus = effectiveOnboardingStatus({
              onboarding_status: seller.onboarding_status,
              verification_status: seller.verification_status,
            });
            const photoPath = seller.profile_photo_path ?? "";
            const hasValidPhotoPath = verificationPhotoPathValid(
              photoPath,
              seller.user_id
            );
            const photoUrl = photoUrlById.get(seller.id) ?? null;
            const statusForBadge =
              seller.verification_status as VerificationStatus;

            return (
              <article
                key={seller.id}
                className="rounded-xl border border-border bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold">
                        {seller.store_name}
                      </h2>
                      <SellerStatusBadge
                        status={statusForBadge}
                        onboardingStatus={seller.onboarding_status}
                      />
                      {seller.onboarding_status === "incomplete" &&
                      seller.verification_status === "rejected" ? (
                        <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                          Needs attention
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {sellerTypeLabel(seller.seller_type)} ·{" "}
                      {formatDirectoryLocation(
                        directory,
                        seller.district_id,
                        seller.locality_id,
                        seller.city
                      )}
                      {seller.area ? ` · ${seller.area}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs text-muted">
                      Registered {formatAccountDate(seller.created_at)}
                    </p>
                    {canOpenListings ? (
                      <Link
                        href={`/admin/listings?q=${encodeURIComponent(
                          seller.store_name
                        )}`}
                        className="mt-1 inline-flex min-h-9 items-center text-xs font-semibold text-primary-text hover:text-primary-text-hover"
                      >
                        View listings →
                      </Link>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-4 sm:flex-row">
                  <div className="shrink-0">
                    {hasValidPhotoPath ? (
                      photoUrl ? (
                        <figure>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photoUrl}
                            alt={`Private live verification photo for ${seller.store_name}`}
                            className="h-32 w-32 rounded-lg border border-border object-cover"
                          />
                          <figcaption className="mt-1 w-32 text-[11px] leading-tight text-muted">
                            Private photo · signed link expires shortly
                          </figcaption>
                        </figure>
                      ) : (
                        <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 p-2 text-center text-[11px] leading-tight text-muted">
                          Photograph preview is unavailable right now.
                        </div>
                      )
                    ) : (
                      <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-dashed border-border bg-gray-50 p-2 text-center text-[11px] leading-tight text-muted">
                        {photoPath
                          ? "Photograph reference is not valid."
                          : "No live photograph submitted."}
                      </div>
                    )}
                  </div>

                  <dl className="grid flex-1 gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted">Account holder</dt>
                      <dd className="mt-0.5 font-medium">
                        {profile?.full_name || "Unknown account"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Email</dt>
                      <dd className="mt-0.5 break-all font-medium">
                        {profile?.email || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Full legal name</dt>
                      <dd className="mt-0.5 font-medium">
                        {seller.legal_name || "Not provided"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Business category</dt>
                      <dd className="mt-0.5 font-medium">
                        {seller.business_category || "Not provided"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Contact phone</dt>
                      <dd className="mt-0.5 font-medium">
                        {seller.contact_phone || "Not provided"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Business location</dt>
                      <dd className="mt-0.5 font-medium">
                        {formatDirectoryLocation(
                          directory,
                          seller.district_id,
                          seller.locality_id,
                          seller.city || "Not provided"
                        )}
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
                        {formatAccountDate(
                          seller.onboarding_submitted_at ?? null
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Profile approved</dt>
                      <dd className="mt-0.5 font-medium">
                        {formatAccountDate(
                          seller.onboarding_approved_at ??
                            seller.verified_at ??
                            null
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Photo captured &amp; stored</dt>
                      <dd className="mt-0.5 font-medium">
                        {formatAccountDate(
                          seller.profile_photo_submitted_at ?? null
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Photo consent</dt>
                      <dd className="mt-0.5 font-medium">
                        {seller.profile_photo_consent
                          ? `Given ${formatAccountDate(seller.profile_photo_consent_at ?? null)}`
                          : "Not recorded"}
                      </dd>
                    </div>
                  </dl>
                </div>

                <details className="mt-3 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm">
                  <summary className="cursor-pointer font-medium">
                    Business description
                  </summary>
                  <p className="mt-2 whitespace-pre-line leading-relaxed text-muted">
                    {seller.description || "No description provided."}
                  </p>
                </details>

                <div className="mt-4 space-y-3 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {canVerify && onboardingStatus === "incomplete" ? (
                      <>
                        <form action={reviewSellerAction}>
                          <input type="hidden" name="sellerId" value={seller.id} />
                          <input type="hidden" name="decision" value="verified" />
                          <ReturnFields status={status} term={term} page={page} />
                          <button
                            type="submit"
                            className="inline-flex min-h-11 items-center rounded-xl border border-primary bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                          >
                            Approve override
                          </button>
                        </form>
                        <form action={reviewSellerAction}>
                          <input type="hidden" name="sellerId" value={seller.id} />
                          <input type="hidden" name="decision" value="rejected" />
                          <ReturnFields status={status} term={term} page={page} />
                          <button
                            type="submit"
                            className="inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
                          >
                            Mark needs attention
                          </button>
                        </form>
                      </>
                    ) : null}
                    {canManage &&
                    (onboardingStatus === "suspended" ||
                      onboardingStatus === "revoked") ? (
                      <form
                        action={reinstateSellerAction}
                        className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
                      >
                        <input type="hidden" name="sellerId" value={seller.id} />
                        <ReturnFields status={status} term={term} page={page} />
                        <input
                          type="text"
                          name="reason"
                          maxLength={500}
                          placeholder="Reinstatement reason (optional)"
                          aria-label="Reinstatement reason"
                          className={reasonInputClass}
                        />
                        <button
                          type="submit"
                          className="inline-flex min-h-11 items-center rounded-xl border border-primary bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                        >
                          Reinstate
                        </button>
                      </form>
                    ) : null}
                  </div>

                  {canManage && onboardingStatus !== "revoked" ? (
                    <div className="flex flex-wrap items-start gap-2">
                      {onboardingStatus !== "suspended" ? (
                        <form
                          action={suspendSellerAction}
                          className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1"
                        >
                          <input type="hidden" name="sellerId" value={seller.id} />
                          <ReturnFields status={status} term={term} page={page} />
                          <input
                            type="text"
                            name="reason"
                            required
                            minLength={3}
                            maxLength={500}
                            placeholder="Reason for suspension (required)"
                            aria-label="Suspension reason"
                            className={reasonInputClass}
                          />
                          <button
                            type="submit"
                            className="inline-flex min-h-11 items-center rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                          >
                            Suspend
                          </button>
                        </form>
                      ) : null}
                      {onboardingStatus !== "incomplete" ? (
                        <form
                          action={revokeSellerAction}
                          className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1"
                        >
                          <input type="hidden" name="sellerId" value={seller.id} />
                          <ReturnFields status={status} term={term} page={page} />
                          <input
                            type="text"
                            name="reason"
                            required
                            minLength={3}
                            maxLength={500}
                            placeholder="Reason for revocation (required)"
                            aria-label="Revocation reason"
                            className={reasonInputClass}
                          />
                          <button
                            type="submit"
                            className="inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100"
                          >
                            Revoke
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}

                  <p className="text-xs text-muted">
                    All seller administration actions are written to the{" "}
                    {access.has("audit_records") ? (
                      <Link
                        href="/admin/audit"
                        className="font-semibold text-primary-text hover:text-primary-text-hover"
                      >
                        audit log
                      </Link>
                    ) : (
                      <span className="font-semibold">audit log</span>
                    )}
                    . Approval confirms seller profile requirements are complete
                    and is not independent legal identity verification.
                  </p>
                </div>
              </article>
            );
          })}
        </div>
        <Pagination
          page={page}
          totalPages={totalPages}
          buildHref={(target) => filterHref(status, term, target)}
        />
        </>
      )}
    </div>
  );
}
