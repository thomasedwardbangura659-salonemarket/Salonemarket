import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import SellerOnboardingStatus from "@/components/account/SellerOnboardingStatus";
import StatCard from "@/components/admin/StatCard";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import OrderNotifications from "@/components/orders/OrderNotifications";
import { formatAccountDate, type SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  formatOrderDateTime,
  formatOrderMoney,
  shortOrderId,
  type OrderItemRecord,
  type OrderRecord,
} from "@/lib/orders";
import {
  canManageListings,
  computeOnboardingProgress,
  onboardingMeta,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "Seller Home — CTMarket",
  description: "Your seller home: seller profile, products, stock and orders.",
};

type SellerListing = {
  id: string;
  title: string;
  status: string;
  created_at: string;
};

type SellerNotification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
};

export default async function SellerDashboardPage() {
  const { supabase, user } = await requireUser();

  const [sellerResult, listingsResult, ordersResult, itemsResult, notificationsResult] =
    await Promise.all([
      supabase
        .from("seller_profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("listings")
        .select("id, title, status, created_at")
        .eq("seller_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("orders")
        .select("*")
        .eq("seller_id", user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("order_items")
        .select("*")
        .eq("seller_id", user.id),
      supabase
        .from("seller_notifications")
        .select("id, kind, title, body, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

  const orderNotificationsResult = await supabase
    .from("order_notifications")
    .select("id,title,body,created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(8);
  const orderNotifications = orderNotificationsResult.error
    ? []
    : (orderNotificationsResult.data ?? []);

  const seller = (sellerResult.data ?? null) as SellerProfile | null;
  const progress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const badge = progress ? onboardingMeta(progress.status) : null;
  const notifications = isMissingRelationError(notificationsResult.error?.code)
    ? []
    : ((notificationsResult.data ?? []) as SellerNotification[]);

  const listingsUnavailable = isMissingRelationError(listingsResult.error?.code);
  const ordersUnavailable =
    isMissingRelationError(ordersResult.error?.code) ||
    isMissingRelationError(itemsResult.error?.code) ||
    isMissingColumnError(ordersResult.error?.code) ||
    isMissingColumnError(itemsResult.error?.code);

  const listings = listingsUnavailable
    ? []
    : ((listingsResult.data ?? []) as SellerListing[]);
  const orders = ordersUnavailable ? [] : ((ordersResult.data ?? []) as OrderRecord[]);
  const items = ordersUnavailable
    ? []
    : ((itemsResult.data ?? []) as OrderItemRecord[]);

  const inventory = new Map<string, number>();
  let inventoryUnavailable = false;
  if (listings.length > 0) {
    const inventoryResult = await supabase
      .from("listing_inventory")
      .select("listing_id, stock_quantity")
      .in(
        "listing_id",
        listings.map((listing) => listing.id)
      );
    if (inventoryResult.error) {
      inventoryUnavailable = true;
    } else {
      for (const row of (inventoryResult.data ?? []) as {
        listing_id: string;
        stock_quantity: number;
      }[]) {
        inventory.set(row.listing_id, Number(row.stock_quantity));
      }
    }
  }

  const orderById = new Map(orders.map((order) => [order.id, order]));
  const nonCancelledOrders = orders.filter((order) => order.status !== "cancelled");
  const deliveredOrders = orders.filter((order) => order.status === "delivered");
  const activeOrders = orders.filter((order) =>
    ["pending", "confirmed", "processing", "shipped"].includes(order.status)
  );

  const orderValue = nonCancelledOrders.reduce(
    (sum, order) => sum + Number(order.total),
    0
  );
  const deliveredRevenue = deliveredOrders.reduce(
    (sum, order) => sum + Number(order.total),
    0
  );
  const unitsSold = items.reduce((sum, item) => {
    const order = orderById.get(item.order_id);
    if (!order || order.status === "cancelled") return sum;
    return sum + item.quantity;
  }, 0);

  const publishedListings = listings.filter((listing) => listing.status === "published");
  const privateListings = listings.filter(
    (listing) => listing.status === "pending_onboarding"
  );
  const outOfStock = publishedListings.filter(
    (listing) => (inventory.get(listing.id) ?? 0) < 1
  );
  const lowStock = publishedListings.filter((listing) => {
    const stock = inventory.get(listing.id) ?? 0;
    return stock >= 1 && stock <= 2;
  });

  const recentOrders = orders.slice(0, 5);
  const canSell = progress ? canManageListings(progress.status) : false;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Seller Dashboard</h1>
            <p className="mt-1 text-sm text-muted">
              {seller
                ? `${seller.store_name} · your seller profile, sales, products and orders`
                : "Become a seller to start selling products."}
            </p>
          </div>
          {badge ? (
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          ) : null}
        </div>
        {seller ? (
          <>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold">
            <Link
              href="/account/seller"
              className="inline-flex min-h-11 items-center text-primary-text hover:text-primary-text-hover"
            >
              {progress?.status === "incomplete"
                ? "Complete your seller profile →"
                : "My seller profile →"}
            </Link>
            {canSell ? (
              <Link
                href="/account/my-listings/new"
                className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                + ADD YOUR PRODUCT
              </Link>
            ) : null}
            <Link
              href="/account/my-listings"
              className="inline-flex min-h-11 items-center text-primary-text hover:text-primary-text-hover"
            >
              My products →
            </Link>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Buyer contact / WhatsApp number:{" "}
            <span className="font-medium text-foreground">
              {seller.contact_phone || "Not added"}
            </span>
            {" · "}
            <Link
              href="/account/seller#business-details"
              className="font-semibold text-primary-text hover:text-primary-text-hover"
            >
              Update contact number
            </Link>
            {" — "}buyers use this number to call you and send WhatsApp order
            enquiries.
          </p>
          </>
        ) : (
          <div className="mt-4">
            <Link
              href="/account/seller"
              className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Become a seller
            </Link>
          </div>
        )}
      </section>

      <OrderNotifications notifications={orderNotifications} />\n\n      {progress ? (
        <SellerOnboardingStatus progress={progress} seller={seller ?? undefined} />
      ) : null}

      {notifications.length > 0 ? (
        <section className="rounded-xl border border-border bg-white p-5">
          <h3 className="text-base font-semibold">Recent notifications</h3>
          <ul className="mt-3 divide-y divide-border text-sm">
            {notifications.map((notification) => (
              <li key={notification.id} className="py-2.5">
                <p className="font-semibold">{notification.title}</p>
                <p className="mt-0.5 whitespace-pre-line text-muted">
                  {notification.body}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {formatAccountDate(notification.created_at)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {listingsUnavailable || inventoryUnavailable ? (
        <FormAlert tone="warning">
          Some selling tools are not available right now. Please try again
          later.
        </FormAlert>
      ) : null}
      {ordersUnavailable ? (
        <FormAlert tone="warning">
          Orders are not available right now. Please try again later.
        </FormAlert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Order value"
          value={formatOrderMoney(orderValue)}
          hint="All orders except cancelled"
        />
        <StatCard
          label="Delivered revenue"
          value={formatOrderMoney(deliveredRevenue)}
          hint="Orders marked delivered"
        />
        <StatCard
          label="Orders"
          value={orders.length}
          hint={`${activeOrders.length} active · ${
            orders.length - nonCancelledOrders.length
          } cancelled`}
        />
        <StatCard
          label="Units sold"
          value={unitsSold}
          hint="Items in non-cancelled orders"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5">
          <h3 className="text-base font-semibold">Products &amp; stock</h3>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Total products</dt>
              <dd className="font-semibold">{listings.length}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Live for buyers</dt>
              <dd className="font-semibold">{publishedListings.length}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Private (profile incomplete)</dt>
              <dd className="font-semibold">{privateListings.length}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Out of stock</dt>
              <dd
                className={`font-semibold ${
                  outOfStock.length > 0 ? "text-red-700" : ""
                }`}
              >
                {outOfStock.length}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Almost sold out (1–2 left)</dt>
              <dd
                className={`font-semibold ${
                  lowStock.length > 0 ? "text-amber-700" : ""
                }`}
              >
                {lowStock.length}
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-4 text-sm font-semibold">
            {canSell ? (
              <>
                <Link
                  href="/account/seller/inventory"
                  className="inline-flex min-h-11 items-center text-primary-text hover:text-primary-text-hover"
                >
                  Manage my products →
                </Link>
                <Link
                  href="/account/my-listings/new"
                  className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
                >
                  + ADD YOUR PRODUCT
                </Link>
              </>
            ) : (
              <span className="text-muted">
                Selling is paused on this account.
              </span>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <h3 className="text-base font-semibold">Stock alerts</h3>
          {outOfStock.length === 0 && lowStock.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              {publishedListings.length === 0
                ? "Add a product to start selling."
                : "All your live products have stock available."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {[...outOfStock, ...lowStock].slice(0, 6).map((listing) => {
                const stock = inventory.get(listing.id) ?? 0;
                return (
                  <li
                    key={listing.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0 truncate font-medium">
                      {listing.title}
                    </span>
                    <span
                      className={`shrink-0 text-xs font-semibold ${
                        stock < 1 ? "text-red-700" : "text-amber-700"
                      }`}
                    >
                      {stock < 1 ? "Out of stock" : `${stock} left`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Recent orders</h3>
            <Link
              href="/account/seller/orders"
              className="inline-flex min-h-11 items-center text-xs font-semibold text-primary-text hover:text-primary-text-hover"
            >
              View all
            </Link>
          </div>
          {recentOrders.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              {ordersUnavailable
                ? "Orders are not available right now."
                : "No orders yet."}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {recentOrders.map((order) => (
                <li key={order.id} className="py-2.5">
                  <Link
                    href={`/account/seller/orders/${order.id}`}
                    className="flex items-center justify-between gap-2 transition-colors hover:text-primary-text-hover"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        #{shortOrderId(order.id)}
                      </p>
                      <p className="text-xs text-muted">
                        {formatOrderDateTime(order.created_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold">
                        {formatOrderMoney(order.total)}
                      </p>
                      <OrderStatusBadge status={order.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
