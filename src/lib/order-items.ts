export type ParsedOrderItem = { listingId: string; quantity: number };

export type ParseOrderItemsResult =
  | { ok: true; items: ParsedOrderItem[] }
  | { ok: false; message: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseOrderItems(raw: string): ParseOrderItemsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      message: "Your cart could not be read. Refresh and try again.",
    };
  }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 50) {
    return {
      ok: false,
      message: "Your cart must contain between 1 and 50 items.",
    };
  }
  const seen = new Set<string>();
  const items: ParsedOrderItem[] = [];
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
