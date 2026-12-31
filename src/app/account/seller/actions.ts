"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import { isOrderStatus } from "@/lib/orders";
import { cleanText } from "@/lib/validation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function migrationMessage(): string {
  return "This is not available right now. Please try again later.";
}

function sellerRpcMessage(
  code: string | undefined,
  message: string | undefined
): string {
  if (
    isMissingRelationError(code) ||
    isMissingFunctionError(code) ||
    isMissingColumnError(code)
  ) {
    return migrationMessage();
  }
  if (code === "42501" || code === "PGRST301") {
    return message && message.length > 0 && message.length < 200
      ? message
      : "You do not have permission to make this change.";
  }
  if (code === "22023" || code === "P0002" || code === "23514" || code === "23505") {
    return message && message.length > 0 && message.length < 300
      ? message
      : "This change is not valid. Review the details and try again.";
  }
  return "We could not save this change. Please try again.";
}

function revalidateProductViews() {
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/products/[slug]", "page");
  revalidatePath("/categories");
}

export async function sellerSetInventoryAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const listingId = cleanText(formData.get("listingId"));
  const quantityRaw = cleanText(formData.get("quantity"));

  if (!UUID_PATTERN.test(listingId)) {
    return { status: "error", message: "Listing not found." };
  }
  if (!/^\d{1,6}$/.test(quantityRaw)) {
    return {
      status: "error",
      message: "Enter a whole number of items between 0 and 100,000.",
    };
  }
  const quantity = Number.parseInt(quantityRaw, 10);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) {
    return {
      status: "error",
      message: "Enter a stock quantity between 0 and 100,000.",
    };
  }

  const { error } = await supabase.rpc("seller_set_inventory", {
    p_listing_id: listingId,
    p_quantity: quantity,
  });

  if (error) {
    return {
      status: "error",
      message: sellerRpcMessage(error.code, error.message),
    };
  }

  revalidatePath("/account/seller/inventory");
  revalidatePath("/account/seller/dashboard");
  revalidateProductViews();

  return {
    status: "success",
    message: `Stock updated to ${quantity} ${quantity === 1 ? "unit" : "units"}.`,
  };
}

export async function sellerUpdateOrderStatusAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const orderId = cleanText(formData.get("orderId"));
  const status = cleanText(formData.get("status"));
  const note = cleanText(formData.get("note"));

  if (!UUID_PATTERN.test(orderId)) {
    return { status: "error", message: "Order not found." };
  }
  if (!isOrderStatus(status)) {
    return { status: "error", message: "Choose a valid order status." };
  }
  if (note.length > 500) {
    return {
      status: "error",
      message: "Keep the status note under 500 characters.",
      fieldErrors: { note: "Keep the status note under 500 characters." },
    };
  }
  if (status === "cancelled" && note.length < 1) {
    return {
      status: "error",
      message: "Add a short reason when cancelling an order.",
      fieldErrors: { note: "Add a short reason when cancelling an order." },
    };
  }

  const { error } = await supabase.rpc("seller_update_order_status", {
    p_order_id: orderId,
    p_status: status,
    p_note: note || null,
  });

  if (error) {
    return {
      status: "error",
      message: sellerRpcMessage(error.code, error.message),
    };
  }

  revalidatePath("/account/seller/orders");
  revalidatePath(`/account/seller/orders/${orderId}`);
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/account/orders");
  revalidatePath("/account/orders/[id]", "page");
  revalidatePath("/account");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/orders/[id]", "page");
  revalidateProductViews();

  return { status: "success", message: "Order status updated." };
}

export async function sellerRespondOrderDisputeAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const disputeId = cleanText(formData.get("disputeId"));
  const orderId = cleanText(formData.get("orderId"));
  const response = cleanText(formData.get("response"));
  if (!UUID_PATTERN.test(disputeId) || !UUID_PATTERN.test(orderId) || response.length < 10 || response.length > 4000) {
    return { status: "error", message: "Provide a valid dispute and a response of at least 10 characters." };
  }
  const { error } = await supabase.rpc("seller_respond_order_dispute", {
    p_dispute_id: disputeId, p_response: response,
  });
  if (error) return { status: "error", message: error.message || "Could not submit the seller response." };
  revalidatePath(`/account/seller/orders/${orderId}`);
  revalidatePath(`/account/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { status: "success", message: "Your response has been submitted to CITYMarket." };
}
