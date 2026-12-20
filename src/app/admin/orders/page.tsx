import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import Pagination from "@/components/Pagination";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import type { Profile, SellerProfile } from "@/lib/account-types";
import { requireAdminPermission } from "@/lib/admin-permissions";
import { isMissingRelationError, sanitizeSearchTerm } from "@/lib/db-errors";
import {
  formatOrderDateTime,
  formatOrderMoney,
  isOrderStatus,
  ORDER_STATUSES,
  orderStatusLabel,
  shortOrderId,
  type OrderItemRecord,
  type OrderRecord,
} from "@/lib/orders";

export const metadata: Metadata = {
  title: "Orders — Founder Admin",
  description: "Oversee buyer orders and their fulfilment status.",
};

type BuyerLookup = Pick<Profile, "id" | "full_name" | "email">;
type SellerLookup = Pick<SellerProfile, "user_id" | "store_name">;

const PAGE_SIZE = 20;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function ordersHref(status: string, term: string, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (term) params.set("q", term);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/orders?${query}` : "/admin/orders";
}

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const access = await requireAdminPermission("order_management");
  const { supabase } = access;

  const statusParam = firstParam(params.status);
  const status = isOrderStatus(statusParam) ? statusParam : "";
  const term = sanitizeSearchTerm(firstParam(params.q), 80);
  const pageParam = Number.parseInt(firstParam(params.page), 10);
  const requestedPage =
    Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
  const from = (requestedPage - 1) * PAGE_SIZE;

  let query = supabase
    .from("orders")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  if (status) query = query.eq("status", status);

  if (term) {
    const filters = [
      `contact_name.ilike.%${term}%`,
      `contact_phone.ilike.%${term}%`,
      `delivery_address.ilike.%${term}%`,
    ];
    if (UUID_PATTERN.test(term)) {
      filters.push(`id.eq.${term}`);
    }
    const [buyerMatches, sellerMatches] = await Promise.all([
      supabase
        .from("profiles")
        .select("id")
        .or(`full_name.ilike.%${term}%,email.ilike.%${term}%`)
        .limit(50),
      supabase
        .from("seller_profiles")
        .select("user_id")
        .ilike("store_name", `%${term}%`)
        .limit(50),
    ]);
    const buyerIds = ((buyerMatches.data ?? []) as { id: string }[]).map(
      (row) => row.id
    );
    const sellerIds = (
      (sellerMatches.data ?? []) as { user_id: string }[]
    ).map((row) => row.user_id);
    if (buyerIds.length > 0) {
      filters.push(`buyer_id.in.(${buyerIds.join(",")})`);
    }
    if (sellerIds.length > 0) {
      filters.push(`seller_id.in.(${sellerIds.join(",")})`);
    }
    query = query.or(filters.join(","));
  }

  const ordersResult = await query;
  const unavailable =
    isMissingRelationError(ordersResult.error?.code) ||
    ordersResult.error?.code === "42703";
  const loadFailed = Boolean(ordersResult.error) && !unavailable;

  const total = ordersResult.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (!unavailable && !loadFailed && total > 0 && requestedPage > totalPages) {
    redirect(ordersHref(status, term, totalPages));
  }
  const page = Math.min(requestedPage, totalPages);
  const orders = (ordersResult.data ?? []) as OrderRecord[];

  const itemsByOrder = new Map<string, OrderItemRecord[]>();
  const buyerById = new Map<string, BuyerLookup>();
  const sellerById = new Map<string, SellerLookup>();

  if (orders.length > 0) {
    const orderIds = orders.map((order) => order.id);
    const buyerIds = [...new Set(orders.map((order) => order.buyer_id))];
    const sellerIds = [...new Set(orders.map((order) => order.seller_id))];

    const [itemsResult, buyersResult, sellersResult] = await Promise.all([
      supabase.from("order_items").select("*").in("order_id", orderIds),
      supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", buyerIds),
      supabase
        .from("seller_profiles")
        .select("user_id, store_name")
        .in("user_id", sellerIds),
    ]);

    for (const item of (itemsResult.data ?? []) as OrderItemRecord[]) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push(item);
      itemsByOrder.set(item.order_id, list);
    }
    for (const buyer of (buyersResult.data ?? []) as BuyerLookup[]) {
      buyerById.set(buyer.id, buyer);
    }
    for (const seller of (sellersResult.data ?? []) as SellerLookup[]) {
      sellerById.set(seller.user_id, seller);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Orders</h2>
            <p className="mt-1 text-sm text-muted">
              Review buyer orders and their progress. Status changes made here
              are recorded in the audit log.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <p className="text-sm text-muted">
              {total} {total === 1 ? "order" : "orders"}
            </p>
            {access.has("audit_records") ? (
              <Link
                href="/admin/audit"
                className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
              >
                View audit log →
              </Link>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href={ordersHref("", term, 1)}
            aria-current={!status ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
              !status
                ? "border-primary bg-primary-light text-primary-text"
                : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
            }`}
          >
            All
          </Link>
          {ORDER_STATUSES.map((option) => {
            const active = option === status;
            return (
              <Link
                key={option}
                href={ordersHref(option, term, 1)}
                aria-current={active ? "page" : undefined}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-primary bg-primary-light text-primary-text"
                    : "border-border bg-white text-muted hover:border-primary/40 hover:text-primary-text-hover"
                }`}
              >
                {orderStatusLabel(option)}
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
            placeholder="Search order ID, buyer, phone, seller or address"
            aria-label="Search orders"
            className="min-w-0 flex-1 rounded-lg border border-border bg-gray-50 px-3 py-2.5 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark"
          />
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            Search
          </button>
          {term || status ? (
            <Link
              href="/admin/orders"
              className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-semibold text-muted transition-colors hover:text-foreground"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {unavailable ? (
        <FormAlert tone="warning">
          Orders are not set up yet. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261216120000_orders_inventory_admin.sql
          </code>{" "}
          to enable order oversight.
        </FormAlert>
      ) : loadFailed ? (
        <FormAlert tone="warning">
          Orders could not be loaded right now. Refresh the page to try again.
        </FormAlert>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-10 text-center">
          <h2 className="text-base font-semibold">
            {term || status ? "No matching orders" : "No orders yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {term
              ? "No orders match this search and filter."
              : status
                ? `No ${orderStatusLabel(status).toLowerCase()} orders found.`
                : "Orders placed by buyers will appear here."}
          </p>
        </div>
      ) : (
        <>
        <ul className="space-y-3">
          {orders.map((order) => {
            const items = itemsByOrder.get(order.id) ?? [];
            const firstItem = items[0];
            const extraCount = Math.max(0, items.length - 1);
            const buyer = buyerById.get(order.buyer_id);
            const seller = sellerById.get(order.seller_id);
            return (
              <li key={order.id}>
                <Link
                  href={`/admin/orders/${order.id}`}
                  className="block rounded-xl border border-border bg-white p-4 transition-colors hover:border-primary/40 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        Order #{shortOrderId(order.id)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {formatOrderDateTime(order.created_at)} · Buyer:{" "}
                        {buyer?.full_name ?? order.contact_name} · Seller:{" "}
                        {seller?.store_name ?? "Unknown seller"}
                      </p>
                    </div>
                    <OrderStatusBadge status={order.status} />
                  </div>
                  <p className="mt-3 text-sm text-foreground">
                    {firstItem
                      ? `${firstItem.title_snapshot}${
                          firstItem.quantity > 1
                            ? ` × ${firstItem.quantity}`
                            : ""
                        }${extraCount > 0 ? ` and ${extraCount} more` : ""}`
                      : "Order items"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-primary-text">
                      {formatOrderMoney(order.total)}
                    </span>
                    <span className="text-xs font-semibold text-primary-text">
                      View order →
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
        <Pagination
          page={page}
          totalPages={totalPages}
          buildHref={(target) => ordersHref(status, term, target)}
        />
        </>
      )}
    </div>
  );
}
