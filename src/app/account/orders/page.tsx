import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import OrderNotifications from "@/components/orders/OrderNotifications";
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
  title: "My Orders — CTMarket",
  description: "Track and manage your CTMarket orders.",
};

export default async function BuyerOrdersPage() {
  const { supabase, user } = await requireUser();

  const ordersResult = await supabase
    .from("orders")
    .select("*")
    .eq("buyer_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const unavailable =
    isMissingRelationError(ordersResult.error?.code) ||
    ordersResult.error?.code === "42703";

  if (ordersResult.error && !unavailable) {
    return (
      <FormAlert tone="warning">
        Your orders could not be loaded right now. Refresh the page to try
        again.
      </FormAlert>
    );
  }

  if (unavailable) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
        <h2 className="text-base font-semibold">Orders are not available yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Your orders cannot be shown right now. Please try again later.
        </p>
        <Link
          href="/products"
          className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse products
        </Link>
      </div>
    );
  }

  const orders = (ordersResult.data ?? []) as OrderRecord[];
  const notificationsResult = await supabase.from("order_notifications")
    .select("id,title,body,created_at").eq("user_id", user.id)
    .order("created_at", { ascending: false }).limit(8);
  const notifications = notificationsResult.error ? [] : (notificationsResult.data ?? []);

  if (orders.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-14 text-center">
        <h2 className="text-lg font-semibold">No orders yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          When you place an order from a live listing, it will appear here so
          you can track its progress.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-block rounded-lg bg-primary px-6 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse listings
        </Link>
      </div>
    );
  }

  const orderIds = orders.map((order) => order.id);
  const sellerIds = [...new Set(orders.map((order) => order.seller_id))];

  const [itemsResult, sellersResult] = await Promise.all([
    supabase
      .from("order_items")
      .select("id, order_id, listing_id, seller_id, title_snapshot, price_snapshot, quantity, line_total")
      .in("order_id", orderIds),
    supabase
      .from("seller_profiles")
      .select("user_id, store_name")
      .in("user_id", sellerIds),
  ]);

  const itemsByOrder = new Map<string, OrderItemRecord[]>();
  for (const item of (itemsResult.data ?? []) as OrderItemRecord[]) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }
  const sellerNames = new Map<string, string>();
  for (const seller of (sellersResult.data ?? []) as {
    user_id: string;
    store_name: string;
  }[]) {
    sellerNames.set(seller.user_id, seller.store_name);
  }

  // Buyers cannot read other users' seller_profiles rows, so fill any gaps
  // from the seller name stored on the ordered listings.
  const missingSellerIds = new Set(
    sellerIds.filter((sellerId) => !sellerNames.has(sellerId))
  );
  if (missingSellerIds.size > 0) {
    const listingIds = [
      ...new Set(
        ((itemsResult.data ?? []) as OrderItemRecord[])
          .map((item) => item.listing_id)
          .filter(Boolean)
      ),
    ];
    if (listingIds.length > 0) {
      const { data: listingRows } = await supabase
        .from("listings")
        .select("seller_id, seller_name")
        .in("id", listingIds);
      for (const row of (listingRows ?? []) as {
        seller_id: string | null;
        seller_name: string | null;
      }[]) {
        if (
          row.seller_id &&
          row.seller_name &&
          missingSellerIds.has(row.seller_id) &&
          !sellerNames.has(row.seller_id)
        ) {
          sellerNames.set(row.seller_id, row.seller_name);
        }
      }
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          <span className="font-semibold text-foreground">{orders.length}</span>{" "}
          {orders.length === 1 ? "order" : "orders"}
        </p>
        <Link
          href="/products"
          className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          Continue shopping →
        </Link>
      </div>

      <ul className="space-y-3">
        {orders.map((order) => {
          const items = itemsByOrder.get(order.id) ?? [];
          const firstItem = items[0];
          const extraCount = Math.max(0, items.length - 1);
          return (
            <li key={order.id}>
              <Link
                href={`/account/orders/${order.id}`}
                className="block rounded-xl border border-border bg-white p-4 transition-colors hover:border-primary/40 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      Order #{shortOrderId(order.id)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatOrderDateTime(order.created_at)} · Seller:{" "}
                      {sellerNames.get(order.seller_id) ?? "CTMarket seller"}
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
                    View details →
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
