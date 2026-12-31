import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const agentSession = await getDeliveryAgentSession();
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Notification service unavailable." }, { status: 503 });

  if (agentSession) {
    const { data, error } = await admin.from("order_notifications")
      .select("id,order_id,status,title,message,created_at,read_at")
      .eq("recipient_agent_id", agentSession.agent.id)
      .order("created_at", { ascending: false }).limit(50);
    if (error) return NextResponse.json({ error: "Could not load notifications." }, { status: 503 });
    return NextResponse.json({ notifications: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
  }

  const { user } = await requireUser();
  const { data, error } = await admin.from("order_notifications")
    .select("id,order_id,status,title,message,created_at,read_at")
    .eq("recipient_user_id", user.id)
    .order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Could not load notifications." }, { status: 503 });
  return NextResponse.json({ notifications: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(request: Request) {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 50) : [];
  if (!ids.length) return NextResponse.json({ error: "Select notifications to mark as read." }, { status: 400 });

  const agentSession = await getDeliveryAgentSession();
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Notification service unavailable." }, { status: 503 });

  let query = admin.from("order_notifications").update({ read_at: new Date().toISOString() })
    .in("id", ids).is("read_at", null);
  if (agentSession) query = query.eq("recipient_agent_id", agentSession.agent.id);
  else {
    const { user } = await requireUser();
    query = query.eq("recipient_user_id", user.id);
  }
  const { error } = await query;
  if (error) return NextResponse.json({ error: "Could not update notifications." }, { status: 503 });
  return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
}
