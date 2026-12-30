import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import CancelOrderButton from "@/components/orders/CancelOrderButton";
import MonimeTestCheckoutButton from "@/components/orders/MonimeTestCheckoutButton";
import { isMonimeTestCheckoutEnabled } from "@/lib/payments/monime";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import DeliveryConfirmationPin from "@/components/orders/DeliveryConfirmationPin";
import BuyerOrderDisputeForm from "@/components/orders/BuyerOrderDisputeForm";
import DisputeEvidenceUploader from "@/components/orders/DisputeEvidenceUploader";
import DisputeEvidenceList from "@/components/orders/DisputeEvidenceList";
import DisputeConversation from "@/components/orders/DisputeConversation";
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
  const paymentAdmin = isMonimeTestCheckoutEnabled() ? createSupabaseAdminClient() : null;
  const { data: monimeAttempt } = paymentAdmin
    ? await paymentAdmin
        .from("payment_provider_attempts")
        .select("status")
        .eq("order_id", order.id)
        .eq("buyer_id", user.id)
        .eq("provider_code", "monime")
        .eq("environment", "test")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };
  const { data: disputeData } = await supabase.from("order_disputes")
    .select("id,status").eq("order_id", order.id).maybeSingle();
  const { data: evidenceData } = disputeData
    ? await supabase.from("order_dispute_evidence")
        .select("id,evidence_kind,storage_path,description,created_at")
        .eq("dispute_id", disputeData.id).order("created_at", { ascending: true })
    : { data: [] };
  const { data: messageData } = disputeData
    ? await supabase.from("order_dispute_messages")
        .select("id,author_id,message,created_at")
        .eq("dispute_id", disputeData.id).order("created_at", { ascending: true })
    : { data: [] };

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

        {order.status === "delivered_awaiting_confirmation" ? (
          <DeliveryConfirmationPin orderId={order.id} />
        ) : null}
        {order.status === "delivery_confirmed" && !disputeData ? (
          <BuyerOrderDisputeForm orderId={order.id} />
        ) : null}
        {disputeData ? (
          <div className="mt-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
            <div>
              <p className="font-semibold">Buyer-protection case: {disputeData.status.replaceAll("_", " ")}</p>
              <p className="mt-1 text-xs text-muted">The order is under CITYMarket review. Settlement remains on hold until an authorised decision is recorded.</p>
            </div>
            <DisputeConversation disputeId={disputeData.id} orderId={order.id} buyerId={order.buyer_id} sellerId={order.seller_id} status={disputeData.status} items={messageData ?? []} />
            <DisputeEvidenceList items={evidenceData ?? []} />
            {["open","seller_responded","under_review"].includes(disputeData.status) ? <DisputeEvidenceUploader disputeId={disputeData.id} /> : null}
          </div>
        ) : null}
        {isMonimeTestCheckoutEnabled() && monimeAttempt?.status === "succeeded" ? (
          <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">
            Monime test payment verified. No real money was moved, and order fulfilment remains subject to the normal seller and delivery workflow.
          </div>
        ) : null}
        {isMonimeTestCheckoutEnabled() && monimeAttempt?.status !== "succeeded" && [
          "confirmed", "processing", "preparing", "awaiting_agent_assignment",
          "assigned", "ready_for_collection", "collected", "out_for_delivery",
        ].includes(order.status) ? (
          <>
            {monimeAttempt?.status === "pending" ? (
              <p className="mt-3 text-sm text-muted">Monime test payment is awaiting provider confirmation. This page return alone does not confirm payment.</p>
            ) : null}
            <MonimeTestCheckoutButton orderId={order.id} />
          </>
        ) : null}
        {order.status === "pending" ? (
          <div className="mt-4 rounded-lg border border-border bg-gray-50 p-4">
            <p className="text-sm text-muted">
              This order is waiting for the seller to confirm it. You can
              cancel it now — the items will go back on sale.
            </p>
            <div className="mt-3">
              <CancelOrderButton orderId={order.id} />
            </div>
          </div>
        ) : null}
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
