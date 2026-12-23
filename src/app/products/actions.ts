"use server";

import { requireUser } from "@/lib/auth";
import { productReturnPath } from "@/lib/auth-return";
import {
  isMissingFunctionError,
  isMissingRelationError,
} from "@/lib/db-errors";
import { listingPhotoPublicUrl } from "@/lib/listing-photos";
import { normalizePhoneToE164 } from "@/lib/transport/phone";
import { cleanText, isUuid } from "@/lib/validation";
import {
  buildWhatsAppContactPreview,
  buildWhatsAppProductEnquiryMessage,
  isPubliclyShareableImageUrl,
  type WhatsAppContactPreview,
} from "@/lib/whatsapp-order";

export type ProductWhatsAppContactResult =
  | { status: "ready"; preview: WhatsAppContactPreview }
  | { status: "error"; message: string };

type ListingRow = {
  id: string;
  title: string;
  slug: string;
  price: number | string;
  seller_id: string | null;
};

type ContactRow = {
  listing_id: string;
  seller_id: string;
  store_name: string;
  contact_phone: string | null;
};

function contactErrorMessage(code: string | undefined): string {
  if (isMissingFunctionError(code) || isMissingRelationError(code)) {
    return "WhatsApp contact is not available right now. Please try again later.";
  }
  if (code === "42501" || code === "PGRST301") {
    return "You do not have permission to contact this seller.";
  }
  if (code === "54000") {
    return "You have requested seller contact details too many times. Please wait a few minutes and try again.";
  }
  return "We could not prepare your WhatsApp message right now. Please try again.";
}

export async function prepareProductWhatsAppContactAction(
  formData: FormData
): Promise<ProductWhatsAppContactResult> {
  const listingId = cleanText(formData.get("listingId"));
  const slug = cleanText(formData.get("slug")).slice(0, 200);
  const rawQuantity = Number.parseInt(cleanText(formData.get("quantity")), 10);
  const quantity = Number.isFinite(rawQuantity)
    ? Math.min(Math.max(rawQuantity, 1), 100)
    : 1;

  if (!isUuid(listingId)) {
    return {
      status: "error",
      message: "This product is not available for WhatsApp contact right now.",
    };
  }

  const { supabase } = await requireUser(
    slug ? productReturnPath(slug, "whatsapp") : "/account"
  );

  const listingResult = await supabase
    .from("listings")
    .select("id, title, slug, price, seller_id")
    .eq("id", listingId)
    .maybeSingle();

  if (listingResult.error) {
    if (
      isMissingFunctionError(listingResult.error.code) ||
      isMissingRelationError(listingResult.error.code)
    ) {
      return {
        status: "error",
        message:
          "WhatsApp contact is not available right now. Please try again later.",
      };
    }
    return {
      status: "error",
      message:
        "We could not prepare your WhatsApp message right now. Please try again.",
    };
  }

  const listing = (listingResult.data ?? null) as ListingRow | null;
  if (!listing) {
    return {
      status: "error",
      message:
        "This product is no longer available. It may have been removed or unpublished.",
    };
  }

  const contactResult = await supabase.rpc("listing_whatsapp_contact", {
    p_listing_id: listingId,
  });

  if (contactResult.error) {
    return {
      status: "error",
      message: contactErrorMessage(contactResult.error.code),
    };
  }

  const rawContact = contactResult.data;
  const rows = (Array.isArray(rawContact)
    ? rawContact
    : rawContact
      ? [rawContact]
      : []) as ContactRow[];
  const contact = rows[0];

  if (!contact) {
    return {
      status: "error",
      message:
        "WhatsApp contact is not available for this product right now. You can still add it to your cart and order through CITYMarket checkout.",
    };
  }

  if (!listing.seller_id || contact.seller_id !== listing.seller_id) {
    return {
      status: "error",
      message:
        "We could not verify the seller for this product. Please use CITYMarket checkout instead.",
    };
  }

  const sellerName = contact.store_name?.trim() || "this seller";
  const rawPhone = (contact.contact_phone ?? "").trim();

  if (!rawPhone) {
    return {
      status: "error",
      message: `${sellerName} has not added a WhatsApp contact number yet. You can still add this product to your cart and place an order through CITYMarket - the seller will receive your order and contact details.`,
    };
  }

  const sellerPhone = normalizePhoneToE164(rawPhone);
  if (!sellerPhone) {
    return {
      status: "error",
      message: `${sellerName}'s contact number is not valid for WhatsApp. You can still add this product to your cart and place an order through CITYMarket - the seller will receive your order and contact details.`,
    };
  }

  const price = Number(listing.price);
  if (!Number.isFinite(price) || price < 0 || !listing.slug) {
    return {
      status: "error",
      message:
        "We could not verify this product's current details. Please refresh the page and try again.",
    };
  }
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://ctmarket.vercel.app";
  const productUrl = new URL(
    `/products/${encodeURIComponent(listing.slug)}`,
    siteUrl
  ).toString();
  const photosResult = await supabase
    .from("listing_photos")
    .select("storage_path")
    .eq("listing_id", listingId)
    .order("sort_order", { ascending: true })
    .limit(1);
  if (photosResult.error && !isMissingRelationError(photosResult.error.code)) {
    return {
      status: "error",
      message:
        "We could not prepare the product image link right now. Please try again.",
    };
  }
  const imagePath = photosResult.data?.[0]?.storage_path;
  const publicImageUrl = imagePath
    ? listingPhotoPublicUrl(imagePath)
    : null;
  const imageUrl = isPubliclyShareableImageUrl(publicImageUrl)
    ? publicImageUrl
    : null;
  const message = buildWhatsAppProductEnquiryMessage({
    title: listing.title,
    price,
    quantity,
    productUrl,
    imageUrl,
  });

  return {
    status: "ready",
    preview: buildWhatsAppContactPreview({
      sellerId: contact.seller_id,
      sellerName,
      sellerPhone,
      message,
      product: {
        title: listing.title,
        quantity,
        unitPrice: price,
        total: Math.round(price * quantity * 100) / 100,
        productUrl,
        imageUrl,
      },
    }),
  };
}
