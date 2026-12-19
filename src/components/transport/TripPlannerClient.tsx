"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import CategoryIcon from "@/components/transport/CategoryIcon";
import DestinationMarker from "@/components/transport/map/DestinationMarker";
import IntermediateStopMarker from "@/components/transport/map/IntermediateStopMarker";
import MapCamera from "@/components/transport/map/MapCamera";
import MapControls from "@/components/transport/map/MapControls";
import MapShell from "@/components/transport/map/MapShell";
import PickupMarker from "@/components/transport/map/PickupMarker";
import RoutePolyline from "@/components/transport/map/RoutePolyline";
import type { LatLngPoint } from "@/components/transport/map/map-context";
import {
  SIERRA_LEONE_CENTER,
  formatDistanceMeters,
  formatDurationSeconds,
  isValidCoordinate,
} from "@/lib/transport/geo";
import { formatTime } from "@/lib/transport/labels";
import { normalizePhoneToE164 } from "@/lib/transport/phone";
import type {
  ComputedRoute,
  TransportCategory,
  TransportSettings,
} from "@/lib/transport/types";

type PlannerStop = {
  key: string;
  name: string;
  description: string;
  latText: string;
  lngText: string;
  lat: number | null;
  lng: number | null;
};

type GeocodeResult = {
  id: string;
  name: string;
  label: string;
  latitude: number;
  longitude: number;
};

function makeKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function newStop(name = ""): PlannerStop {
  return { key: makeKey(), name, description: "", latText: "", lngText: "", lat: null, lng: null };
}

