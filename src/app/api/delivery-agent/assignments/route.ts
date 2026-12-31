import { NextResponse } from "next/server";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { encryptDeliveryPin, generateDeliveryPin, hashDeliveryPin } from "@/lib/seller-delivery-agents/security";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET() {
  const session = await getDeliveryAgentSession();
  if (!session) return NextResponse.json({ error: "Sign in again to view assignments." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });
  const select = "id,status,total,currency,contact_name,contact_phone,delivery_address,delivery_district_id,delivery_locality_id,created_at,assigned_at,order_items(id,title_snapshot,quantity,price_snapshot,line_total)";
  const [activeResult, historyResult] = await Promise.all([
    admin.from("orders").select(select).eq("delivery_agent_id", session.agent.id)
      .in("status", ["assigned","ready_for_collection","collected","out_for_delivery","delivered_awaiting_confirmation"])
      .order("assigned_at", { ascending: false }).limit(50),
    admin.from("orders").select(select).eq("delivery_agent_id", session.agent.id)
      .in("status", ["delivery_confirmed","delivered","cancelled","rejected","returned","refunded"])
      .order("updated_at", { ascending: false }).limit(50),
  ]);
  if (activeResult.error || historyResult.error) return NextResponse.json({ error: "Could not load delivery assignments." }, { status: 503 });
  const activeOrders = activeResult.data ?? [];
  const historyOrders = historyResult.data ?? [];
  const orderIds = [...activeOrders, ...historyOrders].map((order) => order.id);
  const allocationResult = orderIds.length
    ? await admin.from("order_delivery_fee_allocations")
        .select("order_id,agent_amount,agent_percent").in("order_id", orderIds)
    : { data: [], error: null };
  if (allocationResult.error) return NextResponse.json({ error: "Delivery allocation details are unavailable." }, { status: 503 });
  const allocations = new Map((allocationResult.data ?? []).map((row) => [row.order_id, {
    agentAmount: Number(row.agent_amount),
    agentPercent: Number(row.agent_percent),
  }]));
  const attachAllocation = (order: (typeof activeOrders)[number]) => ({
    ...order,
    deliveryAllocation: allocations.get(order.id) ?? null,
  });
  return NextResponse.json({
    assignments: activeOrders.map(attachAllocation),
    history: historyOrders.map(attachAllocation),
  }, { headers: { "Cache-Control": "no-store, private" } });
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
  if (error && status !== "delivered_awaiting_confirmation") {
    return NextResponse.json({ error: "This delivery update is not allowed or the assignment is no longer active." }, { status: 400 });
  }
  if (error && status === "delivered_awaiting_confirmation") {
    const { data: arrivedOrder } = await admin.from("orders").select("id")
      .eq("id", orderId).eq("delivery_agent_id", session.agent.id)
      .eq("status", "delivered_awaiting_confirmation").maybeSingle();
    if (!arrivedOrder) return NextResponse.json({ error: "This delivery update is not allowed or the assignment is no longer active." }, { status: 400 });
  }
  if (status === "delivered_awaiting_confirmation") {
    try {
      const pin = generateDeliveryPin();
      const ciphertext = encryptDeliveryPin(pin);
      const issued = await admin.rpc("delivery_confirmation_pin_issue", {
        p_agent_id: session.agent.id,
        p_order_id: orderId,
        p_pin_hash: hashDeliveryPin(pin),
        p_pin_ciphertext: "\\x" + ciphertext.toString("hex"),
        p_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
      if (issued.error) return NextResponse.json({ error: "Delivery arrived, but buyer confirmation could not be prepared. Please contact CITYMarket support." }, { status: 503 });
    } catch {
      return NextResponse.json({ error: "Delivery arrived, but secure PIN setup is unavailable. Please contact CITYMarket support." }, { status: 503 });
    }
  }
  return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
}
