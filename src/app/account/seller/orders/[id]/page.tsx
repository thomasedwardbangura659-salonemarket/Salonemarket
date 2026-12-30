import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import SellerOrderFulfilment from "@/components/account/SellerOrderFulfilment";
import SellerDisputeResponseForm from "@/components/account/SellerDisputeResponseForm";
import DisputeEvidenceUploader from "@/components/orders/DisputeEvidenceUploader";
import DisputeEvidenceList from "@/components/orders/DisputeEvidenceList";
import DisputeConversation from "@/components/orders/DisputeConversation";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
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
  title: "Seller Order Details — CITYMarket",
  description: "Confirm, fulfil or cancel a buyer order.",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SellerOrderDetailPage({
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
  if (order.seller_id !== user.id) notFound();
  const { data: disputeData } = await supabase.from("order_disputes")
    .select("id,status,seller_response,buyer_description,category").eq("order_id", order.id).maybeSingle();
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

  const admin = createSupabaseAdminClient();
  const { data: deliveryAllocation } = admin
    ? await admin.from("order_delivery_fee_allocations")
        .select("agent_percent,agent_amount,platform_percent,platform_amount,tax_percent,provisional_tax_amount,unallocated_percent,unallocated_amount")
        .eq("order_id", order.id).maybeSingle()
    : { data: null };

  const [itemsResult, eventsResult, buyerResult, directory] = await Promise.all([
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
      .from("profiles")
      .select("full_name, phone")
      .eq("id", order.buyer_id)
      .maybeSingle(),
    getLocationDirectory(),
  ]);

  const items = (itemsResult.data ?? []) as OrderItemRecord[];
  const events = (eventsResult.data ?? []) as OrderEventRecord[];
  const buyer = (buyerResult.data ?? null) as {
    full_name: string;
    phone: string | null;
  } | null;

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
          href="/account/seller/orders"
          className="text-sm font-semibold text-primary-text hover:text-primary-text-hover"
        >
          ← Back to seller orders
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
              Buyer: {buyer?.full_name ?? order.contact_name ?? "Not provided"}
            </p>
          </div>
          <OrderStatusBadge status={order.status} />
        </div>
        {disputeData ? (
          <div className="mt-5 space-y-3 border-t border-border pt-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
              <p className="font-semibold">Buyer complaint: {disputeData.category.replaceAll("_", " ")}</p>
              <p className="mt-1 whitespace-pre-wrap">{disputeData.buyer_description}</p>
              <p className="mt-2 text-xs text-muted">Case status: {disputeData.status.replaceAll("_", " ")}</p>
            </div>
            <DisputeConversation disputeId={disputeData.id} orderId={order.id} buyerId={order.buyer_id} sellerId={order.seller_id} status={disputeData.status} items={messageData ?? []} />
            <DisputeEvidenceList items={evidenceData ?? []} />
            {["open","seller_responded","under_review"].includes(disputeData.status) ? <><SellerDisputeResponseForm disputeId={disputeData.id} orderId={order.id} existingResponse={disputeData.seller_response} /><DisputeEvidenceUploader disputeId={disputeData.id} /></> : null}
          </div>
        ) : null}
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Update order status</h3>
          <p className="mt-1 mb-3 text-xs text-muted">
            Status updates are added to the buyer&apos;s order timeline.
            Cancelling returns the items to your inventory.
          </p>
          <SellerOrderFulfilment orderId={order.id} status={order.status} assignedAgentId={order.delivery_agent_id} />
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
          {deliveryAllocation ? (
            <div className="mt-4 border-t border-border pt-4">
              <h4 className="text-sm font-semibold">Delivery-fee allocation (simulated)</h4>
              <dl className="mt-2 space-y-1.5 text-xs">
                <div className="flex justify-between"><dt>Delivery agent ({deliveryAllocation.agent_percent}%)</dt><dd>{formatOrderMoney(deliveryAllocation.agent_amount)}</dd></div>
                <div className="flex justify-between"><dt>CITYMarket ({deliveryAllocation.platform_percent}%)</dt><dd>{formatOrderMoney(deliveryAllocation.platform_amount)}</dd></div>
                <div className="flex justify-between"><dt>Provisional tax ({deliveryAllocation.tax_percent}%)</dt><dd>{formatOrderMoney(deliveryAllocation.provisional_tax_amount)}</dd></div>
                <div className="flex justify-between"><dt>Unallocated ({deliveryAllocation.unallocated_percent}%)</dt><dd>{formatOrderMoney(deliveryAllocation.unallocated_amount)}</dd></div>
              </dl>
              <p className="mt-2 text-xs text-muted">These are planning allocations only. No money has been collected or paid out.</p>
            </div>
          ) : null}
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
                  <dt className="text-muted">Buyer note</dt>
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
