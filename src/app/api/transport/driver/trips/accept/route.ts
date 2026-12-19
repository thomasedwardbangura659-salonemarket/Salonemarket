import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import {
  driverHashFromRequest,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const hash = driverHashFromRequest(request);
  if (!hash) return jsonError("Your driver session has expired. Sign in again.", 401);
  const body = await readJsonObject(request);
  if (!body || !isUuidString(body.trip_id)) {
    return jsonError("Trip not found.", 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { data, error } = await supabase.rpc("transport_driver_accept_trip", {
    p_token_hash: hash,
    p_trip_id: body.trip_id,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "This trip could not be accepted."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
