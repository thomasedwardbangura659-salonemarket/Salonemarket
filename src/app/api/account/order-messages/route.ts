import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export async function POST(request: Request) {
  const { supabase, user } = await requireUser("/account/inbox");
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const input = body as { orderId?: unknown; message?: unknown };
  const orderId = typeof input.orderId === "string" ? input.orderId : "";
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId) ||
      message.length < 1 || message.length > 4000) {
    return NextResponse.json({ error: "Enter a message of 1–4000 characters." }, { status: 400 });
  }
  const { data: order, error: orderError } = await supabase
    .from("orders").select("id,buyer_id,seller_id").eq("id", orderId).maybeSingle();
  if (orderError || !order || (order.buyer_id !== user.id && order.seller_id !== user.id)) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const { data, error } = await supabase
    .from("order_conversation_messages")
    .insert({ order_id: orderId, sender_id: user.id, message })
    .select("id,order_id,sender_id,message,created_at").single();
  if (error) {
    return NextResponse.json({ error: "Messaging is not available until the approved database migration is applied." }, { status: 503 });
  }
  return NextResponse.json({ message: data }, { status: 201 });
}
