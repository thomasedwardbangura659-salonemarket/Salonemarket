import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import type { Profile } from "@/lib/account-types";
import { requireAdminPermission } from "@/lib/admin-permissions";
import { isMissingRelationError } from "@/lib/db-errors";
import { formatOrderDateTime } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Audit Log — Founder Admin",
  description: "Administrative actions recorded by CTMarket.",
};

const PAGE_SIZE = 25;

type AuditRow = {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

type ActorLookup = Pick<Profile, "id" | "full_name" | "email">;

const ACTION_LABELS: Record<string, string> = {
  "order.status": "Order status changed",
  "account.suspend": "Account suspended",
  "account.restore": "Account restored",
  "seller.onboarding_approved": "Seller profile approved automatically",
  "seller.approve": "Seller approved by staff",
  "seller.reject": "Seller profile marked as needing attention",
  "seller.suspend": "Seller suspended",
  "seller.reinstate": "Seller reinstated",
  "seller.revoke": "Seller privileges revoked",
  "listing.published": "Listing published",
  "listing.unpublished": "Listing unpublished",
  "listing.removed": "Listing removed",
  "advertisement.published": "Advertisement published",
  "advertisement.paused": "Advertisement paused",
  "advertisement.removed": "Advertisement removed",
  "category.create": "Category created",
  "category.update": "Category updated",
  "category.activate": "Category activated",
  "category.deactivate": "Category deactivated",
  "location.create": "Locality created",
  "location.update": "Locality updated",
  "location.activate": "Locality activated",
  "location.deactivate": "Locality deactivated",
  "location.district_create": "District created",
  "location.district_update": "District updated",
  "staff.grant": "Staff role granted",
  "staff.revoke": "Staff role revoked",
  "staff.permission_grant": "Staff permission granted",
  "staff.permission_revoke": "Staff permission revoked",
  "staff.suspend": "Staff account suspended",
  "staff.reinstate": "Staff account reinstated",
  "delivery_agent.suspend": "Delivery agent suspended",
  "delivery_agent.reinstate": "Delivery agent reactivated",
};

const DENIED_MODULE_LABELS: Record<string, string> = {
  orders: "order management",
  listings: "listing moderation",
  advertisements: "advertisement moderation",
  sellers: "seller management",
  categories: "category management",
  locations: "location management",
  accounts: "account management",
  audit: "audit records",
  staff: "staff management",
  transport: "transport verification",
  overview: "dashboard statistics",
};

const ACTION_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All actions" },
  { value: "order", label: "Orders" },
  { value: "listing", label: "Listings" },
  { value: "advertisement", label: "Advertisements" },
  { value: "seller", label: "Sellers" },
  { value: "account", label: "Accounts" },
  { value: "category", label: "Categories" },
  { value: "location", label: "Locations" },
  { value: "staff", label: "Staff & permissions" },
  { value: "delivery_agent", label: "Delivery agents" },
  { value: "financial", label: "Financial control" },
  { value: "denied", label: "Denied attempts" },
];

const VALID_FILTERS = new Set(
  ACTION_FILTERS.map((filter) => filter.value).filter(Boolean)
);

function actionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  if (action.startsWith("denied.")) {
    const moduleName = action.slice("denied.".length);
    const label = DENIED_MODULE_LABELS[moduleName] ?? moduleName;
    return `Denied attempt — ${label}`;
  }
  return action;
}

const TARGET_LINK_LABELS: Record<string, string> = {
  order: "Open order →",
  seller: "Open seller profiles →",
  listing: "Open listings →",
  advertisement: "Open advertisements →",
  account: "Open accounts →",
  category: "Open categories →",
  location: "Open locations →",
  staff: "Open staff management →",
  transport: "Open transport admin →",
  delivery_agent: "Open delivery agents →",
  financial: "Open financial control →",
};

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function cleanDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10) === value ? value : "";
}

