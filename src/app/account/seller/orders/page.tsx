import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { requireUser } from "@/lib/auth";
import { isMissingRelationError } from "@/lib/db-errors";
import {
  formatOrderDateTime,
  formatOrderMoney,
  shortOrderId,
  type OrderItemRecord,
  type OrderRecord,
} from "@/lib/orders";

export const metadata: Metadata = {
  title: "Seller Orders — CTMarket",
  description: "Manage orders placed on your CTMarket listings.",
};

export default async function SellerOrdersPage() {
  const { supabase, user } = await requireUser();

  const ordersResult = await supabase
    .from("orders")
    .select("*")
    .eq("seller_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const unavailable =
    isMissingRelationError(ordersResult.error?.code) ||
    ordersResult.error?.code === "42703";

  if (ordersResult.error && !unavailable) {
    return (
      <FormAlert tone="warning">
        Your seller orders could not be loaded right now. Refresh the page to
        try again.
      </FormAlert>
    );
  }

  if (unavailable) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
        <h2 className="text-base font-semibold">Orders are not available yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Seller order management needs the latest marketplace database
          migration before it can be used.
        </p>
      </div>
    );
  }

  const orders = (ordersResult.data ?? []) as OrderRecord[];

  if (orders.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-14 text-center">
        <h2 className="text-lg font-semibold">No orders yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          When a buyer orders one of your published listings, it will appear
          here for you to confirm and fulfil.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/account/seller/inventory"
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
          >
            Manage inventory
          </Link>
          <Link
            href="/account/my-listings"
            className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
          >
            My listings
          </Link>
        </div>
      </div>
    );
  }

  const orderIds = orders.map((order) => order.id);
  const buyerIds = [...new Set(orders.map((order) => order.buyer_id))];

  const [itemsResult, buyersResult] = await Promise.all([
    supabase
      .from("order_items")
      .select("*")
      .in("order_id", orderIds),
    supabase
      .from("profiles")
      .select("id, full_name, phone")
      .in("id", buyerIds),
  ]);

  const itemsByOrder = new Map<string, OrderItemRecord[]>();
  for (const item of (itemsResult.data ?? []) as OrderItemRecord[]) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }
  const buyerById = new Map<string, { full_name: string; phone: string | null }>();
  for (const buyer of (buyersResult.data ?? []) as {
    id: string;
    full_name: string;
    phone: string | null;
  }[]) {
    buyerById.set(buyer.id, buyer);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          <span className="font-semibold text-foreground">{orders.length}</span>{" "}
          {orders.length === 1 ? "order" : "orders"}
        </p>
        <Link
          href="/account/seller/dashboard"
          className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Back to dashboard →
        </Link>
      </div>

      <ul className="space-y-3">
        {orders.map((order) => {
          const items = itemsByOrder.get(order.id) ?? [];
          const firstItem = items[0];
          const extraCount = Math.max(0, items.length - 1);
          const buyer = buyerById.get(order.buyer_id);
          return (
            <li key={order.id}>
              <Link
                href={`/account/seller/orders/${order.id}`}
                className="block rounded-xl border border-border bg-white p-4 transition-colors hover:border-primary/40 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      Order #{shortOrderId(order.id)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatOrderDateTime(order.created_at)} · Buyer:{" "}
                      {buyer?.full_name ?? order.contact_name}
                    </p>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="mt-3 text-sm text-foreground">
                  {firstItem
                    ? `${firstItem.title_snapshot}${
                        firstItem.quantity > 1 ? ` × ${firstItem.quantity}` : ""
                      }${extraCount > 0 ? ` and ${extraCount} more` : ""}`
                    : "Order items"}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-bold text-primary-text">
                    {formatOrderMoney(order.total)}
                  </span>
                  <span className="text-xs font-semibold text-primary-text">
                    Manage order →
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
