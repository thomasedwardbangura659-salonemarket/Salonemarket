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

const ALLOWED_ACTIONS = new Set([
  "en_route",
  "arrived_pickup",
  "start_trip",
  "arrive_stop",
  "complete_stop",
  "complete_trip",
]);

export async function POST(request: NextRequest) {
  const hash = driverHashFromRequest(request);
  if (!hash) return jsonError("Your driver session has expired. Sign in again.", 401);
  const body = await readJsonObject(request);
  if (!body || !isUuidString(body.trip_id)) {
    return jsonError("Trip not found.", 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  if (!ALLOWED_ACTIONS.has(action)) {
    return jsonError("Unknown trip action.", 400);
  }
  const stopId = isUuidString(body.stop_id) ? body.stop_id : null;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { data, error } = await supabase.rpc("transport_driver_trip_action", {
    p_token_hash: hash,
    p_trip_id: body.trip_id,
    p_action: action,
    p_stop_id: stopId,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "This trip update could not be applied."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