function parseCoord(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function stopLabel(index: number, total: number): string {
  if (index === 0) return "Pickup";
  if (index === total - 1) return "Destination";
  return `Stop ${index + 1}`;
}

function StopEditor({
  stop,
  index,
  total,
  active,
  canRemove,
  canMoveUp,
  canMoveDown,
  onActivate,
  onUpdate,
  onRemove,
  onMove,
}: {
  stop: PlannerStop;
  index: number;
  total: number;
  active: boolean;
  canRemove: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onActivate: () => void;
  onUpdate: (patch: Partial<PlannerStop>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const runSearch = async () => {
    const text = query.trim();
    if (text.length < 2) {
      setSearchError("Type at least 2 characters to search for a place.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    setResults([]);
    try {
      const response = await fetch(`/api/transport/geocode?q=${encodeURIComponent(text)}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; results?: GeocodeResult[]; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setSearchError(payload?.message || payload?.error || "Place search is unavailable right now.");
        setSearching(false);
        return;
      }
      const items = Array.isArray(payload.results) ? payload.results : [];
      setResults(items);
      if (items.length === 0) setSearchError("No places matched that search. Try a nearby town or landmark.");
      setSearching(false);
    } catch {
      setSearchError("Place search is unavailable right now. Pick the location on the map or enter coordinates.");
      setSearching(false);
    }
  };

  const useMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("This browser does not support GPS location. Pick the point on the map or enter coordinates.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        let name = stop.name;
        if (!name.trim()) {
          try {
            const response = await fetch(
              `/api/transport/geocode?lat=${latitude}&lng=${longitude}`,
              { cache: "no-store" }
            );
            const payload = (await response.json().catch(() => null)) as
              | { ok?: boolean; name?: string }
              | null;
            if (payload?.ok && payload.name) name = payload.name;
          } catch {
            // Reverse geocoding is optional; coordinates are still usable.
          }
        }
        onUpdate({
          name: name.trim() ? name : `My location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
          lat: latitude,
          lng: longitude,
          latText: latitude.toFixed(6),
          lngText: longitude.toFixed(6),
        });
        setLocating(false);
      },
      (error) => {
        setLocating(false);
        setLocationError(
          error.code === 1
            ? "Location permission was not granted. Allow location access or choose the place another way."
            : "Your current location could not be read. Try again, pick on the map, or search for the place."
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
  };

  const hasLocation = stop.lat !== null && stop.lng !== null && isValidCoordinate(stop.lat, stop.lng);

  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        active ? "border-primary bg-primary-light/40" : "border-border bg-white"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
              index === 0
                ? "bg-green-600 text-white"
                : index === total - 1
                  ? "bg-red-600 text-white"
                  : "bg-foreground text-white"
            }`}
          >
            {index === 0 ? "A" : index === total - 1 ? "B" : index + 1}
          </span>
          <span className="text-sm font-bold text-foreground">
            {stopLabel(index, total)}
          </span>
          {active ? (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
              Map click target
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {canMoveUp ? (
            <button
              type="button"
              onClick={() => onMove(-1)}
              aria-label={`Move ${stopLabel(index, total)} up`}
              title="Move up"
              className="rounded-md border border-border bg-white px-2 py-1 text-xs font-semibold text-muted hover:border-primary/50 hover:text-foreground"
            >
              ↑
            </button>
          ) : null}
          {canMoveDown ? (
            <button
              type="button"
              onClick={() => onMove(1)}
              aria-label={`Move ${stopLabel(index, total)} down`}
              title="Move down"
              className="rounded-md border border-border bg-white px-2 py-1 text-xs font-semibold text-muted hover:border-primary/50 hover:text-foreground"
            >
              ↓
            </button>
          ) : null}
          {canRemove ? (
            <button
              type="button"
              onClick={onRemove}
              className="rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Remove
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <input
          type="text"
          value={stop.name}
          onChange={(event) => onUpdate({ name: event.target.value })}
          placeholder={index === 0 ? "Pickup place name" : index === total - 1 ? "Destination place name" : "Stop name"}
          maxLength={160}
          aria-label={`${stopLabel(index, total)} name`}
          className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />
        <input
          type="text"
          value={stop.description}
          onChange={(event) => onUpdate({ description: event.target.value })}
          placeholder="Description or landmark (optional)"
          maxLength={300}
          aria-label={`${stopLabel(index, total)} description`}
          className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onActivate}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              active
                ? "border-primary bg-primary text-foreground"
                : "border-border bg-white text-foreground hover:border-primary/50"
            }`}
          >
            {active ? "Click the map to set this location" : "Pick on map"}
          </button>
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating}
            className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 disabled:opacity-60"
          >
            {locating ? "Reading GPS…" : "Use my current location"}
          </button>
          {hasLocation ? (
            <span className="text-xs font-medium text-green-700">
              ✓ {stop.lat!.toFixed(5)}, {stop.lng!.toFixed(5)}
            </span>
          ) : (
            <span className="text-xs text-muted">No location set yet</span>
          )}
        </div>

        {locationError ? (
          <p className="text-xs text-red-700" role="alert">
            {locationError}
          </p>
        ) : null}

        <div className="rounded-lg border border-border bg-gray-50 p-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void runSearch();
                }
              }}
              placeholder="Search a town, street or landmark…"
              aria-label={`Search place for ${stopLabel(index, total)}`}
              className="min-w-0 flex-1 rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void runSearch()}
              disabled={searching}
              className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-foreground/90 disabled:opacity-60"
            >
              {searching ? "Searching…" : "Search"}
            </button>
          </div>
          {searchError ? <p className="mt-1.5 text-xs text-amber-800">{searchError}</p> : null}
          {results.length > 0 ? (
            <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
              {results.map((result) => (
                <li key={result.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdate({
                        name: result.name.slice(0, 160),
                        lat: result.latitude,
                        lng: result.longitude,
                        latText: result.latitude.toFixed(6),
                        lngText: result.longitude.toFixed(6),
                      });
                      setResults([]);
                      setQuery("");
                      setSearchError(null);
                    }}
                    className="w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:border-primary/60 hover:bg-primary-light/40"
                  >
                    <span className="block font-semibold">{result.name}</span>
                    <span className="block truncate text-[11px] text-muted">{result.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <details className="text-xs">
          <summary className="cursor-pointer font-semibold text-muted hover:text-foreground">
            Enter coordinates manually
          </summary>
          <div className="mt-2 flex gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted">
                Latitude
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={stop.latText}
                onChange={(event) => {
                  const text = event.target.value;
                  onUpdate({ latText: text, lat: parseCoord(text) });
                }}
                placeholder="8.4844"
                className="w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              />
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted">
                Longitude
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={stop.lngText}
                onChange={(event) => {
                  const text = event.target.value;
                  onUpdate({ lngText: text, lng: parseCoord(text) });
                }}
                placeholder="-13.2295"
                className="w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              />
            </label>
          </div>
        </details>
      </div>
    </div>
  );
}

export default function TripPlannerClient({
  categories,
  settings,
  defaultPassengerName,
  defaultPassengerPhone,
  preferredDriverId,
  preferredCategorySlug,
}: {
  categories: TransportCategory[];
  settings: TransportSettings;
  defaultPassengerName: string;
  defaultPassengerPhone: string;
  preferredDriverId: string | null;
  preferredCategorySlug: string | null;
}) {
  const router = useRouter();
  const maxStops = 2 + settings.max_intermediate_stops;

  const [stops, setStops] = useState<PlannerStop[]>(() => [newStop(), newStop()]);
  const [activeKey, setActiveKey] = useState<string>("");
  const currentActiveKey =
    activeKey && stops.some((stop) => stop.key === activeKey) ? activeKey : (stops[0]?.key ?? "");
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (preferredCategorySlug) {
      const match = categories.find((item) => item.slug === preferredCategorySlug);
      if (match) return match.id;
    }
    return categories.length === 1 ? categories[0].id : "";
  });
  const [driverId, setDriverId] = useState<string | null>(preferredDriverId);
  const [passengerName, setPassengerName] = useState(defaultPassengerName);
  const [passengerPhone, setPassengerPhone] = useState(defaultPassengerPhone);
  const [notes, setNotes] = useState("");
  const [routeResult, setRouteResult] = useState<{
    coordsKey: string;
    route: ComputedRoute | null;
    error: string | null;
    etaMs: number | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const activeKeyRef = useRef(currentActiveKey);
  const stopsRef = useRef(stops);
  const routeRequestRef = useRef(0);

  useEffect(() => {
    activeKeyRef.current = currentActiveKey;
    stopsRef.current = stops;
  });

  const allLocated = stops.every(
    (stop) => stop.lat !== null && stop.lng !== null && isValidCoordinate(stop.lat, stop.lng)
  );

  const coordsKey = useMemo(
    () =>
      stops
        .map((stop) =>
          stop.lat !== null && stop.lng !== null ? `${stop.lat.toFixed(6)},${stop.lng.toFixed(6)}` : "x"
        )
        .join(";"),
    [stops]
  );

  const updateStop = useCallback((key: string, patch: Partial<PlannerStop>) => {
    setStops((current) =>
      current.map((stop) => {
        if (stop.key !== key) return stop;
        const next = { ...stop, ...patch };
        if ("latText" in patch || "lngText" in patch) {
          const lat = parseCoord(next.latText);
          const lng = parseCoord(next.lngText);
          next.lat = lat !== null && lng !== null ? lat : null;
          next.lng = lat !== null && lng !== null ? lng : null;
        }
        return next;
      })
    );
  }, []);

  const moveStop = useCallback((key: string, direction: -1 | 1) => {
    setStops((current) => {
      const index = current.findIndex((stop) => stop.key === key);
      const target = index + direction;
      if (index <= 0 || target < 1 || target > current.length - 2) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }, []);

  const addStop = () => {
    setStops((current) => {
      if (current.length >= maxStops) return current;
      const next = [...current];
      next.splice(current.length - 1, 0, newStop());
      return next;
    });
  };

  const removeStop = (key: string) => {
    setStops((current) => {
      if (current.length <= 2) return current;
      return current.filter((stop) => stop.key !== key);
    });
  };

  const handleMapClick = useCallback(
    (coords: LatLngPoint) => {
      const key = activeKeyRef.current;
      if (!key) return;
      updateStop(key, {
        lat: coords.latitude,
        lng: coords.longitude,
        latText: coords.latitude.toFixed(6),
        lngText: coords.longitude.toFixed(6),
      });
    },
    [updateStop]
  );

  useEffect(() => {
    if (!allLocated) return;
    const key = coordsKey;
    const requestId = routeRequestRef.current + 1;
    routeRequestRef.current = requestId;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/transport/route", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stops: stopsRef.current.map((stop, index) => ({
              name: stop.name.trim() || `Stop ${index + 1}`,
              latitude: stop.lat,
              longitude: stop.lng,
            })),
          }),
        });
        const payload = (await response.json().catch(() => null)) as
          | { ok?: boolean; route?: ComputedRoute; message?: string; error?: string }
          | null;
        if (routeRequestRef.current !== requestId) return;
        if (!response.ok || !payload?.ok || !payload.route) {
          setRouteResult({
            coordsKey: key,
            route: null,
            error:
              payload?.message || payload?.error || "The road route could not be calculated right now.",
            etaMs: null,
          });
          return;
        }
        const computed = payload.route;
        setRouteResult({
          coordsKey: key,
          route: computed,
          error: null,
          etaMs: Date.now() + computed.duration_s * 1000,
        });
      } catch {
        if (routeRequestRef.current !== requestId) return;
        setRouteResult({
          coordsKey: key,
          route: null,
          error: "The road route could not be calculated. Check your connection and try again.",
          etaMs: null,
        });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [allLocated, coordsKey]);

  const mapPoints = useMemo<LatLngPoint[]>(
    () =>
      stops
        .filter((stop) => stop.lat !== null && stop.lng !== null && isValidCoordinate(stop.lat, stop.lng))
        .map((stop) => ({ latitude: stop.lat as number, longitude: stop.lng as number })),
    [stops]
  );

  const fitKey = `${coordsKey}|${stops.length}`;

  const activeRouteResult = routeResult && routeResult.coordsKey === coordsKey ? routeResult : null;
  const route = activeRouteResult?.route ?? null;
  const routeError = activeRouteResult?.error ?? null;
  const etaIso =
    activeRouteResult?.etaMs !== null && activeRouteResult?.etaMs !== undefined
      ? new Date(activeRouteResult.etaMs).toISOString()
      : null;
  const routing = allLocated && !activeRouteResult;
  const routeFresh = Boolean(route) && !routing;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    if (!categoryId) {
      setSubmitError("Choose a vehicle category.");
      return;
    }
    if (passengerName.trim().length < 2) {
      setSubmitError("Enter the passenger name.");
      return;
    }
    const phone = normalizePhoneToE164(passengerPhone);
    if (!phone) {
      setSubmitError("Enter a valid WhatsApp phone number, for example 076 123456 or +232 76 123456.");
      return;
    }
    if (!allLocated) {
      setSubmitError("Set a location for every stop (map, search, GPS or coordinates).");
      return;
    }
    for (let index = 0; index < stops.length; index += 1) {
      if (!stops[index].name.trim()) {
        setSubmitError(`Enter a name for ${stopLabel(index, stops.length)}.`);
        return;
      }
    }
    if (!route || !routeFresh) {
      setSubmitError(
        routing
          ? "Wait for the road route to finish calculating."
          : "Calculate the road route before requesting the trip."
      );
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch("/api/transport/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId,
          passengerName: passengerName.trim(),
          passengerPhone: phone,
          notes: notes.trim() || null,
          stops: stops.map((stop) => ({
            name: stop.name.trim(),
            description: stop.description.trim() || null,
            latitude: stop.lat,
            longitude: stop.lng,
          })),
          route: {
            provider: route.provider,
            distance_m: route.distance_m,
            duration_s: route.duration_s,
            geometry: route.geometry,
            legs: route.legs,
          },
          driverId: driverId ?? undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; trip_id?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok || !payload.trip_id) {
        setSubmitError(payload?.message || payload?.error || "The trip could not be requested.");
        setSubmitting(false);
        return;
      }
      router.push(`/transport/trip/${payload.trip_id}`);
    } catch {
      setSubmitError("The trip could not be requested. Check your connection and try again.");
      setSubmitting(false);
    }
  };

  const etaIsoFromRoute = route && routeFresh ? etaIso : null;

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-2">
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Route stops</h2>
            <span className="text-xs text-muted">
              {stops.length}/{maxStops} stops
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Stop A is the pickup, the last stop is the destination. Add, remove
            or reorder intermediate stops. Every stop needs a real place — search,
            GPS, map click or coordinates.
          </p>
          <div className="mt-3 space-y-3">
            {stops.map((stop, index) => (
              <StopEditor
                key={stop.key}
                stop={stop}
                index={index}
                total={stops.length}
                active={currentActiveKey === stop.key}
                canRemove={index > 0 && index < stops.length - 1}
                canMoveUp={index > 1}
                canMoveDown={index >= 1 && index < stops.length - 2}
                onActivate={() => setActiveKey(stop.key)}
                onUpdate={(patch) => updateStop(stop.key, patch)}
                onRemove={() => removeStop(stop.key)}
                onMove={(direction) => moveStop(stop.key, direction)}
              />
            ))}
          </div>
          {stops.length < maxStops ? (
            <button
              type="button"
              onClick={addStop}
              className="mt-3 w-full rounded-lg border border-dashed border-primary/60 bg-primary-light/40 px-4 py-2.5 text-sm font-semibold text-primary-text transition-colors hover:bg-primary-light"
            >
              + Add intermediate stop
            </button>
          ) : null}
        </section>

        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-foreground">Route summary</h2>
          {!allLocated ? (
            <p className="mt-2 text-sm text-muted">
              Set a location for every stop to calculate the road route.
            </p>
          ) : routing ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-muted">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
              Calculating road route…
            </p>
          ) : routeError ? (
            <div className="mt-2">
              <FormAlert tone="error">{routeError}</FormAlert>
            </div>
          ) : route && routeFresh ? (
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Distance</dt>
                <dd className="mt-0.5 text-base font-bold text-foreground">
                  {formatDistanceMeters(route.distance_m)}
                </dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Duration</dt>
                <dd className="mt-0.5 text-base font-bold text-foreground">
                  {formatDurationSeconds(route.duration_s)}
                </dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">ETA</dt>
                <dd className="mt-0.5 text-base font-bold text-foreground">
                  {formatTime(etaIsoFromRoute)}
                </dd>
              </div>
            </dl>
          ) : null}
          {route && routeFresh ? (
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              Real road route via {route.provider} · {route.legs.length} leg
              {route.legs.length === 1 ? "" : "s"}. Duration is a road-routing
              estimate and can change with traffic and road conditions.
            </p>
          ) : null}
        </section>

        <form onSubmit={submit} className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-foreground">Trip details</h2>

          {preferredDriverId ? (
            <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs text-muted">
              <span>
                A preferred driver was selected from “Find a driver”. The trip
                request will be addressed to that driver and must match your
                chosen category.
              </span>
              <button
                type="button"
                onClick={() => setDriverId(null)}
                className="shrink-0 font-semibold text-primary-text underline"
              >
                Clear
              </button>
            </div>
          ) : null}

          <fieldset className="mt-3">
            <legend className="text-xs font-semibold uppercase tracking-wide text-muted">
              Vehicle category
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {categories.map((category) => {
                const active = categoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setCategoryId(category.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                      active
                        ? "border-primary bg-primary-light text-primary-text"
                        : "border-border bg-white text-foreground hover:border-primary/50"
                    }`}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white"
                      style={{ backgroundColor: category.colour }}
                    >
                      <CategoryIcon icon={category.icon} className="h-3.5 w-3.5" />
                    </span>
                    {category.name}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Passenger name
              </span>
              <input
                type="text"
                value={passengerName}
                onChange={(event) => setPassengerName(event.target.value)}
                maxLength={120}
                autoComplete="name"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Your WhatsApp number
              </span>
              <input
                type="tel"
                value={passengerPhone}
                onChange={(event) => setPassengerPhone(event.target.value)}
                placeholder="076 123456 or +232 76 123456"
                autoComplete="tel"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <span className="mt-1 block text-[11px] text-muted">
                Shared only with the driver assigned to your trip so they can
                contact you.
              </span>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Notes for the driver (optional)
              </span>
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={2}
                maxLength={500}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {submitError ? (
            <div className="mt-3">
              <FormAlert tone="error">{submitError}</FormAlert>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting || routing || !routeFresh}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                Requesting trip…
              </>
            ) : (
              "Request trip"
            )}
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            After requesting, drivers can accept your trip. You will see the
            assigned driver, vehicle, live map and WhatsApp contact on the trip
            page. You choose separately whether to share your location during
            the trip.
          </p>
        </form>
      </div>

      <div className="lg:col-span-3">
        <div className="lg:sticky lg:top-4">
          <MapShell
            className="h-[55vh] min-h-[340px] w-full sm:h-[640px]"
            initialCenter={SIERRA_LEONE_CENTER}
            initialZoom={12}
            onMapClick={handleMapClick}
          >
            {stops.map((stop, index) => {
              if (stop.lat === null || stop.lng === null || !isValidCoordinate(stop.lat, stop.lng)) {
                return null;
              }
              const markerId = `plan-${stop.key}`;
              const title = stop.name.trim() || stopLabel(index, stops.length);
              const selected = currentActiveKey === stop.key;
              if (index === 0) {
                return (
                  <PickupMarker
                    key={markerId}
                    id={markerId}
                    latitude={stop.lat}
                    longitude={stop.lng}
                    label="A"
                    title={`Pickup: ${title}`}
                    selected={selected}
                    onClick={() => setActiveKey(stop.key)}
                  />
                );
              }
              if (index === stops.length - 1) {
                return (
                  <DestinationMarker
                    key={markerId}
                    id={markerId}
                    latitude={stop.lat}
                    longitude={stop.lng}
                    label="B"
                    title={`Destination: ${title}`}
                    selected={selected}
                    onClick={() => setActiveKey(stop.key)}
                  />
                );
              }
              return (
                <IntermediateStopMarker
                  key={markerId}
                  id={markerId}
                  latitude={stop.lat}
                  longitude={stop.lng}
                  label={String(index + 1)}
                  title={`Stop ${index + 1}: ${title}`}
                  selected={selected}
                  onClick={() => setActiveKey(stop.key)}
                />
              );
            })}
            {route && routeFresh ? (
              <RoutePolyline
                id="planner-route"
                coordinates={route.geometry.coordinates}
                colour="#f97316"
                width={5}
              />
            ) : null}
            <MapCamera
              fitPoints={mapPoints.length > 0 ? mapPoints : null}
              fitKey={fitKey}
              nonce={recenterNonce}
              padding={64}
            />
            <MapControls onRecenter={() => setRecenterNonce((value) => value + 1)} />
          </MapShell>
          <p className="mt-2 text-xs text-muted">
            Click anywhere on the map to set the location of the highlighted
            stop ({stopLabel(Math.max(0, stops.findIndex((stop) => stop.key === currentActiveKey)), stops.length)}).
            {route && routeFresh
              ? ` Showing the road route (${route.provider}).`
              : ""}
          </p>
        </div>
      </div>
    </div>
  );
}
