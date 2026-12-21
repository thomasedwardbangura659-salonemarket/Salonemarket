import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseCookieOptions, getSupabaseEnv } from "./config";
import { hasAcceptedCurrentPolicies } from "../policy-check";
import { sanitizeNextPath } from "../validation";

const CACHE_HEADERS = ["cache-control", "expires", "pragma"];

function redirectWithCookies(url: URL, response: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);
  CACHE_HEADERS.forEach((name) => {
    const value = response.headers.get(name);
    if (value) redirect.headers.set(name, value);
  });
  response.cookies.getAll().forEach((cookie) => {
    const { name, value, ...options } = cookie;
    redirect.cookies.set(name, value, options);
  });
  return redirect;
}

function rewriteWithCookies(url: URL, response: NextResponse): NextResponse {
  const rewrite = NextResponse.rewrite(url);
  response.cookies.getAll().forEach((cookie) => {
    const { name, value, ...options } = cookie;
    rewrite.cookies.set(name, value, options);
  });
  return rewrite;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const env = getSupabaseEnv();
  if (!env) return response;

  const supabase = createServerClient(env.url, env.key, {
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  // The founder portal is private. Deny here first so every unauthorised
  // visitor receives a real HTTP 404 before any page streaming begins. The
  // page and layout guards repeat the check against the database.
  if (pathname === "/founder" || pathname.startsWith("/founder/")) {
    let isFounder = false;
    if (user) {
      try {
        const { data, error } = await supabase.rpc("is_founder");
        isFounder = !error && data === true;
      } catch {
        isFounder = false;
      }
    }
    if (!isFounder) {
      const url = request.nextUrl.clone();
      url.pathname = "/_founder-not-found";
      url.search = "";
      return rewriteWithCookies(url, response);
    }
  }

  const needsSignIn =
    pathname.startsWith("/account") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/transport/admin" ||
    pathname.startsWith("/transport/admin/");

  if (!user && needsSignIn) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", `${pathname}${search}`);
    return redirectWithCookies(url, response);
  }

  if (user && (pathname === "/login" || pathname === "/register")) {
    const next = sanitizeNextPath(request.nextUrl.searchParams.get("next"));
    return redirectWithCookies(new URL(next, request.nextUrl.origin), response);
  }

  const needsPolicyAcceptance =
    pathname === "/checkout" ||
    pathname === "/sell" ||
    pathname === "/advertisements/new" ||
    pathname.startsWith("/account") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/transport/admin" ||
    pathname.startsWith("/transport/admin/");

  if (user && needsPolicyAcceptance) {
    const check = await hasAcceptedCurrentPolicies(supabase, user.id);
    if (check.backendAvailable && !check.accepted) {
      const url = request.nextUrl.clone();
      url.pathname = "/accept-policies";
      url.search = "";
      url.searchParams.set("next", `${pathname}${search}`);
      return redirectWithCookies(url, response);
    }
  }

  return response;
}
