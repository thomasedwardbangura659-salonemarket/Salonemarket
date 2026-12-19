import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeNextPath, resolveSiteOrigin } from "@/lib/validation";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = resolveSiteOrigin(request.url);
  const code = searchParams.get("code");
  const next = sanitizeNextPath(searchParams.get("next"));

  if (searchParams.get("error")) {
    return NextResponse.redirect(`${origin}/login?error=callback`);
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=callback`);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${origin}/login?setup=1`);
  }

  const { data: sessionData, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(`${origin}/login?error=callback`);
  }

  let destination = next;
  if (next === "/account" && sessionData.user) {
    try {
      const { data: sellerProfile } = await supabase
        .from("seller_profiles")
        .select("user_id")
        .eq("user_id", sessionData.user.id)
        .maybeSingle();
      if (sellerProfile) destination = "/account/my-listings/new";
    } catch {
      // Fall back to the normal account page if the seller check fails.
    }
  }

  return NextResponse.redirect(`${origin}${destination}`);
}
