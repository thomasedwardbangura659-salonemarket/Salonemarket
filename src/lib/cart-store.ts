export type CartItem = {
  listingId: string;
  slug: string;
  title: string;
  price: number;
  photoUrl: string | null;
  sellerName: string;
  sellerId?: string;
  quantity: number;
  stock: number;
};

export const CART_STORAGE_KEY = "salone-market-cart-v1";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMPTY: CartItem[] = [];

let initialized = false;
let items: CartItem[] = EMPTY;
const listeners = new Set<() => void>();

function sanitizeItem(value: unknown): CartItem | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const listingId = typeof raw.listingId === "string" ? raw.listingId : "";
  const slug = typeof raw.slug === "string" ? raw.slug.slice(0, 160) : "";
  const title = typeof raw.title === "string" ? raw.title.slice(0, 160) : "";
  const sellerName =
    typeof raw.sellerName === "string" ? raw.sellerName.slice(0, 120) : "";
  const sellerId =
    typeof raw.sellerId === "string" && UUID_PATTERN.test(raw.sellerId)
      ? raw.sellerId
      : undefined;
  const price =
    typeof raw.price === "number" && Number.isFinite(raw.price) && raw.price >= 0
      ? Math.round(raw.price * 100) / 100
      : null;
  const stock =
    typeof raw.stock === "number" &&
    Number.isInteger(raw.stock) &&
    raw.stock >= 0 &&
    raw.stock <= 100000
      ? raw.stock
      : 0;
  const quantity =
    typeof raw.quantity === "number" && Number.isInteger(raw.quantity)
      ? raw.quantity
      : 0;
  const photoUrl =
    typeof raw.photoUrl === "string" &&
    (raw.photoUrl.startsWith("/") || raw.photoUrl.startsWith("https://"))
      ? raw.photoUrl.slice(0, 500)
      : null;

  if (!UUID_PATTERN.test(listingId) || !slug || !title || !sellerName) {
    return null;
  }
  if (price === null) return null;
  const cappedStock = Math.min(stock, 100);
  const safeQuantity = Math.min(quantity, cappedStock);
  if (safeQuantity < 1) return null;

  return {
    listingId,
    slug,
    title,
    price,
    photoUrl,
    sellerName,
    ...(sellerId ? { sellerId } : {}),
    quantity: safeQuantity,
    stock: cappedStock,
  };
}

function parseItems(source: string | null): CartItem[] {
  if (!source) return EMPTY;
  try {
    const parsed: unknown = JSON.parse(source);
    if (!Array.isArray(parsed)) return EMPTY;
    const seen = new Set<string>();
    const result: CartItem[] = [];
    for (const entry of parsed.slice(0, 50)) {
      const item = sanitizeItem(entry);
      if (!item || seen.has(item.listingId)) continue;
      seen.add(item.listingId);
      result.push(item);
    }
    return result.length > 0 ? result : EMPTY;
  } catch {
    return EMPTY;
  }
}

function handleStorage(event: StorageEvent) {
  if (event.key !== CART_STORAGE_KEY) return;
  items = parseItems(event.newValue);
  notify();
}

function load() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  try {
    items = parseItems(window.localStorage.getItem(CART_STORAGE_KEY));
  } catch {
    items = EMPTY;
  }
  window.addEventListener("storage", handleStorage);
}

function notify() {
  for (const listener of listeners) listener();
}

function commit(next: CartItem[]) {
  load();
  items = next.length > 0 ? next : EMPTY;
  try {
    if (items.length > 0) {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } else {
      window.localStorage.removeItem(CART_STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable (private mode); the in-memory cart still works.
  }
  notify();
}

export function subscribeCart(listener: () => void): () => void {
  load();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCartSnapshot(): CartItem[] {
  load();
  return items;
}

export function getCartServerSnapshot(): CartItem[] {
  return EMPTY;
}

export type AddToCartResult =
  | { ok: true; quantity: number }
  | { ok: false; reason: "wrong-seller" | "out-of-stock" | "invalid" };

export function addToCart(
  item: Omit<CartItem, "quantity">,
  quantity: number
): AddToCartResult {
  load();
  if (!UUID_PATTERN.test(item.listingId)) {
    return { ok: false, reason: "invalid" };
  }
  const stock = Math.min(Math.max(Math.trunc(item.stock), 0), 100);
  if (stock < 1) return { ok: false, reason: "out-of-stock" };
  const itemSellerId =
    typeof item.sellerId === "string" && UUID_PATTERN.test(item.sellerId)
      ? item.sellerId
      : undefined;
  const existingSellerId = items[0]?.sellerId;
  const sameSeller =
    existingSellerId && itemSellerId
      ? existingSellerId === itemSellerId
      : items[0]?.sellerName === item.sellerName;
  if (items.length > 0 && !sameSeller) {
    return { ok: false, reason: "wrong-seller" };
  }
  const existing = items.find((entry) => entry.listingId === item.listingId);
  const requested = Math.max(1, Math.trunc(quantity) || 1);
  const nextQuantity = Math.min(
    (existing?.quantity ?? 0) + requested,
    stock,
    100
  );
  const nextItem: CartItem = {
    listingId: item.listingId,
    slug: item.slug,
    title: item.title,
    price: item.price,
    photoUrl: item.photoUrl,
    sellerName: item.sellerName,
    ...(itemSellerId
      ? { sellerId: itemSellerId }
      : existing?.sellerId
        ? { sellerId: existing.sellerId }
        : {}),
    quantity: nextQuantity,
    stock,
  };
  if (existing) {
    commit(
      items.map((entry) =>
        entry.listingId === item.listingId ? nextItem : entry
      )
    );
  } else {
    commit([...items, nextItem]);
  }
  return { ok: true, quantity: nextQuantity };
}

export function updateCartQuantity(listingId: string, quantity: number) {
  load();
  if (quantity <= 0) {
    commit(items.filter((entry) => entry.listingId !== listingId));
    return;
  }
  commit(
    items.map((entry) =>
      entry.listingId === listingId
        ? {
            ...entry,
            quantity: Math.min(
              Math.max(Math.trunc(quantity), 1),
              entry.stock,
              100
            ),
          }
        : entry
    )
  );
}

export function removeCartItem(listingId: string) {
  load();
  commit(items.filter((entry) => entry.listingId !== listingId));
}

export function clearCartItems() {
  commit([]);
}
