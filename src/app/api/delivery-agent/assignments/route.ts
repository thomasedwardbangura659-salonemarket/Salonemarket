import { NextResponse } from "next/server";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET() {
  const session = await getDeliveryAgentSession();
  if (!session) return NextResponse.json({ error: "Sign in again to view assignments." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });
  const { data, error } = await admin.from("orders")
    .select("id,status,total,currency,contact_name,contact_phone,delivery_address,delivery_district_id,delivery_locality_id,created_at,assigned_at,order_items(id,title_snapshot,quantity,price_snapshot,line_total)")
    .eq("delivery_agent_id", session.agent.id)
    .in("status", ["assigned","ready_for_collection","collected","out_for_delivery","delivered_awaiting_confirmation"])
    .order("assigned_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Could not load delivery assignments." }, { status: 503 });
  return NextResponse.json({ assignments: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(request: Request) {
  const session = await getDeliveryAgentSession();
  if (!session) return NextResponse.json({ error: "Sign in again to update delivery progress." }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  const status = typeof body.status === "string" ? body.status : "";
  if (!UUID.test(orderId) || !["ready_for_collection","collected","out_for_delivery","delivered_awaiting_confirmation"].includes(status)) {
    return NextResponse.json({ error: "Invalid delivery update." }, { status: 400 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });
  const { error } = await admin.rpc("delivery_agent_update_order", {
    p_agent_id: session.agent.id, p_order_id: orderId, p_status: status,
  });
  if (error) return NextResponse.json({ error: "This delivery update is not allowed or the assignment is no longer active." }, { status: 400 });
  return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
}
