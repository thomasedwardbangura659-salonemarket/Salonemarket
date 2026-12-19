import type { NextRequest } from "next/server";
import { isValidCoordinate, toFiniteNumber } from "@/lib/transport/geo";
import { getTransportSettings } from "@/lib/transport/data";
import { computeRoadRoute, RoutingError } from "@/lib/transport/routing";
import { jsonError, jsonNoStore, readJsonObject } from "@/lib/transport/server";
import type { TripStopInput } from "@/lib/transport/types";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await readJsonObject(request);
  if (!body || !Array.isArray(body.stops)) {
    return jsonError("Add a pickup point and a destination first.", 400);
  }

  const settings = await getTransportSettings();
  const maxStops = 2 + settings.max_intermediate_stops;
  if (body.stops.length < 2) {
    return jsonError("Add a pickup point and a destination first.", 400);
  }
  if (body.stops.length > maxStops) {
    return jsonError(
      `Too many stops. You can add up to ${settings.max_intermediate_stops} intermediate stops.`,
      400
    );
  }

  const stops: TripStopInput[] = [];
  for (let index = 0; index < body.stops.length; index += 1) {
    const raw = body.stops[index] as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") {
      return jsonError(`Stop ${index + 1} is invalid.`, 400);
    }
    const latitude = toFiniteNumber(raw.latitude);
    const longitude = toFiniteNumber(raw.longitude);
    if (latitude === null || longitude === null || !isValidCoordinate(latitude, longitude)) {
      return jsonError(`Stop ${index + 1} needs a valid location.`, 400);
    }
    const name =
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name.trim().slice(0, 160)
        : `Stop ${index + 1}`;
    stops.push({ name, latitude, longitude });
  }

  try {
    const route = await computeRoadRoute(stops);
    return jsonNoStore({ ok: true, route });
  } catch (error) {
    if (error instanceof RoutingError) {
      return jsonError(error.message, error.status);
    }
    return jsonError(
      "Road routing is unavailable right now. Check the routing provider configuration and try again.",
      503
    );
  }
}
