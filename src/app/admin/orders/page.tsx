import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import type { Profile, SellerProfile } from "@/lib/account-types";
import { isMissingRelationError } from "@/lib/db-errors";
import { requireFounder } from "@/lib/founder";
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

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function ordersHref(status: string): string {
  return status ? `/admin/orders?status=${status}` : "/admin/orders";
}

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireFounder();

  const statusParam = firstParam(params.status);
  const status = isOrderStatus(statusParam) ? statusParam : "";

  let query = supabase
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (status) query = query.eq("status", status);

  const ordersResult = await query;
  const unavailable =
    isMissingRelationError(ordersResult.error?.code) ||
    ordersResult.error?.code === "42703";
  const loadFailed = Boolean(ordersResult.error) && !unavailable;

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
          <Link
            href="/admin/audit"
            className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
          >
            View audit log →
          </Link>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href={ordersHref("")}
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
                href={ordersHref(option)}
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
            {status ? "No matching orders" : "No orders yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {status
              ? `No ${orderStatusLabel(status).toLowerCase()} orders found.`
              : "Orders placed by buyers will appear here."}
          </p>
        </div>
      ) : (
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
      )}
    </div>
  );
}
