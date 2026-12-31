import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const { supabase } = await requireUser("/checkout");
  const listingId = new URL(request.url).searchParams.get("listingId") ?? "";
  if (!UUID.test(listingId)) return NextResponse.json({ error: "Invalid listing." }, { status: 400 });
  const { data, error } = await supabase.rpc("checkout_get_delivery_fee", { p_listing_id: listingId });
  const quote = Array.isArray(data) ? data[0] : data;
  if (error || !quote || typeof quote.delivery_fee !== "number" && typeof quote.delivery_fee !== "string") {
    return NextResponse.json({ error: "Delivery pricing is unavailable. Refresh checkout and try again." }, { status: 409 });
  }
  return NextResponse.json({ deliveryFee: Number(quote.delivery_fee), currency: "SLE" }, {
    headers: { "Cache-Control": "no-store, private" },
  });
}
