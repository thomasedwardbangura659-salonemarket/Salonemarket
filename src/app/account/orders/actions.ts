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
import { cleanText } from "@/lib/validation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ParsedItem = { listingId: string; quantity: number };

function parseItems(
  raw: string
): { ok: true; items: ParsedItem[] } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: "Your cart could not be read. Refresh and try again." };
  }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 50) {
    return { ok: false, message: "Your cart must contain between 1 and 50 items." };
  }
  const seen = new Set<string>();
  const items: ParsedItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") {
      return { ok: false, message: "One or more cart items are invalid." };
    }
    const record = entry as Record<string, unknown>;
    const listingId =
      typeof record.listingId === "string" ? record.listingId : "";
    const quantity =
      typeof record.quantity === "number" ? record.quantity : NaN;
    if (!UUID_PATTERN.test(listingId)) {
      return { ok: false, message: "One or more cart items are invalid." };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      return {
        ok: false,
        message: "Order quantities must be between 1 and 100.",
      };
    }
    if (seen.has(listingId)) {
      return {
        ok: false,
        message: "Each listing can appear only once in an order.",
      };
    }
    seen.add(listingId);
    items.push({ listingId, quantity });
  }
  return { ok: true, items };
}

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
    return "Checkout is not available in this environment yet. The order database migration has not been applied.";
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

  const parsedItems = parseItems(cleanText(formData.get("items")));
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

  if (contactName.length < 2) {
    fieldErrors.contactName = "Enter the name of the person receiving the order.";
  } else if (contactName.length > 120) {
    fieldErrors.contactName = "Keep the contact name under 120 characters.";
  }

  if (!isPhoneLike(contactPhone)) {
    fieldErrors.contactPhone =
      "Enter a valid phone number, for example +232 76 123 456.";
  }

  if (deliveryAddress.length < 5) {
    fieldErrors.deliveryAddress = "Enter the delivery address (at least 5 characters).";
  } else if (deliveryAddress.length > 300) {
    fieldErrors.deliveryAddress = "Keep the delivery address under 300 characters.";
  }

  if (buyerNote.length > 500) {
    fieldErrors.buyerNote = "Keep the order note under 500 characters.";
  }

  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      status: "error",
      message: "Missing checkout reference. Refresh the page and try again.",
    };
  }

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
      "Delivery locations need the location database migration to be applied.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors,
    };
  }

  if (!locationMatch.found || !locationMatch.location) {
    return {
      status: "error",
      message: "Choose a delivery district.",
      fieldErrors: { district: "Choose a delivery district." },
    };
  }

  const districtId = locationMatch.location.districtId as string;
  const localityId = locationMatch.location.localityId;

  const { data, error } = await supabase.rpc("place_order", {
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
          "Order management is not available in this environment yet. The order database migration has not been applied.",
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
