import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getDeliveryAgentSession();
  if (!session) return NextResponse.json({ error: "Sign in to view assignments." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });
  const { data: assignments, error } = await admin.from("order_delivery_assignments")
    .select("id,order_id,assigned_at,status").eq("agent_id", session.agent.id)
    .in("status", ["active","completed"]).order("assigned_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Could not load your assignments." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const ids = [...new Set((assignments ?? []).map(row => row.order_id))];
  if (!ids.length) return NextResponse.json({ assignments: [] }, { headers: { "Cache-Control": "no-store, private" } });
  const [ordersResult, itemsResult] = await Promise.all([
    admin.from("orders").select("id,status,total,currency,contact_name,contact_phone,delivery_address,created_at,delivery_assigned_at,delivery_ready_at,delivery_collected_at,delivery_out_at,delivered_awaiting_confirmation_at").in("id", ids),
    admin.from("order_items").select("order_id,title_snapshot,quantity").in("order_id", ids),
  ]);
  if (ordersResult.error || itemsResult.error) return NextResponse.json({ error: "Could not load delivery details." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const orderMap = new Map((ordersResult.data ?? []).map(row => [row.id, row]));
  const itemsMap = new Map<string, {title_snapshot:string;quantity:number}[]>();
  for (const item of itemsResult.data ?? []) itemsMap.set(item.order_id, [...(itemsMap.get(item.order_id) ?? []), item]);
  return NextResponse.json({ assignments: (assignments ?? []).flatMap(a => {
    const order = orderMap.get(a.order_id);
    return order ? [{ ...a, order, items: itemsMap.get(a.order_id) ?? [] }] : [];
  }) }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(request: Request) {
  const session = await getDeliveryAgentSession();
  if (!session) return NextResponse.json({ error: "Sign in to update deliveries." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  const status = typeof body.status === "string" ? body.status : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0,500) : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId) ||
      !["collected","out_for_delivery","delivered_awaiting_confirmation"].includes(status)) {
    return NextResponse.json({ error: "Invalid delivery update." }, { status: 400 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });
  const { error } = await admin.rpc("agent_update_order_delivery_status", {
    p_agent_id: session.agent.id, p_order_id: orderId, p_status: status, p_note: note || null,
  });
  if (error) return NextResponse.json({ error: "This delivery could not be updated. Check its assignment and current status." }, { status: 409, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
}
