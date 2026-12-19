import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
  driverHashFromRequest,
  jsonError,
  jsonNoStore,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const hash = driverHashFromRequest(request);
  const { data, error } = await supabase.rpc("transport_driver_dashboard", {
    p_token_hash: hash,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Your driver dashboard could not be loaded."),
      transportErrorStatus(error)
    );
  }
  if (!data || (data as { authenticated?: boolean }).authenticated !== true) {
    const response = jsonNoStore({ authenticated: false, server_time: new Date().toISOString() });
    if (hash) {
      // The stored session was revoked or expired; clear the stale cookie.
      response.cookies.set("ctm_driver_session", "", {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 0,
      });
    }
    return response;
  }
  return jsonNoStore(data);
}
