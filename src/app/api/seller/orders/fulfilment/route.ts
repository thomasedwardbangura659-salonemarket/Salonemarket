import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const { user } = await requireUser("/account/seller/orders");
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery service unavailable." }, { status: 503 });

  const orderId = new URL(request.url).searchParams.get("orderId");
  if (orderId && !UUID.test(orderId)) return NextResponse.json({ error: "Invalid order." }, { status: 400 });

  let assignedAgent: { id: string; full_name: string; whatsapp_phone: string; status: string } | null = null;
  if (orderId) {
    const { data: order, error: orderError } = await admin.from("orders")
      .select("id,delivery_agent_id").eq("id", orderId).eq("seller_id", user.id).maybeSingle();
    if (orderError || !order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    if (order.delivery_agent_id) {
      const { data } = await admin.from("seller_delivery_agents")
        .select("id,full_name,whatsapp_phone,status")
        .eq("id", order.delivery_agent_id).eq("seller_user_id", user.id).maybeSingle();
      assignedAgent = data ?? null;
    }
  }

  const [{ data: agents, error }, { data: busyOrders, error: busyError }] = await Promise.all([
    admin.from("seller_delivery_agents")
      .select("id,full_name,whatsapp_phone,status")
      .eq("seller_user_id", user.id).eq("status", "active").order("full_name"),
    admin.from("orders")
      .select("id,delivery_agent_id")
      .in("status", ["assigned", "ready_for_collection", "collected", "out_for_delivery", "delivered_awaiting_confirmation"])
      .not("delivery_agent_id", "is", null),
  ]);
  if (error || busyError) return NextResponse.json({ error: "Could not load available delivery agents." }, { status: 503 });
  const busyAgentIds = new Set((busyOrders ?? [])
    .filter(order => order.id !== orderId)
    .map(order => order.delivery_agent_id)
    .filter((id): id is string => typeof id === "string"));
  const availableAgents = (agents ?? []).filter(agent =>
    !busyAgentIds.has(agent.id) || agent.id === assignedAgent?.id
  );
  return NextResponse.json({ agents: availableAgents, assignedAgent }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(request: Request) {
  const { supabase } = await requireUser("/account/seller/orders");
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }

  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  const action = typeof body.action === "string" ? body.action : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : null;
  const agentId = typeof body.agentId === "string" ? body.agentId : "";

  if (!UUID.test(orderId)) return NextResponse.json({ error: "Invalid order." }, { status: 400 });

  if (action === "assign") {
    if (!UUID.test(agentId)) return NextResponse.json({ error: "Choose a valid delivery agent." }, { status: 400 });
    const { error } = await supabase.rpc("seller_assign_delivery_agent", { p_order_id: orderId, p_agent_id: agentId });
    if (error) return NextResponse.json({ error: error.code === "P0002" ? "Order or active delivery agent not found." : "The delivery agent could not be assigned. Check the order status and agent." }, { status: 400 });
  } else {
    if (!["accept", "reject", "prepare", "ready_for_assignment"].includes(action)) return NextResponse.json({ error: "Invalid order action." }, { status: 400 });
    if (action === "reject" && (!note || note.length < 3)) return NextResponse.json({ error: "Provide a short reason for rejecting the order." }, { status: 400 });
    const { error } = await supabase.rpc("seller_order_action", { p_order_id: orderId, p_action: action, p_note: note });
    if (error) return NextResponse.json({ error: error.message && error.message.length < 180 ? error.message : "The order could not be updated." }, { status: 400 });
  }

  return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
}
