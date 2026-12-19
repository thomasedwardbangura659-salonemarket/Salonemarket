import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { isValidCoordinate } from "@/lib/transport/geo";
import {
  asIsoTimestampOrNull,
  asNumberOrNull,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isUuidString(id)) return jsonError("Trip not found.", 404);

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Sign in to share your location.", 401);

  const body = await readJsonObject(request);
  if (!body) return jsonError("GPS location is required.", 400);
  const lat = asNumberOrNull(body.latitude);
  const lng = asNumberOrNull(body.longitude);
  if (lat === null || lng === null || !isValidCoordinate(lat, lng)) {
    return jsonError("GPS location is invalid.", 400);
  }

  const { data, error } = await supabase.rpc("transport_passenger_share_location", {
    p_trip_id: id,
    p_lat: lat,
    p_lng: lng,
    p_accuracy: asNumberOrNull(body.accuracy_m),
    p_recorded_at: asIsoTimestampOrNull(body.recorded_at),
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "Your location could not be shared."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore(data);
}
