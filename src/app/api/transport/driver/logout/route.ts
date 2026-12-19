import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  driverHashFromRequest,
  jsonNoStore,
} from "@/lib/transport/server";
import { DRIVER_SESSION_COOKIE } from "@/lib/transport/session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const hash = driverHashFromRequest(request);
  if (hash) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      await supabase.rpc("transport_driver_session_logout", { p_token_hash: hash });
    }
  }
  const response = jsonNoStore({ ok: true });
  response.cookies.set(DRIVER_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
