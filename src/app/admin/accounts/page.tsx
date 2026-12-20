import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import AdminSuspendForm from "@/components/admin/AdminSuspendForm";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import {
  accountTypeLabel,
  formatAccountDate,
  type AccountType,
  type Profile,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import {
  isMissingColumnError,
  isMissingRelationError,
  sanitizeSearchTerm,
} from "@/lib/db-errors";
import { requireAdminAny } from "@/lib/admin-permissions";
import { formatOrderDateTime } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Accounts — Founder Admin",
  description: "Browse CTMarket customer and seller accounts.",
};

const PAGE_SIZE = 25;

type AccountRow = Pick<
  Profile,
  "id" | "full_name" | "email" | "phone" | "account_type" | "created_at"
>;

type SellerLookup = Pick<
  SellerProfile,
  "user_id" | "store_name" | "verification_status"
> & { onboarding_status?: string | null };

type SuspensionRow = {
  user_id: string;
  reason: string;
  suspended_at: string;
};

type StaffRpcRow = {
  staff_user_id: string;
  staff_roles: string[];
};

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All accounts" },
  { value: "customer", label: "Customers" },
  { value: "seller", label: "Sellers" },
];

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return sanitizeSearchTerm(firstParam(value), 80);
}

function accountsHref(type: string, term: string, page: number): string {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (term) params.set("q", term);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/accounts?${query}` : "/admin/accounts";
}

export default async function AdminAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminAny([
    "buyer_account_management",
    "seller_account_management",
  ]);
  const { supabase, user } = access;
  const canOpenOrders = access.has("order_management");
  const canOpenSellers = access.hasAny([
    "seller_verification",
    "seller_account_management",
  ]);

  const typeParam = firstParam(params.type);
  const type =
    typeParam === "customer" || typeParam === "seller" ? typeParam : "";
  const term = cleanTerm(params.q);
  const requestedPage = Number.parseInt(firstParam(params.page), 10);
  const page =
    Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const from = (page - 1) * PAGE_SIZE;

  let query = supabase
    .from("profiles")
    .select("id, full_name, email, phone, account_type, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);

  if (type) query = query.eq("account_type", type);
  if (term) {
    query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);
  }

  const { data, error, count } = await query;

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (total > 0 && page > totalPages) {
    redirect(accountsHref(type, term, totalPages));
  }

  const accounts = (data ?? []) as AccountRow[];
  const sellerByUser = new Map<string, SellerLookup>();
  const suspensionByUser = new Map<string, SuspensionRow>();
  const founderIds = new Set<string>();
  let suspensionUnavailable = false;

  if (accounts.length > 0) {
    const accountIds = accounts.map((account) => account.id);
    const [sellers, suspensions, staffResult] = await Promise.all([
      supabase
        .from("seller_profiles")
        .select("user_id, store_name, verification_status, onboarding_status")
        .in("user_id", accountIds),
      supabase
        .from("account_suspensions")
        .select("user_id, reason, suspended_at")
        .in("user_id", accountIds),
      supabase.rpc("admin_list_staff"),
    ]);

    let sellerRows = (sellers.data ?? []) as SellerLookup[];
    if (sellers.error && isMissingColumnError(sellers.error.code)) {
      const legacySellers = await supabase
        .from("seller_profiles")
        .select("user_id, store_name, verification_status")
        .in("user_id", accountIds);
      sellerRows = (legacySellers.data ?? []) as SellerLookup[];
    }
    for (const seller of sellerRows) {
      sellerByUser.set(seller.user_id, seller);
    }

    if (suspensions.error) {
      suspensionUnavailable = isMissingRelationError(suspensions.error.code);
    } else {
      for (const row of (suspensions.data ?? []) as SuspensionRow[]) {
        suspensionByUser.set(row.user_id, row);
      }
    }

    if (!staffResult.error) {
      for (const member of (staffResult.data ?? []) as StaffRpcRow[]) {
        if (member.staff_roles?.includes("founder")) {
          founderIds.add(member.staff_user_id);
        }
      }
    }
    founderIds.add(user.id);
  }

  const hasPrevious = page > 1;
  const hasNext = page < totalPages;

  return (
    <div className="space-y-4">
      {error ? (
        <FormAlert tone="warning">
          Accounts could not be loaded. Refresh the page to try again.
        </FormAlert>
      ) : null}
      {suspensionUnavailable ? (
        <FormAlert tone="warning">
          Account suspension is not available right now. Please try again later.
        </FormAlert>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Accounts</h2>
            <p className="mt-1 text-sm text-muted">
              Search customers and sellers. Founders can suspend or restore
              accounts. Seller profiles and privileges are managed on Seller
              profiles.
            </p>
          </div>
          <p className="text-sm text-muted">
            {total} {total === 1 ? "account" : "accounts"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {TYPE_FILTERS.map((filter) => {
            const active = filter.value === type;
            return (
              <Link
                key={filter.value || "all"}
                href={accountsHref(filter.value, term, 1)}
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
          {type ? <input type="hidden" name="type" value={type} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={term}
            placeholder="Search name or email"
            aria-label="Search accounts"
            className="min-w-0 flex-1 rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term || type ? (
            <Link
              href="/admin/accounts"
              className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {accounts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">No accounts found</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {term || type
              ? "No accounts match these filters."
              : "Registered accounts will appear here."}
          </p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Account
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Seller status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Access
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Joined
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {accounts.map((account) => {
                  const seller = sellerByUser.get(account.id);
                  const suspension = suspensionByUser.get(account.id);
                  const isFounder = founderIds.has(account.id);
                  return (
                    <tr key={account.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{account.full_name}</p>
                        <p className="break-all text-xs text-muted">
                          {account.email}
                        </p>
                        {account.phone ? (
                          <p className="text-xs text-muted">{account.phone}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        {accountTypeLabel(
                          account.account_type as AccountType
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {seller ? (
                          <div className="space-y-1">
                            <SellerStatusBadge
                              status={
                                seller.verification_status as VerificationStatus
                              }
                              onboardingStatus={seller.onboarding_status}
                            />
                            <p className="text-xs text-muted">
                              {seller.store_name}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {suspension ? (
                          <div className="space-y-1">
                            <span className="inline-block rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                              Suspended
                            </span>
                            <p className="max-w-56 text-xs text-muted">
                              {suspension.reason}
                            </p>
                            <p className="text-[11px] text-muted">
                              Since {formatOrderDateTime(suspension.suspended_at)}
                            </p>
                          </div>
                        ) : (
                          <span className="inline-block rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {formatAccountDate(account.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-2">
                          {seller && canOpenSellers ? (
                            <Link
                              href={`/admin/sellers?q=${encodeURIComponent(
                                seller.store_name
                              )}`}
                              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                            >
                              Open seller profile
                            </Link>
                          ) : null}
                          {canOpenOrders ? (
                            <Link
                              href={`/admin/orders?q=${encodeURIComponent(
                                account.email
                              )}`}
                              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                            >
                              View orders
                            </Link>
                          ) : null}
                          {isFounder ? (
                            <span className="block text-xs font-medium text-muted">
                              Founder protected
                            </span>
                          ) : suspensionUnavailable ? (
                            <span className="block text-xs text-muted">
                              Suspension unavailable
                            </span>
                          ) : (seller &&
                              access.has("seller_account_management")) ||
                            (!seller &&
                              access.has("buyer_account_management")) ? (
                            <AdminSuspendForm
                              userId={account.id}
                              suspended={Boolean(suspension)}
                            />
                          ) : (
                            <span className="block text-xs text-muted">
                              Read-only for this account type
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Page {page} of {totalPages}
        </p>
        <div className="flex gap-2">
          {hasPrevious ? (
            <Link
              href={accountsHref(type, term, page - 1)}
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Previous
            </Link>
          ) : (
            <span className="inline-flex min-h-11 items-center rounded-xl border border-border bg-gray-100 px-4 py-2 text-sm font-semibold text-muted">
              Previous
            </span>
          )}
          {hasNext ? (
            <Link
              href={accountsHref(type, term, page + 1)}
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Next
            </Link>
          ) : (
            <span className="inline-flex min-h-11 items-center rounded-xl border border-border bg-gray-100 px-4 py-2 text-sm font-semibold text-muted">
              Next
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-muted">
        Suspension blocks a customer from placing orders or using seller tools.
        Founder accounts are protected and deleting accounts is intentionally
        not enabled. Payments and monetisation remain disabled.
      </p>
    </div>
  );
}
