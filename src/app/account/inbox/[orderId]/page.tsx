import Link from "next/link";
import { notFound } from "next/navigation";
import OrderConversation from "@/components/orders/OrderConversation";
import { requireUser } from "@/lib/auth";
import { shortOrderId } from "@/lib/orders";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrderInboxPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!UUID.test(orderId)) notFound();
  const { supabase, user } = await requireUser(`/account/inbox/${orderId}`);
  const { data: order } = await supabase.from("orders").select("id,buyer_id,seller_id").eq("id", orderId).maybeSingle();
  if (!order || (order.buyer_id !== user.id && order.seller_id !== user.id)) notFound();
  const { data, error } = await supabase.from("order_conversation_messages")
    .select("id,sender_id,message,created_at").eq("order_id", orderId).order("created_at", { ascending: true }).limit(500);
  return <div className="space-y-4">
    <Link href="/account/inbox" className="text-sm font-semibold text-primary-text">← Back to inbox</Link>
    <h1 className="text-xl font-bold">Conversation for order #{shortOrderId(orderId)}</h1>
    {error ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Messaging is awaiting database migration approval. Your order and existing records are unchanged.</div> :
      <OrderConversation orderId={orderId} currentUserId={user.id} initialMessages={data ?? []} />}
  </div>;
}
