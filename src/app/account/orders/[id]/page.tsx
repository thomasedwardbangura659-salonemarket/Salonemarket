import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import CancelOrderButton from "@/components/orders/CancelOrderButton";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { requireUser } from "@/lib/auth";
import {
  formatDirectoryLocation,
  getLocationDirectory,
} from "@/lib/marketplace";
import {
  formatOrderDateTime,
  formatOrderMoney,
  orderStatusLabel,
  shortOrderId,
  type OrderEventRecord,
  type OrderItemRecord,
  type OrderRecord,
} from "@/lib/orders";

export const metadata: Metadata = {
  title: "Order Details — CITYMarket",
  description: "Track the status of your CITYMarket order.",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BuyerOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();

  const { supabase, user } = await requireUser();
  const { data: orderData, error: orderError } = await supabase
    .from("orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (orderError || !orderData) notFound();
  const order = orderData as OrderRecord;
  if (order.buyer_id !== user.id) notFound();

  const [itemsResult, eventsResult, sellerResult, directory] = await Promise.all([
    supabase
      .from("order_items")
      .select("*")
      .eq("order_id", order.id)
      .order("id", { ascending: true }),
    supabase
      .from("order_events")
      .select("*")
      .eq("order_id", order.id)
      .order("id", { ascending: true }),
    supabase
      .from("seller_profiles")
      .select("store_name, contact_phone")
      .eq("user_id", order.seller_id)
      .maybeSingle(),
    getLocationDirectory(),
  ]);

  const items = (itemsResult.data ?? []) as OrderItemRecord[];
  const events = (eventsResult.data ?? []) as OrderEventRecord[];
  const seller = (sellerResult.data ?? null) as {
    store_name: string;
    contact_phone: string;
  } | null;

  // Buyers cannot read other users' seller_profiles rows, so fall back to the
  // seller name stored on the ordered listing when the profile lookup is empty.
  let sellerName = seller?.store_name ?? null;
  if (!sellerName) {
    const listingIds = [...new Set(items.map((item) => item.listing_id))];
    if (listingIds.length > 0) {
      const { data: listingRows } = await supabase
        .from("listings")
        .select("seller_id, seller_name")
        .in("id", listingIds);
      const rows = (listingRows ?? []) as {
        seller_id: string | null;
        seller_name: string | null;
      }[];
      const match =
        rows.find(
          (row) => row.seller_id === order.seller_id && row.seller_name
        ) ?? rows.find((row) => row.seller_name);
      if (match?.seller_name) sellerName = match.seller_name;
    }
  }

  const deliveryLocation = formatDirectoryLocation(
    directory,
    order.delivery_district_id,
    order.delivery_locality_id,
    "—"
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/account/orders"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to my orders
        </Link>
        <span className="text-xs text-muted">
          Placed {formatOrderDateTime(order.created_at)}
        </span>
      </div>

      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight">
              Order #{shortOrderId(order.id)}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Seller: {sellerName ?? "CITYMarket seller"}
              {seller?.contact_phone ? ` · ${seller.contact_phone}` : ""}
            </p>
          </div>
          <OrderStatusBadge status={order.status} />
        </div>

        <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4">
          <h3 className="text-sm font-bold text-green-900">What happens next?</h3>
          {order.status === "pending" ? (
            <>
              <p className="mt-1 text-sm text-green-800">
                Your order has been submitted. The seller must review it and
                confirm that the item is available before delivery can be arranged.
                No payment has been collected by CITYMarket.
              </p>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-green-800">
                <li>Wait for the seller to confirm or decline this order.</li>
                <li>After confirmation, agree the delivery fee and delivery details with the seller.</li>
                <li>The seller must arrange an active delivery agent before dispatch.</li>
                <li>Only confirm receipt after the item reaches you.</li>
              </ol>
              <p className="mt-3 text-sm font-semibold text-green-900">
                Do not place the same order again while this one is pending.
                Use this order page to follow its progress.
              </p>
              <div className="mt-3">
                <CancelOrderButton orderId={order.id} />
              </div>
            </>
          ) : order.status === "confirmed" || order.status === "processing" ? (
            <p className="mt-1 text-sm text-muted">
              The seller has accepted your order. The seller should now prepare
              the item, confirm the delivery fee with you and arrange an active
              delivery agent. Check this page for status updates. Payment is
              arranged directly with the seller when you receive the item;
              CITYMarket has not collected an online payment.
            </p>
          ) : order.status === "shipped" ? (
            <p className="mt-1 text-sm text-muted">
              Your order has been marked as dispatched. Coordinate delivery
              with the seller and check the item before confirming receipt.
              Do not share a delivery confirmation PIN until you have received
              and checked the order.
            </p>
          ) : order.status === "delivered" ? (
            <p className="mt-1 text-sm text-muted">
              This order is marked as delivered. If you did not receive it,
              contact CITYMarket support promptly and do not treat this status
              as proof of payment.
            </p>
          ) : order.status === "cancelled" ? (
            <p className="mt-1 text-sm text-muted">
              This order has been cancelled and cannot proceed. The item should
              return to the seller&apos;s available stock.
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">
              Follow the order timeline below for the latest update. Contact
              the seller if you need clarification about delivery arrangements.
            </p>
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 lg:col-span-2">
          <h3 className="text-base font-semibold">Items</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Item
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Price
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Qty
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-semibold">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3 font-medium">
                      {item.title_snapshot}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted">
                      {formatOrderMoney(item.price_snapshot)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-semibold">
                      {formatOrderMoney(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Subtotal</dt>
              <dd>{formatOrderMoney(order.subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Delivery fee</dt>
              <dd>{formatOrderMoney(order.delivery_fee)}</dd>
            </div>
            <div className="flex justify-between text-base font-bold">
              <dt>Total</dt>
              <dd className="text-primary-text">{formatOrderMoney(order.total)}</dd>
            </div>
          </dl>
        </section>

        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-white p-5">
            <h3 className="text-base font-semibold">Delivery details</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt className="text-muted">Contact</dt>
                <dd className="font-medium">{order.contact_name ?? "Not provided"}</dd>
                <dd className="text-muted">{order.contact_phone ?? "Not provided"}</dd>
              </div>
              <div>
                <dt className="text-muted">Location</dt>
                <dd className="font-medium">{deliveryLocation}</dd>
              </div>
              <div>
                <dt className="text-muted">Address</dt>
                <dd className="whitespace-pre-line font-medium">
                  {order.delivery_address ?? "Not provided"}
                </dd>
              </div>
              {order.buyer_note ? (
                <div>
                  <dt className="text-muted">Order note</dt>
                  <dd className="whitespace-pre-line">{order.buyer_note}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          <section className="rounded-xl border border-border bg-white p-5">
            <h3 className="text-base font-semibold">Order timeline</h3>
            <ol className="mt-3 space-y-3">
              {events.map((event) => (
                <li key={event.id} className="border-l-2 border-primary/40 pl-3">
                  <p className="text-sm font-semibold">
                    {orderStatusLabel(event.status)}
                  </p>
                  {event.note ? (
                    <p className="text-xs leading-relaxed text-muted">
                      {event.note}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-[11px] text-muted">
                    {formatOrderDateTime(event.created_at)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
