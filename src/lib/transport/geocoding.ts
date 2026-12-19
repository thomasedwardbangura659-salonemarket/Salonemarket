import { isValidCoordinate } from "./geo";

const GEOCODE_TIMEOUT_MS = 9000;

export type GeocodeResult = {
  id: string;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
};

export class GeocodingError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "GeocodingError";
    this.status = status;
  }
}

function maptilerKey(): string | null {
  const key =
    process.env.MAPTILER_KEY?.trim() || process.env.NEXT_PUBLIC_MAPTILER_KEY?.trim();
  return key || null;
}

function shortName(label: string, fallback: string): string {
  const first = label.split(",")[0]?.trim();
  return (first || fallback).slice(0, 160);
}

async function searchWithMaptiler(query: string, key: string): Promise<GeocodeResult[]> {
  const url = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json`);
  url.searchParams.set("key", key);
  url.searchParams.set("country", "sl");
  url.searchParams.set("limit", "6");
  url.searchParams.set("autocomplete", "true");
  url.searchParams.set("language", "en");
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new GeocodingError(`MapTiler geocoding returned HTTP ${response.status}.`, 502);
  }
  const json = (await response.json()) as {
    features?: {
      id?: string;
      text?: string;
      place_name?: string;
      center?: [number, number];
    }[];
  };
  const results: GeocodeResult[] = [];
  for (const feature of json.features ?? []) {
    const center = feature.center;
    if (!Array.isArray(center) || !isValidCoordinate(center[1], center[0])) continue;
    const label = feature.place_name?.trim() || feature.text?.trim() || query;
    results.push({
      id: String(feature.id ?? `${center[0]},${center[1]}`),
      name: (feature.text?.trim() || shortName(label, query)).slice(0, 160),
      label,
      latitude: center[1],
      longitude: center[0],
    });
  }
  return results;
}

async function searchWithNominatim(query: string): Promise<GeocodeResult[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", query);
  url.searchParams.set("countrycodes", "sl");
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("accept-language", "en");
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "CITYMarket-Transport/1.0 (https://ctmarket.vercel.app)",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new GeocodingError(`Nominatim returned HTTP ${response.status}.`, 502);
  }
  const json = (await response.json()) as {
    place_id?: number;
    display_name?: string;
    name?: string;
    lat?: string;
    lon?: string;
  }[];
  const results: GeocodeResult[] = [];
  for (const item of Array.isArray(json) ? json : []) {
    const latitude = Number(item.lat);
    const longitude = Number(item.lon);
    if (!isValidCoordinate(latitude, longitude)) continue;
    const label = item.display_name?.trim() || item.name?.trim() || query;
    results.push({
      id: String(item.place_id ?? `${longitude},${latitude}`),
      name: (item.name?.trim() || shortName(label, query)).slice(0, 160),
      label,
      latitude,
      longitude,
    });
  }
  return results;
}

export async function searchPlaces(query: string): Promise<GeocodeResult[]> {
  const cleaned = query.trim().slice(0, 160);
  if (cleaned.length < 2) return [];
  const key = maptilerKey();
  if (key) return searchWithMaptiler(cleaned, key);
  return searchWithNominatim(cleaned);
}

export async function reverseGeocodeName(latitude: number, longitude: number): Promise<string | null> {
  if (!isValidCoordinate(latitude, longitude)) return null;
  const key = maptilerKey();
  try {
    if (key) {
      const url = new URL(`https://api.maptiler.com/geocoding/${longitude},${latitude}.json`);
      url.searchParams.set("key", key);
      url.searchParams.set("language", "en");
      url.searchParams.set("limit", "1");
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const json = (await response.json()) as {
        features?: { text?: string; place_name?: string }[];
      };
      const feature = json.features?.[0];
      return (feature?.text || feature?.place_name || "").trim().slice(0, 160) || null;
    }
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("zoom", "18");
    url.searchParams.set("accept-language", "en");
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "CITYMarket-Transport/1.0 (https://ctmarket.vercel.app)",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { name?: string; display_name?: string };
    const label = json.name?.trim() || json.display_name?.trim() || "";
    return label.slice(0, 160) || null;
  } catch {
    return null;
  }
}

export function geocodingProvider(): string {
  return maptilerKey() ? "maptiler" : "nominatim";
}
