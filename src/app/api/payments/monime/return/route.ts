import { NextResponse } from "next/server";
import { getMonimeTestReturnBaseUrl } from "@/lib/payments/monime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectToOrder(request: Request, status: 302 | 303) {
  const incoming = new URL(request.url);
  const orderId = incoming.searchParams.get("orderId") ?? "";
  const payment = incoming.searchParams.get("payment") === "cancelled" ? "cancelled" : "return";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    return NextResponse.json({ error: "Invalid order reference." }, { status: 400 });
  }
  const baseUrl = getMonimeTestReturnBaseUrl();
  if (!baseUrl) return NextResponse.json({ error: "Payment return is not configured." }, { status: 503 });
  const destination = new URL(`/account/orders/${orderId}?payment=${payment}`, baseUrl);
  // This endpoint is UX navigation only. A return/callback never proves payment;
  // the signed webhook plus server-side Monime retrieval remains authoritative.
  return NextResponse.redirect(destination, status);
}

export async function GET(request: Request) {
  return redirectToOrder(request, 302);
}

export async function POST(request: Request) {
  return redirectToOrder(request, 303);
}
