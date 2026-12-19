import type { NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidCoordinate, toFiniteNumber } from "@/lib/transport/geo";
import { transportErrorMessage, transportErrorStatus } from "@/lib/transport/errors";
import { jsonError, jsonNoStore } from "@/lib/transport/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonError("Transport is not configured in this environment.", 503);

  const { searchParams } = new URL(request.url);
  const lat = toFiniteNumber(searchParams.get("lat"));
  const lng = toFiniteNumber(searchParams.get("lng"));
  const radius = toFiniteNumber(searchParams.get("radius"));
  const district = (searchParams.get("district") ?? "").trim();
  const limit = toFiniteNumber(searchParams.get("limit"));
  const categories = (searchParams.get("categories") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const hasPoint = lat !== null && lng !== null;
  if (hasPoint && !isValidCoordinate(lat, lng)) {
    return jsonError("GPS location is invalid.", 400);
  }
  if (!hasPoint && !district) {
    return jsonNoStore({
      ok: true,
      drivers: [],
      has_point: false,
      needs_location: true,
      generated_at: new Date().toISOString(),
    });
  }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const { data, error } = await supabase.rpc("transport_find_nearby_drivers", {
    p_lat: hasPoint ? lat : null,
    p_lng: hasPoint ? lng : null,
    p_radius_m: radius !== null ? Math.max(200, Math.round(radius)) : null,
    p_category_slugs: categories.length ? categories : null,
    p_district_id: uuidPattern.test(district) ? district : null,
    p_limit: limit !== null ? Math.round(limit) : 50,
  });

  if (error) {
    return jsonError(
      transportErrorMessage(error, "Drivers could not be loaded right now."),
      transportErrorStatus(error)
    );
  }

  return jsonNoStore({
    ok: true,
    drivers: Array.isArray(data) ? data : [],
    has_point: hasPoint,
    generated_at: new Date().toISOString(),
  });
}
