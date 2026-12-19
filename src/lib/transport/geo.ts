export type LatLng = { latitude: number; longitude: number };

export const SIERRA_LEONE_CENTER: LatLng = { latitude: 8.4844, longitude: -13.2295 };
export const SIERRA_LEONE_BOUNDS: [[number, number], [number, number]] = [
  [6.8, -13.5],
  [10.1, -10.2],
];

export function isValidLatitude(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= -90 &&
    value <= 90
  );
}

export function isValidLongitude(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= -180 &&
    value <= 180
  );
}

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return isValidLatitude(lat) && isValidLongitude(lng);
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const EARTH_RADIUS_M = 6371000;

/** Great-circle distance in metres (haversine). */
export function haversineDistanceM(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Builds a GeoJSON-style polygon ring approximating an accuracy circle in metres. */
export function circlePolygonRing(
  latitude: number,
  longitude: number,
  radiusMeters: number,
  steps = 48
): [number, number][] {
  const ring: [number, number][] = [];
  const latRad = (latitude * Math.PI) / 180;
  const dLat = (radiusMeters / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLng =
    (radiusMeters / (EARTH_RADIUS_M * Math.max(0.01, Math.cos(latRad)))) * (180 / Math.PI);
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push([longitude + dLng * Math.cos(angle), latitude + dLat * Math.sin(angle)]);
  }
  return ring;
}

export function formatDistanceMeters(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) {
    return "—";
  }
  if (meters < 950) return `${Math.max(0, Math.round(meters))} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "—";
  }
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

export function locationAgeSeconds(recordedAt: string | null | undefined, nowMs = Date.now()): number {
  if (!recordedAt) return Number.POSITIVE_INFINITY;
  const recorded = Date.parse(recordedAt);
  if (!Number.isFinite(recorded)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.round((nowMs - recorded) / 1000));
}

export function isLocationLive(
  recordedAt: string | null | undefined,
  staleAfterSeconds: number,
  nowMs = Date.now()
): boolean {
  return locationAgeSeconds(recordedAt, nowMs) <= staleAfterSeconds;
}

export function formatAgeShort(ageSeconds: number | null | undefined): string {
  if (ageSeconds === null || ageSeconds === undefined || !Number.isFinite(ageSeconds)) {
    return "unknown";
  }
  if (ageSeconds < 5) return "just now";
  if (ageSeconds < 60) return `${Math.round(ageSeconds)}s ago`;
  if (ageSeconds < 3600) return `${Math.floor(ageSeconds / 60)} min ago`;
  if (ageSeconds < 86400) return `${Math.floor(ageSeconds / 3600)} h ago`;
  return `${Math.floor(ageSeconds / 86400)} d ago`;
}
