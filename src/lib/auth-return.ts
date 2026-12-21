export type BuyerAuthIntent = "cart" | "favourite";

export function productReturnPath(
  slug: string,
  intent?: BuyerAuthIntent | null
): string {
  const base = `/products/${encodeURIComponent(slug)}`;
  if (!intent) return base;
  return `${base}?intent=${intent}`;
}

export function readBuyerIntent(
  value: string | string[] | undefined
): BuyerAuthIntent | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "cart" || raw === "favourite" ? raw : null;
}

export function loginReturnHref(nextPath: string): string {
  return `/login?next=${encodeURIComponent(nextPath)}`;
}

export function registerReturnHref(nextPath: string): string {
  return `/register?next=${encodeURIComponent(nextPath)}`;
}

export function isProductReturnPath(nextPath: string): boolean {
  return nextPath.startsWith("/products/");
}
