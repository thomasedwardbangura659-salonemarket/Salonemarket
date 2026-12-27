import {
  buildWhatsAppLink,
  formatPhoneForDisplay,
} from "@/lib/transport/phone";

export const WHATSAPP_CURRENCY_CODE = "SLE";
export const WHATSAPP_CURRENCY_LABEL = "SLE (Sierra Leonean New Leone)";

export const WHATSAPP_ORDER_INTRO =
  "Hello, I found your products on CTMarket and would like to place an order.";
export const WHATSAPP_ORDER_CLOSING =
  "Please confirm product availability, delivery arrangements and the final amount payable.";
export const WHATSAPP_ORDER_THANKS = "Thank you for using CTMarket.";

export function formatWhatsAppMoney(value: number | string): string {
  const amount = typeof value === "number" ? value : Number(value);
  const safe = Number.isFinite(amount) ? Math.max(amount, 0) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const hasFraction = Math.abs(rounded - Math.round(rounded)) > 0.000001;
  const formatted = rounded.toLocaleString("en-US", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${WHATSAPP_CURRENCY_CODE} ${formatted}`;
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::"
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host)) return true;
  if (host.includes(":") && /^(fc|fd|fe80|ff)/.test(host)) return true;
  return false;
}

/**
 * Only publicly reachable HTTPS image URLs may be placed in a WhatsApp
 * message. Local development hosts, private networks and non-HTTPS URLs are
 * rejected so a chat never receives a link that only works on this machine.
 */
export function isPubliclyShareableImageUrl(
  url: string | null | undefined
): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (!parsed.hostname) return false;
  if (isPrivateHostname(parsed.hostname)) return false;
  return true;
}

export type WhatsAppOrderItemInput = {
  title: string;
  quantity: number;
  unitPrice: number;
  imageUrl?: string | null;
  imageUrls?: string[];
  productUrl?: string | null;
};

export type WhatsAppOrderMessageInput = {
  items: WhatsAppOrderItemInput[];
  customerName?: string | null;
  deliveryLocation?: string | null;
  deliveryInstructions?: string | null;
};

export function buildWhatsAppOrderMessage(
  input: WhatsAppOrderMessageInput
): string {
  const lines: string[] = [WHATSAPP_ORDER_INTRO, "", "ORDER DETAILS", ""];

  let total = 0;
  input.items.forEach((item, index) => {
    const quantity = Math.max(1, Math.trunc(item.quantity));
    const unitPrice = Math.round(item.unitPrice * 100) / 100;
    const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
    total += lineTotal;
    lines.push(`${index + 1}. Product: ${item.title}`);
    lines.push(`Quantity: ${quantity}`);
    lines.push(`Price: ${formatWhatsAppMoney(unitPrice)} each`);
    lines.push(`Item total: ${formatWhatsAppMoney(lineTotal)}`);
    const productUrl = item.productUrl?.trim();
    if (productUrl) lines.push(`Product page: ${productUrl}`);
    const imageUrls = [
      ...(item.imageUrls ?? []),
      ...(item.imageUrl ? [item.imageUrl] : []),
    ].filter(
      (url, imageIndex, all) =>
        isPubliclyShareableImageUrl(url) && all.indexOf(url) === imageIndex
    );
    imageUrls.forEach((url, imageIndex) => {
      lines.push(`Product image${imageUrls.length > 1 ? ` ${imageIndex + 1}` : ""}: ${url.trim()}`);
    });
    lines.push("");
  });

  total = Math.round(total * 100) / 100;
  lines.push(`Total: ${formatWhatsAppMoney(total)}`);
  lines.push(`Currency: ${WHATSAPP_CURRENCY_LABEL}`);

  const customerName = input.customerName?.trim();
  if (customerName) lines.push(`Customer: ${customerName}`);
  const deliveryLocation = input.deliveryLocation?.trim();
  if (deliveryLocation) lines.push(`Delivery location: ${deliveryLocation}`);
  const deliveryInstructions = input.deliveryInstructions?.trim();
  if (deliveryInstructions) {
    lines.push(`Delivery instructions: ${deliveryInstructions}`);
  }

  lines.push("");
  lines.push(WHATSAPP_ORDER_CLOSING);
  lines.push("");
  lines.push(WHATSAPP_ORDER_THANKS);

  return lines.join("\n");
}

export type WhatsAppContactPreview = {
  sellerId: string;
  sellerName: string;
  sellerPhone: string;
  sellerPhoneDisplay: string;
  message: string;
  whatsappUrl: string;
  product?: {
    title: string;
    quantity: number;
    unitPrice: number;
    total: number;
    productUrl: string;
    imageUrl: string | null;
  };
};

export function buildWhatsAppContactPreview(input: {
  sellerId: string;
  sellerName: string;
  sellerPhone: string;
  message: string;
  product?: WhatsAppContactPreview["product"];
}): WhatsAppContactPreview {
  return {
    sellerId: input.sellerId,
    sellerName: input.sellerName,
    sellerPhone: input.sellerPhone,
    sellerPhoneDisplay: formatPhoneForDisplay(input.sellerPhone),
    message: input.message,
    whatsappUrl: buildWhatsAppLink(input.sellerPhone, input.message),
    ...(input.product ? { product: input.product } : {}),
  };
}

export function buildWhatsAppProductEnquiryMessage(input: {
  title: string;
  price?: number | null;
  quantity: number;
  productUrl: string;
  imageUrl?: string | null;
}): string {
  const title = input.title.trim();
  const quantity = Math.min(Math.max(Math.trunc(input.quantity), 1), 100);
  const lines = [
    `Hello, I found ${title} on CITYMarket and would like to ask about it.`,
    `Product: ${title}`,
    `Quantity: ${quantity}`,
  ];
  const price =
    typeof input.price === "number" &&
    Number.isFinite(input.price) &&
    input.price >= 0
      ? Math.round(input.price * 100) / 100
      : null;
  if (price !== null) {
    lines.push(`Listed price: ${formatWhatsAppMoney(price)} each`);
    lines.push(`Total: ${formatWhatsAppMoney(price * quantity)}`);
    lines.push(`Currency: ${WHATSAPP_CURRENCY_LABEL}`);
  }
  lines.push(`Product page: ${input.productUrl}`);
  const imageUrl = input.imageUrl?.trim();
  if (isPubliclyShareableImageUrl(imageUrl)) {
    lines.push(`Product image: ${imageUrl}`);
  }
  lines.push("Is this product still available?");
  return lines.join("\n");
}

export function buildWhatsAppOrderContactMessage(input: {
  orderShortId: string;
  items: { title: string; quantity: number }[];
  total?: number | null;
  buyerName?: string | null;
}): string {
  const itemSummary = input.items
    .map((item) => {
      const quantity = Math.max(1, Math.trunc(item.quantity));
      return quantity > 1 ? `${item.title} × ${quantity}` : item.title;
    })
    .join(", ");
  const lines = [
    `Hello, I am contacting you about my CITYMarket order #${input.orderShortId}${
      itemSummary ? ` for ${itemSummary}` : ""
    }.`,
  ];
  if (
    typeof input.total === "number" &&
    Number.isFinite(input.total) &&
    input.total >= 0
  ) {
    lines.push(`Order total: ${formatWhatsAppMoney(input.total)}`);
  }
  const buyerName = input.buyerName?.trim();
  if (buyerName) lines.push(`Buyer: ${buyerName}`);
  lines.push("Could you please confirm the status of this order?");
  return lines.join("\n");
}

export type WhatsAppOrderPreviewItem = {
  listingId: string;
  title: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  imageUrl: string | null;
  productUrl: string | null;
};

export type WhatsAppOrderPreview = {
  sellerId: string;
  sellerName: string;
  sellerPhone: string;
  sellerPhoneDisplay: string;
  items: WhatsAppOrderPreviewItem[];
  total: number;
  currency: typeof WHATSAPP_CURRENCY_CODE;
  customerName: string | null;
  deliveryLocation: string | null;
  deliveryInstructions: string | null;
  message: string;
  whatsappUrl: string;
  imageUrls: string[];
};

export type WhatsAppOrderPreviewInput = {
  sellerId: string;
  sellerName: string;
  sellerPhone: string;
  items: {
    listingId: string;
    title: string;
    quantity: number;
    unitPrice: number;
    imageUrls?: string[];
    productUrl?: string | null;
  }[];
  customerName?: string | null;
  deliveryLocation?: string | null;
  deliveryInstructions?: string | null;
};

/**
 * Assembles the customer-facing confirmation preview and the wa.me link.
 * It only reads data; nothing is written to the database and no order is
 * created by opening WhatsApp.
 */
export function buildWhatsAppOrderPreview(
  input: WhatsAppOrderPreviewInput
): WhatsAppOrderPreview {
  const previewItems: WhatsAppOrderPreviewItem[] = [];
  const sharedImageUrls: string[] = [];

  for (const item of input.items) {
    const quantity = Math.max(1, Math.trunc(item.quantity));
    const unitPrice = Math.round(item.unitPrice * 100) / 100;
    const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
    const publicImages = (item.imageUrls ?? []).filter(
      (url, index, all) =>
        isPubliclyShareableImageUrl(url) && all.indexOf(url) === index
    );
    const imageUrl = publicImages[0] ?? null;
    sharedImageUrls.push(...publicImages);
    previewItems.push({
      listingId: item.listingId,
      title: item.title,
      quantity,
      unitPrice,
      lineTotal,
      imageUrl,
      productUrl: item.productUrl?.trim() || null,
    });
  }

  const total =
    Math.round(
      previewItems.reduce((sum, item) => sum + item.lineTotal, 0) * 100
    ) / 100;

  const customerName = input.customerName?.trim() || null;
  const deliveryLocation = input.deliveryLocation?.trim() || null;
  const deliveryInstructions = input.deliveryInstructions?.trim() || null;

  const message = buildWhatsAppOrderMessage({
    items: previewItems.map((item) => ({
      title: item.title,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      imageUrl: item.imageUrl,
      imageUrls: (input.items.find((source) => source.listingId === item.listingId)?.imageUrls ?? []),
      productUrl: item.productUrl,
    })),
    customerName,
    deliveryLocation,
    deliveryInstructions,
  });

  return {
    sellerId: input.sellerId,
    sellerName: input.sellerName,
    sellerPhone: input.sellerPhone,
    sellerPhoneDisplay: formatPhoneForDisplay(input.sellerPhone),
    items: previewItems,
    total,
    currency: WHATSAPP_CURRENCY_CODE,
    customerName,
    deliveryLocation,
    deliveryInstructions,
    message,
    whatsappUrl: buildWhatsAppLink(input.sellerPhone, message),
    imageUrls: sharedImageUrls.slice(0, 6),
  };
}
