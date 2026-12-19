import type { NextRequest } from "next/server";
import { isValidCoordinate, toFiniteNumber } from "@/lib/transport/geo";
import {
  GeocodingError,
  geocodingProvider,
  reverseGeocodeName,
  searchPlaces,
} from "@/lib/transport/geocoding";
import { jsonError, jsonNoStore } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  const lat = toFiniteNumber(searchParams.get("lat"));
  const lng = toFiniteNumber(searchParams.get("lng"));

  try {
    if (lat !== null && lng !== null && !query) {
      if (!isValidCoordinate(lat, lng)) {
        return jsonError("GPS location is invalid.", 400);
      }
      const name = await reverseGeocodeName(lat, lng);
      return jsonNoStore({ ok: true, name, provider: geocodingProvider() });
    }
    if (query.length < 2) {
      return jsonNoStore({ ok: true, results: [], provider: geocodingProvider() });
    }
    const results = await searchPlaces(query);
    return jsonNoStore({ ok: true, results, provider: geocodingProvider() });
  } catch (error) {
    if (error instanceof GeocodingError) {
      return jsonError(error.message, error.status);
    }
    return jsonError(
      "Place search is unavailable right now. You can still pick the location on the map or enter coordinates.",
      503
    );
  }
}
