"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import {
  isMissingColumnError,
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import {
  getLocationDirectory,
  resolveLocationSelection,
} from "@/lib/marketplace";
import type { CheckoutState } from "@/lib/orders";
import { parseOrderItems } from "@/lib/order-items";
import { cleanText } from "@/lib/validation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPhoneLike(value: string): boolean {
  return (
    value.length >= 7 &&
    value.length <= 30 &&
    /^\+?[0-9][0-9\s()-]{6,29}$/.test(value)
  );
}

function checkoutErrorMessage(code: string | undefined, message: string | undefined): string {
  if (
    isMissingRelationError(code) ||
    isMissingFunctionError(code) ||
    isMissingColumnError(code)
  ) {
    return "Checkout is not available right now. Please try again later.";
  }
  if (code === "42501" || code === "PGRST301") {
    return message && message.length > 0 && message.length < 200
      ? message
      : "You do not have permission to place this order.";
  }
  if (code === "22023" || code === "P0002" || code === "23514") {
    return message && message.length > 0 && message.length < 300
      ? message
      : "Some checkout details are invalid. Review your cart and delivery details.";
  }
  return "The order could not be placed right now. Please try again.";
}

function refreshMarketplaceViews() {
  revalidatePath("/");
  revalidatePath("/products");
  revalidatePath("/products/[slug]", "page");
  revalidatePath("/categories");
  revalidatePath("/account");
  revalidatePath("/account/orders");
  revalidatePath("/account/seller/orders");
  revalidatePath("/account/seller/dashboard");
  revalidatePath("/account/seller/inventory");
  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/listings");
}

export async function placeOrderAction(
  _previous: CheckoutState,
  formData: FormData
): Promise<CheckoutState> {
  const { supabase } = await requireUser();

  const fieldErrors: Record<string, string> = {};

  const parsedItems = parseOrderItems(cleanText(formData.get("items")));
  if (!parsedItems.ok) {
    return { status: "error", message: parsedItems.message };
  }

  const contactName = cleanText(formData.get("contactName"));
  const contactPhone = cleanText(formData.get("contactPhone"));
  const district = cleanText(formData.get("district"));
  const locality = cleanText(formData.get("locality"));
  const deliveryAddress = cleanText(formData.get("deliveryAddress"));
  const buyerNote = cleanText(formData.get("buyerNote"));
  const idempotencyKey = cleanText(formData.get("idempotencyKey"));
  const expectedDeliveryFeeText = cleanText(formData.get("expectedDeliveryFee"));
  const expectedDeliveryFee = Number(expectedDeliveryFeeText);

  if (contactName && contactName.length < 2) {
    fieldErrors.contactName = "Enter at least 2 characters for the contact name.";
  } else if (contactName.length > 120) {
    fieldErrors.contactName = "Keep the contact name under 120 characters.";
  }

  if (contactPhone && !isPhoneLike(contactPhone)) {
    fieldErrors.contactPhone =
      "Enter a valid phone number, for example +232 76 123 456.";
  }

  if (deliveryAddress && deliveryAddress.length < 5) {
    fieldErrors.deliveryAddress = "Enter at least 5 characters for the delivery address.";
  } else if (deliveryAddress.length > 300) {
    fieldErrors.deliveryAddress = "Keep the delivery address under 300 characters.";
  }

  if (buyerNote.length > 500) {
    fieldErrors.buyerNote = "Keep the order note under 500 characters.";
  }

  if (!expectedDeliveryFeeText || !Number.isFinite(expectedDeliveryFee) || expectedDeliveryFee < 0 || expectedDeliveryFee > 5000 || Math.round(expectedDeliveryFee * 100) !== expectedDeliveryFee * 100) {
    return { status: "error", message: "The delivery fee quote is missing or invalid. Refresh checkout and review the total." };
  }

  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      status: "error",
      message: "Missing checkout reference. Refresh the page and try again.",
    };
  }

  let districtId: string | null = null;
  let localityId: string | null = null;
  if (district) {
    const directory = await getLocationDirectory();
    const locationMatch = resolveLocationSelection(
      directory,
      district,
      locality,
      { requireLocality: false }
    );
    if (!locationMatch.found) {
      fieldErrors.district = locationMatch.error;
    } else if (
      !locationMatch.location ||
      !locationMatch.location.districtId ||
      (locationMatch.location.locality && !locationMatch.location.localityId)
    ) {
      fieldErrors.district =
        "Delivery locations are not available right now. Please try again later.";
    } else {
      districtId = locationMatch.location.districtId;
      localityId = locationMatch.location.localityId;
    }
  } else if (locality) {
    fieldErrors.district = "Choose a district before choosing a town or community.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors,
    };
  }

  const { data, error } = await supabase.rpc("place_order_with_delivery_fee", {
    p_items: parsedItems.items.map((item) => ({
      listing_id: item.listingId,
      quantity: item.quantity,
    })),
    p_contact_name: contactName,
    p_contact_phone: contactPhone,
    p_district_id: districtId,
    p_locality_id: localityId,
    p_delivery_address: deliveryAddress,
    p_buyer_note: buyerNote || null,
    p_idempotency_key: idempotencyKey,
    p_expected_delivery_fee: expectedDeliveryFee,
  });

  if (error || typeof data !== "string") {
    return {
      status: "error",
      message: checkoutErrorMessage(
        error?.code,
        error?.message ?? undefined
      ),
    };
  }

  refreshMarketplaceViews();
  revalidatePath(`/account/orders/${data}`);

  return {
    status: "success",
    message: `Order ${data.slice(0, 8).toUpperCase()} placed.`,
    orderId: data,
  };
}

