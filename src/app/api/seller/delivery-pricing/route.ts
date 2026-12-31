import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase } = await requireUser("/account/seller/delivery-pricing");
  const [{ data, error }, { data: rulesData, error: rulesError }] = await Promise.all([
    supabase.rpc("seller_get_delivery_fee"),
    supabase.rpc("citymarket_get_delivery_allocation_rules"),
  ]);
  if (error || rulesError) return NextResponse.json({ error: "Seller delivery pricing is unavailable." }, { status: 403 });
  const rules = Array.isArray(rulesData) ? rulesData[0] : rulesData;
  return NextResponse.json({
    deliveryFee: Number(data ?? 0),
    currency: "SLE",
    allocationRules: rules ? {
      agentPercent: Number(rules.agent_percent),
      platformPercent: Number(rules.platform_percent),
      taxPercent: Number(rules.tax_percent),
      unallocatedPercent: Number(rules.unallocated_percent),
    } : null,
  }, {
    headers: { "Cache-Control": "no-store, private" },
  });
}

export async function PATCH(request: Request) {
  const { supabase } = await requireUser("/account/seller/delivery-pricing");
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const fee = body.deliveryFee;
  if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || fee > 5000 || Math.abs(Math.round(fee * 100) - fee * 100) >= 1e-7) {
    return NextResponse.json({ error: "Enter a delivery fee from SLE 0.00 to SLE 5,000.00, using no more than two decimal places." }, { status: 400 });
  }
  const { data, error } = await supabase.rpc("seller_set_delivery_fee", { p_delivery_fee: fee });
  if (error) return NextResponse.json({ error: error.message && error.message.length < 180 ? error.message : "Could not save delivery pricing." }, { status: 403 });
  return NextResponse.json({ saved: true, deliveryFee: Number(data ?? fee) }, {
    headers: { "Cache-Control": "no-store, private" },
  });
}
