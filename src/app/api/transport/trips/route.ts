import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { isValidCoordinate, toFiniteNumber } from "@/lib/transport/geo";
import {
  asTrimmedString,
  isUuidString,
  jsonError,
  jsonNoStore,
  readJsonObject,
} from "@/lib/transport/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("Sign in to request a trip.", 401);

  const body = await readJsonObject(request);
  if (!body) return jsonError("Trip request could not be read.", 400);

  if (!isUuidString(body.categoryId)) {
    return jsonError("Choose a vehicle category.", 400);
  }

  const stopsInput = Array.isArray(body.stops) ? body.stops : [];
  const stops = [];
  for (let index = 0; index < stopsInput.length; index += 1) {
    const raw = stopsInput[index] as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") {
      return jsonError(`Stop ${index + 1} is invalid.`, 400);
    }
    const latitude = toFiniteNumber(raw.latitude);
    const longitude = toFiniteNumber(raw.longitude);
    if (latitude === null || longitude === null || !isValidCoordinate(latitude, longitude)) {
      return jsonError(`Stop ${index + 1} needs a valid location.`, 400);
    }
    const name = asTrimmedString(raw.name, 160);
    if (!name) return jsonError(`Stop ${index + 1} needs a name.`, 400);
    const description = asTrimmedString(raw.description, 300);
    stops.push({
      name,
      description: description || null,
      latitude,
      longitude,
    });
  }

  const route = body.route;
  if (!route || typeof route !== "object" || Array.isArray(route)) {
    return jsonError("Calculate the road route before requesting the trip.", 400);
  }

  const driverId = isUuidString(body.driverId) ? body.driverId : null;

  const { data, error } = await supabase.rpc("transport_create_trip", {
    p_category_id: body.categoryId,
    p_passenger_name: asTrimmedString(body.passengerName, 120),
    p_passenger_phone: asTrimmedString(body.passengerPhone, 40),
    p_notes: asTrimmedString(body.notes, 500) || null,
    p_stops: stops,
    p_route: route,
    p_driver_id: driverId,
  });
  if (error) {
    return jsonError(
      transportErrorMessage(error, "The trip could not be requested."),
      transportErrorStatus(error)
    );
  }
  return jsonNoStore({ ok: true, ...(data as Record<string, unknown>) });
}
