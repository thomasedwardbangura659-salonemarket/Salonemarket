import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hashSessionToken } from "@/lib/seller-delivery-agents/security";

export const runtime = "nodejs";
const COOKIE = "citymarket_delivery_agent_session";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE)?.value;
  if (token) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      await admin.from("seller_delivery_agent_sessions")
        .update({ revoked_at: new Date().toISOString() })
        .eq("token_hash", hashSessionToken(token)).is("revoked_at", null);
    }
  }
  const response = NextResponse.json({ signedOut: true });
  response.cookies.set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
