import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { driverHashFromRequest, jsonError, jsonNoStore } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const hash = driverHashFromRequest(request);
  if (!hash) return jsonError("Your driver session has expired. Sign in again.", 401);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { data, error } = await supabase.rpc("transport_driver_go_offline", {
    p_token_hash: hash,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "You could not go offline right now."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
