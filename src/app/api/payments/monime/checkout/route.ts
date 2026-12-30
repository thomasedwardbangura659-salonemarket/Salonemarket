import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSessionUser } from "@/lib/auth";
import { hasAcceptedCurrentPolicies } from "@/lib/policy-check";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  createMonimeTestCheckout,
  getMonimeCheckoutAmountMinor,
  getMonimeTestConfig,
  getMonimeTestReturnBaseUrl,
} from "@/lib/payments/monime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACCEPTED_ORDER_STATUSES = new Set([
  "confirmed", "processing", "preparing", "awaiting_agent_assignment",
  "assigned", "ready_for_collection", "collected", "out_for_delivery",
]);

export async function POST(request: Request) {
  const config = getMonimeTestConfig();
  if (!config) {
    return NextResponse.json({ error: "Monime test checkout is not configured." }, { status: 503 });
  }

  const requestOrigin = request.headers.get("origin");
  const returnBaseUrl = getMonimeTestReturnBaseUrl();
  const requestUrlOrigin = new URL(request.url).origin;
  const originAllowed = process.env.NODE_ENV === "production"
    ? requestOrigin === returnBaseUrl
    : requestOrigin === returnBaseUrl || requestOrigin === requestUrlOrigin;
  if (!returnBaseUrl || !originAllowed) {
    return NextResponse.json({ error: "Cross-origin payment requests are not allowed." }, { status: 403 });
  }

  const { supabase, user } = await getSessionUser();
  if (!supabase || !user) {
    return NextResponse.json({ error: "Please sign in before paying." }, { status: 401 });
  }
  const policyCheck = await hasAcceptedCurrentPolicies(supabase, user.id);
  if (!policyCheck.backendAvailable) {
    return NextResponse.json(
      { error: "CITYMarket policy acceptance could not be verified. Please try again later." },
      { status: 503 }
    );
  }
  if (!policyCheck.accepted) {
    return NextResponse.json(
      { error: "Accept CITYMarket's current policies before making a payment." },
      { status: 403 }
    );
  }

  let body: { orderId?: unknown };
  try {
    body = await request.json() as { orderId?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    return NextResponse.json({ error: "Invalid order reference." }, { status: 400 });
  }

  // Read through the buyer's session so RLS and ownership are enforced.
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id,buyer_id,status,total,currency")
    .eq("id", orderId)
    .eq("buyer_id", user.id)
    .maybeSingle();
  if (orderError || !order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  if (!ACCEPTED_ORDER_STATUSES.has(order.status)) {
    return NextResponse.json({
      error: "Online payment is available only after the seller accepts the order and before delivery.",
    }, { status: 409 });
  }
  if (order.currency !== "SLE") {
    return NextResponse.json({ error: "This order currency is not supported by Monime." }, { status: 409 });
  }
  const total = Number(order.total);
  const amountMinor = Math.round(total * 100);
  if (!Number.isFinite(total) || total <= 0 || !Number.isSafeInteger(amountMinor) ||
      Math.abs(total * 100 - amountMinor) > 0.000001) {
    return NextResponse.json({ error: "The order total is invalid for payment." }, { status: 409 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Secure payment storage is not configured." }, { status: 503 });
  }

  // Never permit a second provider charge for an order already confirmed as paid.
  const { data: paidAttempt } = await admin
    .from("payment_provider_attempts")
    .select("id")
    .eq("order_id", orderId)
    .eq("buyer_id", user.id)
    .eq("provider_code", "monime")
    .eq("environment", "test")
    .eq("status", "succeeded")
    .limit(1)
    .maybeSingle();
  if (paidAttempt) {
    return NextResponse.json({ error: "This order already has a verified Monime payment." }, { status: 409 });
  }

  // Reuse an unfinished attempt so browser retries cannot create duplicate sessions.
  const { data: existing } = await admin
    .from("payment_provider_attempts")
    .select("id,merchant_reference,idempotency_key,provider_reference,checkout_url,status,amount_minor")
    .eq("order_id", orderId)
    .eq("buyer_id", user.id)
    .eq("provider_code", "monime")
    .in("status", ["created", "pending", "unknown"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let attempt = existing;
  if (attempt && Number(attempt.amount_minor) !== amountMinor) {
    return NextResponse.json({ error: "An existing payment attempt has a different order amount. Contact support." }, { status: 409 });
  }

  if (!attempt) {
    const idempotencyKey = randomUUID();
    const merchantReference = `CITY-${orderId.slice(0, 8)}-${idempotencyKey.slice(0, 8)}`;
    const { data: inserted, error: insertError } = await admin
      .from("payment_provider_attempts")
      .insert({
        order_id: orderId,
        buyer_id: user.id,
        provider_code: "monime",
        environment: "test",
        merchant_reference: merchantReference,
        idempotency_key: idempotencyKey,
        amount_minor: amountMinor,
        currency: "SLE",
        status: "created",
      })
      .select("id,merchant_reference,idempotency_key,provider_reference,checkout_url,status,amount_minor")
      .single();
    if (insertError || !inserted) {
      // A concurrent request may have won the insert; fetch that attempt and reuse it.
      const { data: raced } = await admin
        .from("payment_provider_attempts")
        .select("id,merchant_reference,idempotency_key,provider_reference,checkout_url,status,amount_minor")
        .eq("order_id", orderId)
        .eq("buyer_id", user.id)
        .eq("provider_code", "monime")
        .in("status", ["created", "pending", "unknown"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!raced) {
        return NextResponse.json({ error: "Could not safely create a payment attempt." }, { status: 503 });
      }
      attempt = raced;
    } else {
      attempt = inserted;
    }
  }

  if (attempt.checkout_url && attempt.provider_reference) {
    return NextResponse.json({ checkoutUrl: attempt.checkout_url, environment: "test" });
  }

  const siteBase = returnBaseUrl;
  try {
    const session = await createMonimeTestCheckout({
      orderId,
      merchantReference: attempt.merchant_reference,
      idempotencyKey: attempt.idempotency_key,
      amountMinor,
      successUrl: `${siteBase}/api/payments/monime/return?orderId=${encodeURIComponent(orderId)}&payment=return`,
      cancelUrl: `${siteBase}/api/payments/monime/return?orderId=${encodeURIComponent(orderId)}&payment=cancelled`,
      config,
    });
    if (!session.id || !session.redirectUrl || session.status !== "pending" ||
        session.reference !== attempt.merchant_reference ||
        getMonimeCheckoutAmountMinor(session) !== amountMinor) {
      throw new Error("Monime returned a checkout session that did not match the requested order.");
    }
    let checkoutUrl: URL;
    try {
      checkoutUrl = new URL(session.redirectUrl);
    } catch {
      throw new Error("Monime returned an invalid checkout URL.");
    }
    if (checkoutUrl.protocol !== "https:" ||
        (checkoutUrl.hostname !== "checkout.monime.io" && !checkoutUrl.hostname.endsWith(".monime.io"))) {
      throw new Error("Monime returned an unexpected checkout URL.");
    }
    const { error: updateError } = await admin
      .from("payment_provider_attempts")
      .update({
        provider_reference: session.id,
        checkout_url: checkoutUrl.toString(),
        provider_status: session.status,
        status: "pending",
        updated_at: new Date().toISOString(),
      })
      .eq("id", attempt.id);
    if (updateError) {
      // Keep the attempt and idempotency key; a retry will safely request the same session.
      return NextResponse.json({ error: "Checkout was created but could not be recorded. Retry safely or contact support." }, { status: 503 });
    }
    return NextResponse.json({ checkoutUrl: checkoutUrl.toString(), environment: "test" });
  } catch (error) {
    console.error("Monime test checkout initiation failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Monime test checkout could not be started. Please retry." }, { status: 502 });
  }
}
