import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendSellerOrderWhatsAppNotification } from "@/lib/whatsapp-cloud";
import { formatWhatsAppMoney } from "@/lib/whatsapp-order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function safeText(value: string | null | undefined): string {
  return value?.trim() || "Not provided";
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Freetown",
  }).format(date);
}

/**
 * Internal batch worker. Protect with CITYMARKET_WHATSAPP_WORKER_SECRET and
 * invoke from the checkout kick or a trusted scheduler. It never accepts an
 * order ID from the caller.
 */
export async function GET(request: Request) {
  const secret = process.env.CITYMARKET_WHATSAPP_WORKER_SECRET?.trim();
  const authorization = request.headers.get("authorization");
  if (!secret || authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Notification worker is not configured." },
      { status: 503 }
    );
  }

  const { data: claimed, error: claimError } = await supabase.rpc(
    "claim_citymarket_seller_whatsapp_notifications",
    { p_limit: 10 }
  );
  if (claimError) {
    return NextResponse.json({ error: "Could not claim notifications." }, { status: 503 });
  }

  let sent = 0;
  let failed = 0;
  let disabled = 0;

  for (const job of (claimed ?? []) as { order_id: string; attempt_count: number }[]) {
    const [orderResult, itemsResult] = await Promise.all([
      supabase.from("orders").select("*").eq("id", job.order_id).maybeSingle(),
      supabase.from("order_items").select("*").eq("order_id", job.order_id).order("id"),
    ]);

    if (orderResult.error || !orderResult.data || itemsResult.error) {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "failed",
        p_error_code: "order_data_unavailable",
      });
      failed += 1;
      continue;
    }

    const order = orderResult.data;
    const [sellerResult, buyerResult, districtResult, localityResult] = await Promise.all([
      supabase.from("seller_profiles").select("contact_phone, whatsapp_order_notifications_opt_in").eq("user_id", order.seller_id).maybeSingle(),
      supabase.from("profiles").select("full_name").eq("id", order.buyer_id).maybeSingle(),
      order.delivery_district_id
        ? supabase.from("districts").select("name").eq("id", order.delivery_district_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      order.delivery_locality_id
        ? supabase.from("localities").select("name").eq("id", order.delivery_locality_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const sellerPhone = sellerResult.data?.contact_phone;
    if (
      !sellerResult.error &&
      sellerResult.data &&
      sellerResult.data.whatsapp_order_notifications_opt_in !== true
    ) {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "skipped",
        p_error_code: "seller_whatsapp_opt_in_missing",
      });
      disabled += 1;
      continue;
    }

    if (sellerResult.error || !sellerPhone) {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "failed",
        p_error_code: "seller_whatsapp_number_missing",
      });
      failed += 1;
      continue;
    }

    const shortId = String(order.id).slice(0, 8).toUpperCase();
    const items = (itemsResult.data ?? []) as {
      title_snapshot: string;
      price_snapshot: number | string;
      quantity: number;
      line_total: number | string;
    }[];
    const lines = [
      "CITYMARKET ORDER ALERT",
      "DO NOT REPLY HERE — Open CITYMarket to manage this order.",
      "",
      `Order #${shortId}`,
      `Buyer: ${safeText(buyerResult.data?.full_name)}`,
      `Current status: ${String(order.status).toUpperCase()}`,
      "",
      "ITEMS",
      ...items.flatMap((item, index) => [
        `${index + 1}. ${item.title_snapshot}`,
        `Price: ${formatWhatsAppMoney(item.price_snapshot)}`,
        `Quantity: ${item.quantity}`,
        `Total: ${formatWhatsAppMoney(item.line_total)}`,
      ]),
      "",
      `Subtotal: ${formatWhatsAppMoney(order.subtotal)}`,
      `Delivery fee: ${formatWhatsAppMoney(order.delivery_fee)}`,
      `Order total: ${formatWhatsAppMoney(order.total)}`,
      "",
      "DELIVERY DETAILS",
      `Contact name: ${safeText(order.contact_name)}`,
      `Contact phone: ${safeText(order.contact_phone)}`,
      `Location: ${[localityResult.data?.name, districtResult.data?.name].filter(Boolean).join(", ") || "Not provided"}`,
      `Delivery address: ${safeText(order.delivery_address)}`,
      ...(order.buyer_note ? [`Buyer note: ${order.buyer_note}`] : []),
      "",
      "ORDER TIMELINE",
      `Pending — ${formatDate(order.created_at)}`,
      "",
      "Update the order status only inside CITYMarket.",
      `Open order: https://ctmarket.vercel.app/account/seller/orders/${order.id}`,
    ];

    const result = await sendSellerOrderWhatsAppNotification({
      sellerPhone,
      orderSummary: lines.join("\n"),
    });

    if (result.status === "sent") {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "sent",
        p_provider_message_id: result.messageId,
        p_error_code: null,
      });
      sent += 1;
    } else if (result.status === "disabled") {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "failed",
        p_error_code: "whatsapp_provider_not_configured",
      });
      disabled += 1;
    } else {
      await supabase.rpc("finish_citymarket_seller_whatsapp_notification", {
        p_order_id: job.order_id,
        p_status: "failed",
        p_error_code: result.reason,
      });
      failed += 1;
    }
  }

  return NextResponse.json({ processed: (claimed ?? []).length, sent, failed, disabled });
}
