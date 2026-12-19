import { isValidCoordinate } from "./geo";
import type { ComputedRoute, RouteLeg, TripStopInput } from "./types";

const ROUTING_TIMEOUT_MS = 12000;

export class RoutingError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "RoutingError";
    this.status = status;
  }
}

type GoogleLatLng = { latitude: number; longitude: number };

function decodePolyline(encoded: string): [number, number][] {
  const coordinates: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coordinates.push([lng / 1e5, lat / 1e5]);
  }
  return coordinates;
}

function parseDurationSeconds(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const match = /^([0-9]+(?:\.[0-9]+)?)s$/.exec(value.trim());
    if (match) return Number(match[1]);
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }
  return null;
}

function validateRoute(route: ComputedRoute, stopCount: number): ComputedRoute {
  if (
    !Number.isFinite(route.distance_m) ||
    route.distance_m <= 0 ||
    !Number.isFinite(route.duration_s) ||
    route.duration_s <= 0
  ) {
    throw new RoutingError("The routing provider returned no usable road route.", 502);
  }
  if (!Array.isArray(route.geometry.coordinates) || route.geometry.coordinates.length < 2) {
    throw new RoutingError("The routing provider returned no road geometry.", 502);
  }
  for (const coord of route.geometry.coordinates) {
    if (!Array.isArray(coord) || !isValidCoordinate(coord[1], coord[0])) {
      throw new RoutingError("The routing provider returned invalid road geometry.", 502);
    }
  }
  if (route.legs.length !== stopCount - 1) {
    throw new RoutingError("The routing provider returned an incomplete route.", 502);
  }
  for (const leg of route.legs) {
    if (
      !Number.isFinite(leg.distance_m) ||
      leg.distance_m < 0 ||
      !Number.isFinite(leg.duration_s) ||
      leg.duration_s < 0
    ) {
      throw new RoutingError("The routing provider returned invalid leg data.", 502);
    }
  }
  return {
    provider: route.provider,
    distance_m: Math.round(route.distance_m),
    duration_s: Math.round(route.duration_s),
    geometry: {
      type: "LineString",
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [
        Number(lng),
        Number(lat),
      ] as [number, number]),
    },
    legs: route.legs.map((leg) => ({
      distance_m: Math.round(leg.distance_m),
      duration_s: Math.round(leg.duration_s),
    })),
  };
}

async function computeWithGoogle(stops: TripStopInput[], apiKey: string): Promise<ComputedRoute> {
  const toLatLng = (stop: TripStopInput): GoogleLatLng => ({
    latitude: stop.latitude,
    longitude: stop.longitude,
  });
  const body = {
    origin: { location: { latLng: toLatLng(stops[0]) } },
    destination: { location: { latLng: toLatLng(stops[stops.length - 1]) } },
    intermediates: stops.slice(1, -1).map((stop) => ({ location: { latLng: toLatLng(stop) } })),
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_UNAWARE",
    polylineQuality: "HIGH_QUALITY",
    polylineEncoding: "ENCODED_POLYLINE",
    computeAlternativeRoutes: false,
    units: "METRIC",
  };

  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.distanceMeters,routes.legs.duration",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new RoutingError(`Google Routes API returned HTTP ${response.status}.`, 502);
  }
  const json = (await response.json()) as {
    routes?: {
      distanceMeters?: number;
      duration?: string;
      polyline?: { encodedPolyline?: string };
      legs?: { distanceMeters?: number; duration?: string }[];
    }[];
  };
  const first = json.routes?.[0];
  if (!first || !first.polyline?.encodedPolyline) {
    throw new RoutingError("Google Routes API returned no routes.", 502);
  }
  const duration = parseDurationSeconds(first.duration);
  const legs: RouteLeg[] = (first.legs ?? []).map((leg) => ({
    distance_m: Number(leg.distanceMeters ?? NaN),
    duration_s: Number(parseDurationSeconds(leg.duration) ?? NaN),
  }));

  return validateRoute(
    {
      provider: "google_routes",
      distance_m: Number(first.distanceMeters ?? NaN),
      duration_s: Number(duration ?? NaN),
      geometry: {
        type: "LineString",
        coordinates: decodePolyline(first.polyline.encodedPolyline),
      },
      legs,
    },
    stops.length
  );
}

function osrmBaseUrl(): string {
  const configured = process.env.TRANSPORT_OSRM_URL?.trim();
  return (configured || "https://router.project-osrm.org").replace(/\/+$/, "");
}

async function computeWithOsrm(stops: TripStopInput[]): Promise<ComputedRoute> {
  const coordString = stops
    .map((stop) => `${stop.longitude.toFixed(6)},${stop.latitude.toFixed(6)}`)
    .join(";");
  const url = `${osrmBaseUrl()}/route/v1/driving/${coordString}?overview=full&geometries=geojson&steps=false&alternatives=false`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new RoutingError(`OSRM returned HTTP ${response.status}.`, 502);
  }
  const json = (await response.json()) as {
    code?: string;
    message?: string;
    routes?: {
      distance?: number;
      duration?: number;
      geometry?: { type?: string; coordinates?: unknown };
      legs?: { distance?: number; duration?: number }[];
    }[];
  };
  if (json.code !== "Ok" || !json.routes?.length) {
    throw new RoutingError(
      "No drivable road route was found between these stops.",
      422
    );
  }
  const first = json.routes[0];
  if (first.geometry?.type !== "LineString" || !Array.isArray(first.geometry.coordinates)) {
    throw new RoutingError("OSRM returned no road geometry.", 502);
  }
  const geometry = first.geometry.coordinates as [number, number][];
  const legs: RouteLeg[] = (first.legs ?? []).map((leg) => ({
    distance_m: Number(leg.distance ?? NaN),
    duration_s: Number(leg.duration ?? NaN),
  }));

  return validateRoute(
    {
      provider: "osrm",
      distance_m: Number(first.distance ?? NaN),
      duration_s: Number(first.duration ?? NaN),
      geometry: { type: "LineString", coordinates: geometry },
      legs,
    },
    stops.length
  );
}

export function isRoutingConfigured(): boolean {
  return Boolean(process.env.GOOGLE_ROUTES_API_KEY?.trim() || osrmBaseUrl());
}

/**
 * Calculates an actual road route through all stops using a real routing
 * provider (Google Routes API when configured, OSRM otherwise). Never invents
 * straight-line geometry or estimated times.
 */
export async function computeRoadRoute(stops: TripStopInput[]): Promise<ComputedRoute> {
  if (!Array.isArray(stops) || stops.length < 2) {
    throw new RoutingError("Add a pickup point and a destination first.", 400);
  }
  for (const stop of stops) {
    if (!isValidCoordinate(stop.latitude, stop.longitude)) {
      throw new RoutingError("Every stop needs a valid location.", 400);
    }
  }

  const errors: string[] = [];
  const googleKey = process.env.GOOGLE_ROUTES_API_KEY?.trim();
  if (googleKey) {
    try {
      return await computeWithGoogle(stops, googleKey);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Google routing failed.");
      if (error instanceof RoutingError && error.status === 422) throw error;
    }
  }
  try {
    return await computeWithOsrm(stops);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "OSRM routing failed.");
    if (error instanceof RoutingError && error.status === 422) throw error;
  }
  throw new RoutingError(
    "Road routing is unavailable right now. Check the routing provider configuration and try again.",
    503
  );
}
