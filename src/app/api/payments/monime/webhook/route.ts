import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  getMonimeCheckoutAmountMinor,
  getMonimeTestConfig,
  retrieveMonimeTestCheckout,
  verifyMonimeWebhookSignature,
} from "@/lib/payments/monime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MonimeWebhook = {
  event?: { id?: string; name?: string; timestamp?: string };
  object?: { id?: string; type?: string };
  data?: { id?: string; status?: string };
};

export async function POST(request: Request) {
  const config = getMonimeTestConfig();
  if (!config) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });

  const rawBody = Buffer.from(await request.arrayBuffer());
  const signature = request.headers.get("monime-signature");
  if (!verifyMonimeWebhookSignature(rawBody, signature, config.webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: MonimeWebhook;
  try {
    payload = JSON.parse(rawBody.toString("utf8")) as MonimeWebhook;
  } catch {
    return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
  }
  const eventId = payload.event?.id;
  const eventName = payload.event?.name;
  const sessionId = payload.object?.id;
  if (!eventId || !eventName || !sessionId || payload.object?.type !== "checkout_session") {
    return NextResponse.json({ error: "Unsupported webhook event." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Payment storage is unavailable." }, { status: 503 });

  const { data: eventRow, error: eventInsertError } = await admin
    .from("payment_provider_webhook_events")
    .insert({
      provider_code: "monime",
      environment: "test",
      provider_event_id: eventId,
      event_type: eventName,
      provider_reference: sessionId,
      signature_verified: true,
      payload: payload,
      processing_status: "received",
    })
    .select("id")
    .single();

  let storedEvent = eventRow;
  if (eventInsertError?.code === "23505") {
    // A previously failed/unfinished delivery must be retryable. Only terminal
    // processed/ignored rows are acknowledged as completed duplicates.
    const { data: priorEvent, error: priorEventError } = await admin
      .from("payment_provider_webhook_events")
      .select("id,processing_status")
      .eq("provider_code", "monime")
      .eq("environment", "test")
      .eq("provider_event_id", eventId)
      .maybeSingle();
    if (priorEventError || !priorEvent) {
      return NextResponse.json({ error: "Could not load duplicate webhook event." }, { status: 503 });
    }
    if (["processed", "ignored"].includes(priorEvent.processing_status)) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    storedEvent = priorEvent;
  } else if (eventInsertError || !eventRow) {
    return NextResponse.json({ error: "Could not record webhook event." }, { status: 503 });
  }
  const eventRecordId = storedEvent!.id;

  // Atomically claim the inbox row. Concurrent deliveries can no longer both
  // process the same event: only one request can move received/failed -> processing.
  const { data: claimedEvent, error: claimError } = await admin
    .from("payment_provider_webhook_events")
    .update({ processing_status: "processing" })
    .eq("id", eventRecordId)
    .in("processing_status", ["received", "failed"])
    .select("id")
    .maybeSingle();
  if (claimError) {
    return NextResponse.json({ error: "Could not claim webhook event for processing." }, { status: 503 });
  }
  if (!claimedEvent) {
    const { data: currentEvent, error: currentEventError } = await admin
      .from("payment_provider_webhook_events")
      .select("processing_status")
      .eq("id", eventRecordId)
      .maybeSingle();
    if (currentEventError || !currentEvent) {
      return NextResponse.json({ error: "Could not confirm webhook processing state." }, { status: 503 });
    }
    if (["processed", "ignored", "processing"].includes(currentEvent.processing_status)) {
      return NextResponse.json({ received: true, duplicate: true, processing: currentEvent.processing_status === "processing" });
    }
    return NextResponse.json({ error: "Webhook event could not be claimed; retry delivery." }, { status: 503 });
  }

  if (!["checkout_session.completed", "checkout_session.cancelled", "checkout_session.expired"].includes(eventName)) {
    await admin.from("payment_provider_webhook_events")
      .update({ processing_status: "ignored", processed_at: new Date().toISOString() })
      .eq("id", eventRecordId);
    return NextResponse.json({ received: true, ignored: true });
  }

  const { data: attempt, error: attemptError } = await admin
    .from("payment_provider_attempts")
    .select("id,merchant_reference,amount_minor,status")
    .eq("provider_code", "monime")
    .eq("environment", "test")
    .eq("provider_reference", sessionId)
    .maybeSingle();

  if (attemptError || !attempt) {
    // The provider can deliver a fast webhook before the checkout route has
    // persisted the session reference. Keep this event retryable instead of
    // acknowledging and permanently discarding a potentially valid payment.
    await admin.from("payment_provider_webhook_events")
      .update({ processing_status: "failed" })
      .eq("id", eventRecordId);
    return NextResponse.json(
      { error: "Payment attempt is not available yet; retry webhook delivery." },
      { status: 503 }
    );
  }

  try {
    // A webhook is only a trigger. Retrieve the session from Monime and validate
    // its state, merchant reference, and exact SLE amount before recording success.
    const session = await retrieveMonimeTestCheckout(sessionId, config);
    if (session.id !== sessionId) {
      throw new Error("Monime returned a different checkout session reference.");
    }
    const expectedStatus = eventName === "checkout_session.completed"
      ? "completed"
      : eventName === "checkout_session.cancelled" ? "cancelled" : "expired";
    if (session.status !== expectedStatus || session.reference !== attempt.merchant_reference) {
      throw new Error("Monime session status/reference did not match the local attempt.");
    }
    const amountMinor = getMonimeCheckoutAmountMinor(session);
    if (amountMinor !== Number(attempt.amount_minor)) {
      throw new Error("Monime session amount did not match the local attempt.");
    }

    if (attempt.status === "succeeded" && expectedStatus !== "completed") {
      await admin.from("payment_provider_webhook_events")
        .update({ processing_status: "ignored", processed_at: new Date().toISOString() })
        .eq("id", eventRecordId);
      return NextResponse.json({ received: true, ignored: true });
    }
    const nextStatus = expectedStatus === "completed" ? "succeeded" : expectedStatus;
    let attemptUpdate = admin
      .from("payment_provider_attempts")
      .update({
        status: nextStatus,
        provider_status: session.status,
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", attempt.id);
    // A cancellation/expiry webhook may race with a completed webhook.
    // Never let a late non-success event downgrade a verified success.
    if (expectedStatus !== "completed") {
      attemptUpdate = attemptUpdate.neq("status", "succeeded");
    }
    const { error: updateAttemptError } = await attemptUpdate;
    if (updateAttemptError) throw new Error("Could not update payment attempt status.");

    await admin.from("payment_provider_webhook_events")
      .update({ processing_status: "processed", processed_at: new Date().toISOString() })
      .eq("id", eventRecordId);
    // Deliberately do not alter order status or release any seller/agent funds.
    return NextResponse.json({ received: true, processed: true });
  } catch (error) {
    console.error("Monime webhook processing deferred", error instanceof Error ? error.message : "unknown error");
    await admin.from("payment_provider_webhook_events")
      .update({ processing_status: "failed" })
      .eq("id", eventRecordId);
    return NextResponse.json({ error: "Webhook verification is temporarily incomplete; retry delivery." }, { status: 503 });
  }
}
