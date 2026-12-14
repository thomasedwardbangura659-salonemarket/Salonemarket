import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import SellerStatusBadge from "@/components/admin/SellerStatusBadge";
import {
  accountTypeLabel,
  formatAccountDate,
  type AccountType,
  type Profile,
  type SellerProfile,
  type VerificationStatus,
} from "@/lib/account-types";
import { requireFounder } from "@/lib/founder";

export const metadata: Metadata = {
  title: "Accounts — Founder Admin",
  description: "Browse Salone Market customer and seller accounts.",
};

const PAGE_SIZE = 25;

type AccountRow = Pick<
  Profile,
  "id" | "full_name" | "email" | "phone" | "account_type" | "created_at"
>;

type SellerLookup = Pick<
  SellerProfile,
  "user_id" | "store_name" | "verification_status"
>;

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All accounts" },
  { value: "customer", label: "Customers" },
  { value: "seller", label: "Sellers" },
];

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanTerm(value: string | string[] | undefined): string {
  return firstParam(value)
    .replace(/[,()*%:"\\]/g, "")
    .trim()
    .slice(0, 80);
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
  const { supabase } = await requireFounder();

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

  if (accounts.length > 0) {
    const { data: sellers } = await supabase
      .from("seller_profiles")
      .select("user_id, store_name, verification_status")
      .in(
        "user_id",
        accounts.map((account) => account.id)
      );

    for (const seller of (sellers ?? []) as SellerLookup[]) {
      sellerByUser.set(seller.user_id, seller);
    }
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

      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Accounts</h2>
            <p className="mt-1 text-sm text-muted">
              Search customers and sellers. Customer accounts are read-only;
              seller decisions live in Seller review.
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
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary-light text-primary-dark"
                    : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary"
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
            className="min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            Search
          </button>
          {term || type ? (
            <Link
              href="/admin/accounts"
              className="rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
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
                            />
                            <p className="text-xs text-muted">
                              {seller.store_name}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {formatAccountDate(account.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        {seller ? (
                          <Link
                            href={`/admin/sellers?q=${encodeURIComponent(
                              seller.store_name
                            )}`}
                            className="text-sm font-semibold text-primary hover:text-primary-dark"
                          >
                            Review seller
                          </Link>
                        ) : (
                          <span className="text-xs text-muted">Read-only</span>
                        )}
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
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
            >
              Previous
            </Link>
          ) : (
            <span className="rounded-lg border border-border bg-gray-100 px-4 py-2 text-sm font-semibold text-muted">
              Previous
            </span>
          )}
          {hasNext ? (
            <Link
              href={accountsHref(type, term, page + 1)}
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
            >
              Next
            </Link>
          ) : (
            <span className="rounded-lg border border-border bg-gray-100 px-4 py-2 text-sm font-semibold text-muted">
              Next
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-muted">
        Suspending and deleting customer accounts are intentionally not enabled.
        Payments and monetisation remain disabled.
      </p>
    </div>
  );
}
