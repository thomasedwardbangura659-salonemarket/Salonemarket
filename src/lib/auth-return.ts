import { sanitizeNextPath } from "@/lib/validation";

export type BuyerAuthIntent = "cart" | "buy" | "favourite" | "whatsapp";
export type AuthLinkErrorKind = "callback" | "confirmation" | "expired";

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
  return raw === "cart" ||
    raw === "buy" ||
    raw === "favourite" ||
    raw === "whatsapp"
    ? raw
    : null;
}

export function loginReturnHref(nextPath: string): string {
  return `/login?next=${encodeURIComponent(sanitizeNextPath(nextPath))}`;
}

export function registerReturnHref(nextPath: string): string {
  return `/register?next=${encodeURIComponent(sanitizeNextPath(nextPath))}`;
}

export function authEmailRedirectUrl(
  origin: string,
  nextPath: string
): string {
  const safeNext = sanitizeNextPath(nextPath);
  return `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
}

export function authLoginErrorHref(
  error: AuthLinkErrorKind,
  nextPath: string
): string {
  const safeNext = sanitizeNextPath(nextPath);
  return `/login?error=${error}&next=${encodeURIComponent(safeNext)}`;
}

export function authFailureHref(
  error: AuthLinkErrorKind,
  nextPath: string
): string {
  const safeNext = sanitizeNextPath(nextPath);
  if (safeNext === "/reset-password") return "/reset-password";
  return authLoginErrorHref(error, safeNext);
}

export function isProductReturnPath(nextPath: string): boolean {
  if (!nextPath.startsWith("/products/")) return false;
  const slug = nextPath.slice("/products/".length).split(/[?#]/, 1)[0];
  if (!slug) return false;
  if (slug === "." || slug === ".." || slug.includes("..") || slug.includes("\\")) {
    return false;
  }
  return true;
}
