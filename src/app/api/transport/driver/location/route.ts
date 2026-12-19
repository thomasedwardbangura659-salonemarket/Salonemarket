import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { isValidCoordinate } from "@/lib/transport/geo";
import {
  asIsoTimestampOrNull,
  asNumberOrNull,
  driverHashFromRequest,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const hash = driverHashFromRequest(request);
  if (!hash) return jsonError("Your driver session has expired. Sign in again.", 401);
  const body = await readJsonObject(request);
  if (!body) return jsonError("GPS location is required.", 400);

  const lat = asNumberOrNull(body.latitude);
  const lng = asNumberOrNull(body.longitude);
  if (lat === null || lng === null || !isValidCoordinate(lat, lng)) {
    return jsonError("GPS location is invalid.", 400);
  }
  const sharing = body.sharing === false ? false : true;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { data, error } = await supabase.rpc("transport_driver_publish_location", {
    p_token_hash: hash,
    p_lat: lat,
    p_lng: lng,
    p_accuracy: asNumberOrNull(body.accuracy_m),
    p_heading: asNumberOrNull(body.heading),
    p_speed: asNumberOrNull(body.speed_mps),
    p_recorded_at: asIsoTimestampOrNull(body.recorded_at),
    p_sharing: sharing,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Your location could not be published."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
