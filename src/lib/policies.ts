export const TERMS_VERSION = "1.0";
export const PRIVACY_VERSION = "1.0";
export const POLICY_REVISION = "2026-12-18";
export const POLICY_EFFECTIVE_LABEL = "18 December 2026";

export const POLICY_VISITOR_COOKIE = "ctmarket_policy_visitor";
export const POLICY_VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

export const ACCEPT_POLICIES_PATH = "/accept-policies";

const EXACT_EXEMPT_PATHS = new Set([
  ACCEPT_POLICIES_PATH,
  "/terms",
  "/privacy",
  "/about",
  "/contact",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/delivery-agent/login",
  "/delivery-agent/activate",
]);

/**
 * Paths that stay reachable without accepting the policies: the policy
 * documents themselves, the acceptance screen, informational pages and the
 * authentication pages needed to sign in and accept against an account.
 */
export function isPolicyExemptPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (EXACT_EXEMPT_PATHS.has(pathname)) return true;
  if (pathname.startsWith(`${ACCEPT_POLICIES_PATH}/`)) return true;
  if (pathname.startsWith("/auth")) return true;
  return false;
}
