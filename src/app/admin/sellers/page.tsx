import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import {
  formatAccountDate,
  sellerTypeLabel,
  type Profile,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import { requireFounder } from "@/lib/founder";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import { reviewSellerAction } from "../actions";

export const metadata: Metadata = {
  title: "Seller review — Founder Admin",
  description: "Review CTMarket seller applications.",
};

type ProfileLookup = Pick<Profile, "id" | "full_name" | "email">;

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Needs attention" },
  { value: "suspended", label: "Suspended" },
];

const VALID_STATUSES: VerificationStatus[] = [
  "pending",
  "verified",
  "rejected",
  "suspended",
];

const REVIEWED_MESSAGES: Record<string, string> = {
  verified: "Seller approved. Their profile now shows as verified.",
  rejected: "Seller marked as needing attention. They can edit and re-submit.",
  suspended: "Seller suspended. Their profile is on hold.",
};

const ERROR_MESSAGES: Record<string, string> = {
  unauthorised: "You do not have founder permission for that action.",
  invalid: "That request was invalid. Refresh the page and try again.",
  "not-found": "That seller application could not be found.",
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

function filterHref(status: string, term: string): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (term) params.set("q", term);
  const query = params.toString();
  return query ? `/admin/sellers?${query}` : "/admin/sellers";
}

type ReviewAction = {
  decision: "verified" | "rejected" | "suspended";
  label: string;
  className: string;
};

function actionsFor(status: VerificationStatus): ReviewAction[] {
  const approve: ReviewAction = {
    decision: "verified",
    label: "Approve",
    className:
      "bg-primary text-foreground hover:bg-primary-hover border border-primary",
  };
  const reject: ReviewAction = {
    decision: "rejected",
    label: "Reject",
    className:
      "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
  };
  const suspend: ReviewAction = {
    decision: "suspended",
    label: "Suspend",
    className:
      "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
  };

  switch (status) {
    case "verified":
      return [suspend];
    case "rejected":
      return [approve];
    case "suspended":
      return [approve];
    default:
      return [approve, reject];
  }
}

export default async function AdminSellersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireFounder();
  const directory = await getLocationDirectory();

  const statusParam = firstParam(params.status);
  const status = VALID_STATUSES.includes(statusParam as VerificationStatus)
    ? (statusParam as VerificationStatus)
    : "";
  const term = cleanTerm(params.q);
  const reviewed = firstParam(params.reviewed);
  const errorParam = firstParam(params.error);

  let query = supabase
    .from("seller_profiles")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (status) query = query.eq("verification_status", status);
  if (term) {
    query = query.or(
      `store_name.ilike.%${term}%,city.ilike.%${term}%`
    );
  }

  const { data, error } = await query;
  const sellers = (data ?? []) as SellerProfile[];

  const userIds = sellers.map((seller) => seller.user_id);
  const profileById = new Map<string, ProfileLookup>();

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);

    for (const profile of (profiles ?? []) as ProfileLookup[]) {
      profileById.set(profile.id, profile);
    }
  }

  const showCount = sellers.length;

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
          Seller applications could not be loaded. Refresh the page to try
          again.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Seller applications</h2>
            <p className="mt-1 text-sm text-muted">
              Approved sellers are marked verified. Rejecting keeps the account
              intact and asks the seller to update their details.
            </p>
          </div>
          <p className="text-sm text-muted">
            {showCount} {showCount === 1 ? "application" : "applications"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((filter) => {
            const active = filter.value === status;
            return (
              <Link
                key={filter.value || "all"}
                href={filterHref(filter.value, term)}
                aria-current={active ? "page" : undefined}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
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
            placeholder="Search store name or city"
            aria-label="Search seller applications"
            className="min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term || status ? (
            <Link
              href="/admin/sellers"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {sellers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No applications found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {term || status
              ? "No seller applications match these filters."
              : "New seller applications will appear here for review."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sellers.map((seller) => {
            const profile = profileById.get(seller.user_id);
            const actions = actionsFor(seller.verification_status);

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
                        status={seller.verification_status}
                      />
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
                  <p className="text-xs text-muted">
                    Submitted {formatAccountDate(seller.created_at)}
                  </p>
                </div>

                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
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
                    <dt className="text-muted">Contact phone</dt>
                    <dd className="mt-0.5 font-medium">
                      {seller.contact_phone}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Verified on</dt>
                    <dd className="mt-0.5 font-medium">
                      {formatAccountDate(seller.verified_at)}
                    </dd>
                  </div>
                  {seller.seller_type === "business" ? (
                    <div className="sm:col-span-2">
                      <dt className="text-muted">Business address</dt>
                      <dd className="mt-0.5 font-medium">
                        {seller.business_address || "—"}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <details className="mt-3 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm">
                  <summary className="cursor-pointer font-medium">
                    About the store
                  </summary>
                  <p className="mt-2 whitespace-pre-line leading-relaxed text-muted">
                    {seller.description}
                  </p>
                </details>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {actions.map((action) => (
                    <form key={action.decision} action={reviewSellerAction}>
                      <input
                        type="hidden"
                        name="sellerId"
                        value={seller.id}
                      />
                      <input
                        type="hidden"
                        name="decision"
                        value={action.decision}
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
                      <button
                        type="submit"
                        className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${action.className}`}
                      >
                        {action.label}
                      </button>
                    </form>
                  ))}
                  {seller.verification_status === "pending" ? (
                    <span className="text-xs text-muted">
                      Verification is never automatic.
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