export async function cancelOrderAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const orderId = cleanText(formData.get("orderId"));

  if (!UUID_PATTERN.test(orderId)) {
    return { status: "error", message: "Order not found." };
  }

  const { error } = await supabase.rpc("buyer_cancel_order", {
    p_order_id: orderId,
  });

  if (error) {
    const code = error.code;
    if (
      isMissingRelationError(code) ||
      isMissingFunctionError(code) ||
      isMissingColumnError(code)
    ) {
      return {
        status: "error",
        message:
          "Order management is not available right now. Please try again later.",
      };
    }
    if (code === "22023" || code === "P0002") {
      return {
        status: "error",
        message:
          error.message ||
          "This order can no longer be cancelled.",
      };
    }
    return {
      status: "error",
      message: "The order could not be cancelled right now. Please try again.",
    };
  }

  refreshMarketplaceViews();
  revalidatePath(`/account/orders/${orderId}`);

  return { status: "success", message: "Order cancelled." };
}

export async function openOrderDisputeAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const orderId = cleanText(formData.get("orderId"));
  const category = cleanText(formData.get("category"));
  const description = cleanText(formData.get("description"));
  if (!UUID_PATTERN.test(orderId) || description.length < 10 || description.length > 4000) {
    return { status: "error", message: "Provide a valid order and a complaint description of at least 10 characters." };
  }
  const { error } = await supabase.rpc("buyer_open_order_dispute", {
    p_order_id: orderId, p_category: category, p_description: description,
  });
  if (error) return { status: "error", message: error.message || "Could not open the buyer-protection case." };
  revalidatePath("/account/orders");
  revalidatePath(`/account/orders/${orderId}`);
  revalidatePath("/account/seller/orders");
  revalidatePath("/admin/orders");
  return { status: "success", message: "Your buyer-protection complaint has been submitted." };
}

export async function addDisputeMessageAction(
  _previous: FormState,
  formData: FormData
): Promise<FormState> {
  const { supabase } = await requireUser();
  const disputeId = cleanText(formData.get("disputeId"));
  const orderId = cleanText(formData.get("orderId"));
  const message = cleanText(formData.get("message"));
  if (!UUID_PATTERN.test(disputeId) || !UUID_PATTERN.test(orderId) || message.length < 1 || message.length > 4000) {
    return { status: "error", message: "Enter a message of up to 4,000 characters." };
  }
  const { error } = await supabase.rpc("order_dispute_add_message", {
    p_dispute_id: disputeId,
    p_message: message,
  });
  if (error) return { status: "error", message: error.message || "Could not send your dispute message." };
  revalidatePath(`/account/orders/${orderId}`);
  revalidatePath(`/account/seller/orders/${orderId}`);
  revalidatePath(`/admin/orders/${orderId}`);
  return { status: "success", message: "Your message has been added to the case." };
}
