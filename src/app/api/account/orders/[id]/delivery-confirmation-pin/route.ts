import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { decryptDeliveryPin, hashActivationCode } from "@/lib/seller-delivery-agents/security";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid order." }, { status: 400 });
  const { supabase, user } = await requireUser();
  const { data: order } = await supabase.from("orders").select("id,status,buyer_id").eq("id", id).maybeSingle();
  if (!order || order.buyer_id !== user.id) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if (order.status !== "delivered_awaiting_confirmation") {
    return NextResponse.json({ error: "The delivery PIN will be available when the agent marks the order as arrived." }, { status: 409 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Delivery confirmation is unavailable." }, { status: 503 });
  const { data: record } = await admin.from("order_delivery_confirmation_pins")
    .select("pin_ciphertext,expires_at,failed_attempts,verified_at").eq("order_id", id).maybeSingle();
  if (!record || record.verified_at || new Date(record.expires_at).getTime() <= Date.now() || record.failed_attempts >= 5) {
    return NextResponse.json({ error: "The delivery PIN is unavailable or expired. Contact CITYMarket support." }, { status: 410 });
  }
  try {
    const encoded = record.pin_ciphertext as unknown as string;
    const bytes = encoded.startsWith("\\x") ? Buffer.from(encoded.slice(2), "hex") : Buffer.from(encoded, "base64");
    const pin = decryptDeliveryPin(bytes);
    return NextResponse.json({ pin, expiresAt: record.expires_at }, { headers: { "Cache-Control": "no-store, private" } });
  } catch {
    return NextResponse.json({ error: "Could not securely retrieve the delivery PIN." }, { status: 503 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid order." }, { status: 400 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!/^\d{6}$/.test(pin)) return NextResponse.json({ error: "Enter the six-digit delivery PIN." }, { status: 400 });
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.rpc("buyer_delivery_confirmation_pin_verify", {
    p_order_id: id, p_buyer_id: user.id, p_pin_hash: hashActivationCode(pin),
  });
  if (error) return NextResponse.json({ error: "Could not verify the delivery PIN." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Incorrect, expired, or already used PIN. Five incorrect attempts lock confirmation." }, { status: 400 });
  return NextResponse.json({ confirmed: true }, { headers: { "Cache-Control": "no-store" } });
}
