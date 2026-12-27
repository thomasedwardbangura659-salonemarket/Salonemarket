"use server";

import { getProduct } from "@/data/catalog";
import { requireUser } from "@/lib/auth";
import {
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import { listingPhotoPublicUrl } from "@/lib/listing-photos";
import {
  getLocationDirectory,
  resolveLocationSelection,
} from "@/lib/marketplace";
import { parseOrderItems } from "@/lib/order-items";
import { normalizePhoneToE164 } from "@/lib/transport/phone";
import { cleanText } from "@/lib/validation";
import {
  buildWhatsAppOrderPreview,
  type WhatsAppOrderPreview,
} from "@/lib/whatsapp-order";

export type WhatsAppOrderPrepResult =
  | { status: "ready"; preview: WhatsAppOrderPreview }
  | { status: "error"; message: string };

type ListingRow = {
  id: string;
  title: string;
  slug: string;
  price: number | string;
  seller_id: string;
};

type ContactRow = {
  listing_id: string;
  seller_id: string;
  store_name: string;
  contact_phone: string | null;
};

function textValue(value: FormDataEntryValue | null, maxLength: number): string {
  return cleanText(value).slice(0, maxLength);
}

export async function prepareWhatsAppOrderAction(
  formData: FormData
): Promise<WhatsAppOrderPrepResult> {
  const { supabase, user } = await requireUser();

  const parsed = parseOrderItems(cleanText(formData.get("items")));
  if (!parsed.ok) {
    return { status: "error", message: parsed.message };
  }

  const contactName = textValue(formData.get("contactName"), 120);
  const district = textValue(formData.get("district"), 80);
  const locality = textValue(formData.get("locality"), 80);
  const deliveryAddress = textValue(formData.get("deliveryAddress"), 300);
  const buyerNote = textValue(formData.get("buyerNote"), 500);
  const listingIds = parsed.items.map((item) => item.listingId);

  const [listingsResult, contactsResult, photosResult, profileResult, directory] =
    await Promise.all([
      supabase
        .from("listings")
        .select("id, slug, title, price, seller_id")
        .in("id", listingIds),
      Promise.all(
        listingIds.map((listingId) =>
          supabase.rpc("listing_whatsapp_contact", {
            p_listing_id: listingId,
          })
        )
      ),
      supabase
        .from("listing_photos")
        .select("listing_id, storage_path, sort_order")
        .in("listing_id", listingIds)
        .order("sort_order", { ascending: true }),
      supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle(),
      getLocationDirectory(),
    ]);

  for (const contactResult of contactsResult) {
    if (contactResult.error) {
      if (
        isMissingFunctionError(contactResult.error.code) ||
        isMissingRelationError(contactResult.error.code)
      ) {
        return {
          status: "error",
          message:
            "WhatsApp ordering is not available right now. Please try again later.",
        };
      }
      if (
        contactResult.error.code === "42501" ||
        contactResult.error.code === "PGRST301"
      ) {
        return {
          status: "error",
          message: "You do not have permission to contact this seller.",
        };
      }
      if (contactResult.error.code === "54000") {
        return {
          status: "error",
          message:
            "You have requested seller contact details too many times. Please wait a few minutes and try again.",
        };
      }
      return {
        status: "error",
        message:
          "We could not prepare your WhatsApp order right now. Please try again.",
      };
    }
  }

  if (listingsResult.error) {
    if (
      isMissingRelationError(listingsResult.error.code) ||
      isMissingFunctionError(listingsResult.error.code)
    ) {
      return {
        status: "error",
        message:
          "WhatsApp ordering is not available right now. Please try again later.",
      };
    }
    return {
      status: "error",
      message:
        "We could not prepare your WhatsApp order right now. Please try again.",
    };
  }

  const listings = (listingsResult.data ?? []) as ListingRow[];
  const listingById = new Map(listings.map((row) => [row.id, row]));

  const resolved: {
    listingId: string;
    title: string;
    slug: string;
    price: number;
    sellerId: string;
    storeName: string;
    contactPhone: string | null;
  }[] = [];

  for (let index = 0; index < parsed.items.length; index += 1) {
    const item = parsed.items[index];
    const listing = listingById.get(item.listingId);
    if (!listing) {
      return {
        status: "error",
        message:
          "One or more products in your cart are no longer available. Review your cart and try again.",
      };
    }
    const contactRows = (contactsResult[index]?.data ?? []) as ContactRow[];
    const contact = contactRows[0];
    if (!contact) {
      return {
        status: "error",
        message:
          "One or more products in your cart are not available for WhatsApp ordering right now. Review your cart or use the normal checkout instead.",
      };
    }
    const price = Number(listing.price);
    if (!Number.isFinite(price) || price < 0) {
      return {
        status: "error",
        message:
          "One or more products in your cart have an invalid price. Please try again later.",
      };
    }
    resolved.push({
      listingId: listing.id,
      title: listing.title,
      slug: listing.slug,
      price: Math.round(price * 100) / 100,
      sellerId: contact.seller_id || listing.seller_id,
      storeName: contact.store_name || "this seller",
      contactPhone: contact.contact_phone,
    });
  }

  const sellerIds = new Set(resolved.map((item) => item.sellerId));
  if (sellerIds.size !== 1) {
    return {
      status: "error",
      message:
        "Products from different sellers cannot be combined in one WhatsApp order. Complete or clear your current selection before adding products from another seller.",
    };
  }

  const sellerId = resolved[0].sellerId;
  const sellerName = resolved[0].storeName;
  const rawPhone = (resolved[0].contactPhone ?? "").trim();

  if (!rawPhone) {
    return {
      status: "error",
      message: `${sellerName} has not added a WhatsApp contact number yet. Please ask the seller to update their contact details in their seller profile, or use the normal checkout instead.`,
    };
  }

  const sellerPhone = normalizePhoneToE164(rawPhone);
  if (!sellerPhone) {
    return {
      status: "error",
      message: `${sellerName}'s contact number is not a valid phone number for WhatsApp. Please ask the seller to update their contact details in their seller profile.`,
    };
  }

  if (photosResult.error) {
    return {
      status: "error",
      message: "We could not retrieve the product photos for your WhatsApp order. Please try again.",
    };
  }

  const photosByListing = new Map<string, string[]>();
  {
    const photoRows = (photosResult.data ?? []) as {
      listing_id: string;
      storage_path: string;
    }[];
    for (const row of photoRows) {
      const publicUrl = listingPhotoPublicUrl(row.storage_path);
      if (!publicUrl) continue;
      const list = photosByListing.get(row.listing_id) ?? [];
      list.push(publicUrl);
      photosByListing.set(row.listing_id, list);
    }
  }

  const quantityById = new Map(
    parsed.items.map((item) => [item.listingId, item.quantity])
  );

  const missingPhoto = resolved.find((item) => (photosByListing.get(item.listingId) ?? []).length === 0);
  if (missingPhoto) {
    return {
      status: "error",
      message: `A public product photo is not available for "${missingPhoto.title}". Please update the listing photo before sending this WhatsApp order.`,
    };
  }

  const items = resolved.map((item) => ({
    listingId: item.listingId,
    title: item.title,
    quantity: quantityById.get(item.listingId) ?? 1,
    unitPrice: item.price,
    imageUrls: photosByListing.get(item.listingId) ?? [],
    productUrl: `https://ctmarket.vercel.app/products/${getProduct(item.slug) ? `listing-${item.slug}` : item.slug}`,
  }));

  const profile = (profileResult.data ?? null) as {
    full_name?: string | null;
  } | null;
  const profileName =
    typeof profile?.full_name === "string" ? profile.full_name : "";
  const customerName = contactName || profileName.trim() || null;

  let deliveryLocation: string | null = null;
  if (district) {
    const match = resolveLocationSelection(directory, district, locality, {
      requireLocality: false,
    });
    if (match.found && match.location) {
      deliveryLocation = match.location.locality
        ? `${match.location.locality.name}, ${match.location.district.name}`
        : match.location.district.name;
    }
  }

  const instructionParts: string[] = [];
  if (deliveryAddress) instructionParts.push(deliveryAddress);
  if (buyerNote) instructionParts.push(`Note: ${buyerNote}`);
  const deliveryInstructions =
    instructionParts.length > 0 ? instructionParts.join(" — ") : null;

  const preview = buildWhatsAppOrderPreview({
    sellerId,
    sellerName,
    sellerPhone,
    items,
    customerName,
    deliveryLocation,
    deliveryInstructions,
  });

  return { status: "ready", preview };
}
