import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatOrderDateTime, formatOrderMoney, shortOrderId, type OrderRecord } from "@/lib/orders";

export const metadata = { title: "Inbox — CITYMarket", description: "Your private CITYMarket order conversations." };

export default async function AccountInboxPage() {
  const { supabase, user } = await requireUser("/account/inbox");
  const { data, error } = await supabase.from("orders").select("*")
    .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
    .order("created_at", { ascending: false }).limit(100);
  if (error) {
    return <section className="rounded-xl border border-border bg-white p-5"><h1 className="text-xl font-bold">Inbox</h1><p className="mt-2 text-sm text-muted">Order conversations are not available yet. The inbox will become active after its database migration is approved and applied.</p></section>;
  }
  const orders = (data ?? []) as OrderRecord[];
  return <section className="rounded-xl border border-border bg-white p-5">
    <h1 className="text-xl font-bold">Inbox</h1>
    <p className="mt-1 text-sm text-muted">Private messages with buyers and sellers, organised by order.</p>
    {orders.length ? <ul className="mt-4 divide-y divide-border">{orders.map((order) => <li key={order.id} className="py-3">
      <Link href={`/account/inbox/${order.id}`} className="flex flex-wrap items-center justify-between gap-2 hover:text-primary-text-hover">
        <span><span className="block text-sm font-semibold">Order #{shortOrderId(order.id)}</span><span className="text-xs text-muted">{formatOrderDateTime(order.created_at)} · {order.buyer_id === user.id ? "You are the buyer" : "You are the seller"}</span></span>
        <span className="text-sm font-semibold">{formatOrderMoney(order.total)} · Open conversation →</span>
      </Link>
    </li>)}</ul> : <p className="mt-4 text-sm text-muted">No orders yet. Conversations will appear here when an order is placed.</p>}
  </section>;
}