function auditHref(
  action: string,
  from: string,
  to: string,
  page: number
): string {
  const params = new URLSearchParams();
  if (action) params.set("action", action);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/audit?${query}` : "/admin/audit";
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminPermission("audit_records");
  const { supabase } = access;

  const actionParam = firstParam(params.action);
  const actionFilter = VALID_FILTERS.has(actionParam) ? actionParam : "";
  const fromDate = cleanDate(firstParam(params.from));
  const toDate = cleanDate(firstParam(params.to));
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  let query = supabase
    .from("admin_audit_log")
    .select(
      "id, actor_id, action, target_type, target_id, details, created_at",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);

  if (actionFilter) {
    query = query.like("action", `${actionFilter}.%`);
  }
  if (fromDate) {
    query = query.gte("created_at", `${fromDate}T00:00:00.000Z`);
  }
  if (toDate) {
    query = query.lte("created_at", `${toDate}T23:59:59.999Z`);
  }

  const { data, error, count } = await query;

  const unavailable =
    isMissingRelationError(error?.code) || error?.code === "42703";
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (!unavailable && !error && total > 0 && requestedPage > totalPages) {
    redirect(auditHref(actionFilter, fromDate, toDate, totalPages));
  }
  const page = Math.min(requestedPage, totalPages);
  const rows = (data ?? []) as AuditRow[];

  const targetLink = (targetType: string, targetId: string): string | null => {
    switch (targetType) {
      case "order":
        return access.has("order_management")
          ? `/admin/orders/${targetId}`
          : null;
      case "seller":
        return access.hasAny([
          "seller_verification",
          "seller_account_management",
        ])
          ? "/admin/sellers"
          : null;
      case "listing":
        return access.has("product_moderation") ? "/admin/listings" : null;
      case "advertisement":
        return access.has("advertisement_moderation")
          ? "/admin/advertisements"
          : null;
      case "account":
        return access.hasAny([
          "buyer_account_management",
          "seller_account_management",
        ])
          ? "/admin/accounts"
          : null;
      case "category":
        return access.has("category_management") ? "/admin/categories" : null;
      case "location":
        return access.has("location_management") ? "/admin/locations" : null;
      case "staff":
        return access.isFounder ? "/admin/staff" : null;
      case "transport":
        return access.has("transport_verification")
          ? "/transport/admin"
          : null;
      case "delivery_agent":
        return access.isFounder ? "/admin/delivery-agents" : null;
      case "financial":
        return access.isFounder ? "/admin/finance" : null;
      default:
        return null;
    }
  };

  const actorById = new Map<string, ActorLookup>();
  if (rows.length > 0) {
    const actorIds = [
      ...new Set(
        rows
          .map((row) => row.actor_id)
          .filter((value): value is string => Boolean(value))
      ),
    ];
    if (actorIds.length > 0) {
      const { data: actors } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", actorIds);
      for (const actor of (actors ?? []) as ActorLookup[]) {
        actorById.set(actor.id, actor);
      }
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Audit log</h2>
            <p className="mt-1 text-sm text-muted">
              Recorded changes to orders, listings, advertisements, seller
              profiles, locations, categories, staff access and account access.
              Entries are written by the database and cannot be edited or
              deleted here.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <p className="text-sm text-muted">
              {total} {total === 1 ? "entry" : "entries"}
            </p>
            {access.has("order_management") ? (
              <Link
                href="/admin/orders"
                className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                View orders →
              </Link>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {ACTION_FILTERS.map((filter) => {
            const active = filter.value === actionFilter;
            return (
              <Link
                key={filter.value || "all"}
                href={auditHref(filter.value, fromDate, toDate, 1)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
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

        <form method="get" className="mt-3 flex flex-wrap items-end gap-2">
          {actionFilter ? (
            <input type="hidden" name="action" value={actionFilter} />
          ) : null}
          <label className="text-xs font-medium text-muted">
            From
            <input
              type="date"
              name="from"
              defaultValue={fromDate}
              className="mt-1 block rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm text-foreground outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
            />
          </label>
          <label className="text-xs font-medium text-muted">
            To
            <input
              type="date"
              name="to"
              defaultValue={toDate}
              className="mt-1 block rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm text-foreground outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
            />
          </label>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Apply dates
          </button>
          {actionFilter || fromDate || toDate ? (
            <Link
              href="/admin/audit"
              className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {unavailable ? (
        <FormAlert tone="warning">
          The audit log is not available right now. Please try again later.
        </FormAlert>
      ) : error ? (
        <FormAlert tone="warning">
          The audit log could not be loaded right now. Refresh the page to try
          again.
        </FormAlert>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">
            {actionFilter || fromDate || toDate
              ? "No audit entries match these filters"
              : "No audit entries yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {actionFilter || fromDate || toDate
              ? "Try a different action type or date range."
              : "Automatic seller profile approvals, moderation changes, staff permission changes, order status changes, location and category changes and rejected attempts will be recorded here."}
          </p>
        </div>
      ) : (
        <>
        <section className="overflow-hidden rounded-xl border border-border bg-white">
          <ul className="divide-y divide-border">
            {rows.map((row) => {
              const actor = row.actor_id ? actorById.get(row.actor_id) : null;
              return (
                <li key={row.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {actionLabel(row.action)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {actor
                          ? `${actor.full_name} (${actor.email})`
                          : row.actor_id
                            ? "Unknown founder account"
                            : "System"}
                      </p>
                    </div>
                    <span className="text-xs text-muted">
                      {formatOrderDateTime(row.created_at)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    Target:{" "}
                    <span className="font-medium text-foreground">
                      {row.target_type}
                    </span>{" "}
                    <span className="font-mono">{row.target_id}</span>
                  </p>
                  {targetLink(row.target_type, row.target_id) ? (
                    <Link
                      href={
                        targetLink(row.target_type, row.target_id) as string
                      }
                      className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
                    >
                      {TARGET_LINK_LABELS[row.target_type] ?? "Open target →"}
                    </Link>
                  ) : null}
                  {row.details && Object.keys(row.details).length > 0 ? (
                    <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-gray-50 p-2.5 text-[11px] leading-relaxed text-foreground">
                      {JSON.stringify(row.details, null, 2)}
                    </pre>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
        <Pagination
          page={page}
          totalPages={totalPages}
          buildHref={(target) =>
            auditHref(actionFilter, fromDate, toDate, target)
          }
        />
        </>
      )}
    </div>
  );
}
