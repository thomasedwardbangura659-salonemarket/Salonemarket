"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import {
  formatAgeShort,
  formatDistanceMeters,
  formatDurationSeconds,
} from "@/lib/transport/geo";
import {
  driverStatusLabel,
  driverStatusTone,
  formatDateTime,
  formatTime,
  tripStatusLabel,
  tripStatusTone,
} from "@/lib/transport/labels";
import { buildWhatsAppLink, formatPhoneForDisplay } from "@/lib/transport/phone";
import {
  DEFAULT_TRANSPORT_SETTINGS,
  type AdminLiveDriver,
  type AdminLiveMap,
  type AdminLiveTrip,
  type DistrictOption,
  type TransportCategory,
  type TransportSettings,
  type TripPayload,
} from "@/lib/transport/types";
import AdminLocationHistoryPanel from "./AdminLocationHistoryPanel";
import CategoryIcon from "./CategoryIcon";
import ActiveTripLayer from "./map/ActiveTripLayer";
import MapCamera from "./map/MapCamera";
import MapControls from "./map/MapControls";
import MapShell from "./map/MapShell";
import VehicleMarker from "./map/VehicleMarker";

function liveTripToPayload(
  trip: AdminLiveTrip,
  drivers: AdminLiveDriver[]
): TripPayload {
  const driver = trip.driver_id
    ? drivers.find((item) => item.driver_id === trip.driver_id) ?? null
    : null;
  const hasDriverFix =
    driver !== null &&
    driver.latitude !== null &&
    driver.longitude !== null &&
    driver.recorded_at !== null;

  return {
    id: trip.id,
    status: trip.status,
    category: {
      id: trip.category_id,
      slug: trip.category_slug,
      name: trip.category_name,
      icon: trip.category_icon,
      colour: trip.category_colour,
    },
    passenger: {
      id: "",
      name: trip.passenger_name,
      phone: trip.passenger_phone,
    },
    driver: trip.driver_id
      ? {
          id: trip.driver_id,
          full_name: trip.driver_name ?? "Driver",
          status: driver?.status ?? "verified",
          whatsapp_phone: trip.driver_phone,
          registration_number: driver?.registration_number ?? null,
          category_id: trip.category_id,
          category_name: trip.category_name,
          category_slug: trip.category_slug,
          category_icon: trip.category_icon,
          category_colour: trip.category_colour,
          verification_status: null,
        }
      : null,
    notes: null,
    current_stop_sequence: trip.current_stop_sequence,
    total_distance_m: trip.total_distance_m,
    total_duration_s: trip.total_duration_s,
    route_provider: "stored",
    route_geometry: trip.route_geometry ?? { type: "LineString", coordinates: [] },
    route_legs: [],
    requested_at: trip.requested_at,
    accepted_at: trip.accepted_at,
    en_route_at: null,
    arrived_at_pickup_at: null,
    started_at: trip.started_at,
    completed_at: null,
    cancelled_at: null,
    cancel_reason: null,
    stops: trip.stops,
    events: [],
    driver_location: hasDriverFix
      ? {
          latitude: driver.latitude as number,
          longitude: driver.longitude as number,
          accuracy_m: driver.accuracy_m,
          recorded_at: driver.recorded_at as string,
          sharing: driver.sharing,
        }
      : null,
    passenger_location: trip.passenger_location,
    passenger_sharing_granted: Boolean(trip.passenger_location?.sharing),
  };
}

function stopBadge(sequence: number, stopType: string, isLast: boolean): string {
  if (sequence === 0) return "A";
  if (stopType === "destination" || isLast) return "B";
  return String(sequence + 1);
}

function liveBadge(driver: AdminLiveDriver): { label: string; className: string } {
  if (driver.is_live) {
    return { label: "Live", className: "bg-green-100 text-green-900" };
  }
  if (driver.online && driver.sharing) {
    return { label: "Stale fix", className: "bg-amber-100 text-amber-900" };
  }
  if (driver.online) {
    return { label: "Online · not sharing", className: "bg-blue-100 text-blue-900" };
  }
  return { label: "Offline", className: "bg-gray-100 text-gray-800" };
}

const selectClass =
  "w-full rounded-lg border border-border bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark";

export default function AdminLiveMapClient({
  categories,
  districts,
}: {
  categories: TransportCategory[];
  districts: DistrictOption[];
}) {
  const [categoryId, setCategoryId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [query, setQuery] = useState("");

  const [data, setData] = useState<AdminLiveMap | null>(null);
  const [generatedAtIso, setGeneratedAtIso] = useState<string | null>(null);
  const [generatedAtMs, setGeneratedAtMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    driverId: string;
    driverName: string;
  } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestRef = useRef(0);

  const fetchLive = useCallback(
    async (options?: { silent?: boolean }) => {
      const requestId = ++requestRef.current;
      if (!options?.silent) setRefreshing(true);
      try {
        const params = new URLSearchParams();
        if (categoryId) params.set("category", categoryId);
        if (districtId) params.set("district", districtId);
        if (query.trim()) params.set("q", query.trim());
        const suffix = params.toString() ? `?${params.toString()}` : "";
        const response = await fetch(`/api/transport/admin/live${suffix}`, {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => null)) as
          | (AdminLiveMap & { message?: string; error?: string })
          | null;
        if (requestId !== requestRef.current) return;
        if (
          !response.ok ||
          !payload ||
          !Array.isArray(payload.drivers) ||
          !Array.isArray(payload.trips)
        ) {
          setError(
            payload?.message || payload?.error || "Live fleet data could not be loaded."
          );
          setRefreshing(false);
          setInitialLoading(false);
          return;
        }
        const parsed = Date.parse(payload.generated_at);
        setData(payload);
        setGeneratedAtIso(payload.generated_at);
        setGeneratedAtMs(Number.isFinite(parsed) ? parsed : Date.now());
        setError(null);
        setRefreshing(false);
        setInitialLoading(false);
      } catch {
        if (requestId !== requestRef.current) return;
        setError("Could not reach the server. Check your connection and try again.");
        setRefreshing(false);
        setInitialLoading(false);
      }
    },
    [categoryId, districtId, query]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLive();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [fetchLive]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void fetchLive({ silent: true });
      }
    }, 8000);
    return () => window.clearInterval(interval);
  }, [fetchLive]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(tick);
  }, []);

  const drivers = useMemo(() => data?.drivers ?? [], [data]);
  const trips = useMemo(() => data?.trips ?? [], [data]);
  const settings: TransportSettings = data?.settings ?? DEFAULT_TRANSPORT_SETTINGS;
  const elapsedSinceLoad =
    generatedAtMs > 0 ? Math.max(0, (nowMs - generatedAtMs) / 1000) : 0;

  const selectedDriver = drivers.find((d) => d.driver_id === selectedDriverId) ?? null;
  const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? null;
  const selectedTripPayload = useMemo(
    () => (selectedTrip ? liveTripToPayload(selectedTrip, drivers) : null),
    [selectedTrip, drivers]
  );

  const locatedDrivers = useMemo(
    () =>
      drivers.filter(
        (driver) =>
          driver.latitude !== null &&
          driver.longitude !== null &&
          Number.isFinite(driver.latitude) &&
          Number.isFinite(driver.longitude)
      ),
    [drivers]
  );

  const fitPoints = useMemo(() => {
    const points: { latitude: number; longitude: number }[] = locatedDrivers.map(
      (driver) => ({
        latitude: driver.latitude as number,
        longitude: driver.longitude as number,
      })
    );
    for (const stop of selectedTrip?.stops ?? []) {
      points.push({ latitude: stop.latitude, longitude: stop.longitude });
    }
    return points;
  }, [locatedDrivers, selectedTrip]);

  const fitKey = `${categoryId}|${districtId}|${query.trim()}`;
  const hiddenByTripId =
    selectedTrip && selectedTripPayload?.driver_location ? selectedTrip.driver_id : null;

  const selectTripOnMap = (tripId: string) => {
    if (selectedTripId === tripId) {
      setSelectedTripId(null);
      return;
    }
    setSelectedTripId(tripId);
    setNonce((value) => value + 1);
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Live fleet map</h2>
            <p className="mt-1 text-sm text-muted">
              Online verified drivers sharing GPS, and every accepted or running
              trip. Positions refresh automatically every few seconds; stale
              fixes are never shown as live.
            </p>
          </div>
          <div className="text-right text-xs text-muted">
            <p>
              {generatedAtIso
                ? `Updated ${formatTime(generatedAtIso)}${
                    elapsedSinceLoad > 1
                      ? ` · ${formatAgeShort(elapsedSinceLoad)}`
                      : ""
                  }`
                : "Waiting for first update"}
            </p>
            <p className="mt-0.5">Auto-refresh every 8 s</p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-muted">
            Vehicle category
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className={`mt-1 ${selectClass}`}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.is_active ? "" : " (disabled)"}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">
            District
            <select
              value={districtId}
              onChange={(event) => setDistrictId(event.target.value)}
              className={`mt-1 ${selectClass}`}
            >
              <option value="">All districts</option>
              {districts.map((district) => (
                <option key={district.id} value={district.id}>
                  {district.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">
            Search driver, registration or district
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={80}
              placeholder="e.g. Freetown or AAB 123"
              className={`mt-1 ${selectClass}`}
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void fetchLive()}
              disabled={refreshing}
              className="w-full rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 disabled:opacity-60"
            >
              {refreshing ? "Refreshing…" : "Refresh now"}
            </button>
          </div>
        </div>
      </section>

      {error ? (
        <FormAlert tone="error">
          {error}
          {data ? " Showing the last successful snapshot." : ""}
        </FormAlert>
      ) : null}

      <section className="relative h-[55vh] min-h-[340px] w-full overflow-hidden rounded-2xl border border-border bg-white">
        <MapShell
          className="h-full w-full"
          initialCenter={{ latitude: 8.4657, longitude: -13.2317 }}
          initialZoom={11}
        >
          {locatedDrivers
            .filter((driver) => driver.driver_id !== hiddenByTripId)
            .map((driver) => (
              <VehicleMarker
                key={driver.driver_id}
                id={`live:${driver.driver_id}`}
                latitude={driver.latitude as number}
                longitude={driver.longitude as number}
                registrationNumber={driver.registration_number}
                colour={driver.category_colour}
                icon={driver.category_icon}
                selected={driver.driver_id === selectedDriverId}
                stale={!driver.is_live}
                onClick={() => setSelectedDriverId(driver.driver_id)}
              />
            ))}
          {selectedTripPayload ? (
            <ActiveTripLayer
              trip={selectedTripPayload}
              role="admin"
              staleAfterSeconds={settings.stale_after_seconds}
            />
          ) : null}
          <MapCamera
            fitPoints={fitPoints}
            fitKey={fitKey}
            nonce={nonce}
            padding={56}
          />
          <MapControls onRecenter={() => setNonce((value) => value + 1)} />
        </MapShell>
        {initialLoading ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70">
            <div className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-muted shadow-sm">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
              Loading live fleet…
            </div>
          </div>
        ) : null}
        {!initialLoading && locatedDrivers.length === 0 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
            <p className="rounded-full bg-white/95 px-4 py-2 text-xs font-medium text-muted shadow-sm">
              {drivers.length === 0
                ? "No drivers are online right now."
                : "Online drivers have not published a GPS fix yet."}
            </p>
          </div>
        ) : null}
      </section>

      {selectedDriver ? (
        <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{selectedDriver.full_name}</h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${driverStatusTone(
                    selectedDriver.status
                  )}`}
                >
                  {driverStatusLabel(selectedDriver.status)}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    liveBadge(selectedDriver).className
                  }`}
                >
                  {liveBadge(selectedDriver).label}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {selectedDriver.category_name} · {selectedDriver.registration_number} ·{" "}
                {selectedDriver.district_name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDriverId(null)}
              className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
            >
              Clear selection
            </button>
          </div>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-muted">WhatsApp</dt>
              <dd className="mt-0.5 font-medium">
                <a
                  href={buildWhatsAppLink(selectedDriver.whatsapp_phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary-text underline"
                >
                  {formatPhoneForDisplay(selectedDriver.whatsapp_phone)}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-muted">Last GPS fix</dt>
              <dd className="mt-0.5 font-medium">
                {selectedDriver.location_age_seconds === null
                  ? "Never shared"
                  : formatAgeShort(
                      selectedDriver.location_age_seconds + elapsedSinceLoad
                    )}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Accuracy</dt>
              <dd className="mt-0.5 font-medium">
                {selectedDriver.accuracy_m !== null
                  ? `±${Math.round(selectedDriver.accuracy_m)} m`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Sharing / heartbeat</dt>
              <dd className="mt-0.5 font-medium">
                {selectedDriver.sharing ? "Sharing" : "Not sharing"} ·{" "}
                {selectedDriver.online ? "Online" : "Offline"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Position</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {selectedDriver.latitude !== null && selectedDriver.longitude !== null
                  ? `${selectedDriver.latitude.toFixed(5)}, ${selectedDriver.longitude.toFixed(5)}`
                  : "No position published"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Active trip</dt>
              <dd className="mt-0.5 font-medium">
                {selectedDriver.active_trip_id ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTripId(selectedDriver.active_trip_id);
                      setNonce((value) => value + 1);
                    }}
                    className="text-primary-text underline"
                  >
                    Show trip route on map
                  </button>
                ) : (
                  "None"
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-4">
            <button
              type="button"
              onClick={() =>
                setHistoryTarget({
                  driverId: selectedDriver.driver_id,
                  driverName: selectedDriver.full_name,
                })
              }
              className="rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              View location history
            </button>
          </div>
        </section>
      ) : null}

      {historyTarget ? (
        <AdminLocationHistoryPanel
          key={historyTarget.driverId}
          driverId={historyTarget.driverId}
          driverName={historyTarget.driverName}
          onClose={() => setHistoryTarget(null)}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold">Online drivers</h3>
            <span className="text-xs text-muted">{drivers.length} online</span>
          </div>
          {drivers.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
              No verified drivers are online with these filters.
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {drivers.map((driver) => {
                const badge = liveBadge(driver);
                const age =
                  driver.location_age_seconds === null
                    ? null
                    : driver.location_age_seconds + elapsedSinceLoad;
                const active = driver.driver_id === selectedDriverId;
                return (
                  <li key={driver.driver_id}>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDriverId(active ? null : driver.driver_id)
                      }
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? "border-primary bg-primary-light/60"
                          : "border-border bg-white hover:border-primary/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <CategoryIcon
                            icon={driver.category_icon}
                            className="h-6 w-6 rounded-md p-1 text-foreground"
                          />
                          <span className="text-sm font-semibold">
                            {driver.full_name}
                          </span>
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {driver.category_name} · {driver.registration_number} ·{" "}
                        {driver.district_name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {driver.latitude !== null && driver.longitude !== null
                          ? `${driver.latitude.toFixed(4)}, ${driver.longitude.toFixed(4)}`
                          : "No GPS fix"}
                        {age !== null ? ` · updated ${formatAgeShort(age)}` : ""}
                        {driver.active_trip_id ? " · on a trip" : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold">Active trips</h3>
            <span className="text-xs text-muted">{trips.length} in progress</span>
          </div>
          {trips.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
              No trips are currently accepted or in progress.
            </div>
          ) : (
            <ul className="mt-3 space-y-3">
              {trips.map((trip) => {
                const shown = trip.id === selectedTripId;
                return (
                  <li
                    key={trip.id}
                    className={`rounded-lg border p-3 ${
                      shown ? "border-primary bg-primary-light/40" : "border-border bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tripStatusTone(
                              trip.status
                            )}`}
                          >
                            {tripStatusLabel(trip.status)}
                          </span>
                          <span className="text-xs text-muted">
                            {trip.category_name}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold">
                          {trip.passenger_name}
                          {trip.passenger_phone ? (
                            <span className="ml-2 text-xs font-normal text-muted">
                              {formatPhoneForDisplay(trip.passenger_phone)}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted">
                          Driver:{" "}
                          {trip.driver_name ? (
                            <span className="font-medium text-foreground">
                              {trip.driver_name}
                            </span>
                          ) : (
                            "Unassigned"
                          )}
                          {trip.driver_phone ? (
                            <>
                              {" · "}
                              <a
                                href={buildWhatsAppLink(trip.driver_phone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary-text underline"
                              >
                                {formatPhoneForDisplay(trip.driver_phone)}
                              </a>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectTripOnMap(trip.id)}
                        className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
                      >
                        {shown ? "Hide route" : "Show on map"}
                      </button>
                    </div>

                    <ol className="mt-2 space-y-1">
                      {trip.stops.map((stop, index) => (
                        <li
                          key={stop.id ?? `${stop.sequence ?? index}`}
                          className="flex items-start gap-2 text-xs"
                        >
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-foreground">
                            {stopBadge(stop.sequence ?? index, stop.stop_type ?? "", index === trip.stops.length - 1)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{stop.name}</span>
                            {stop.arrival_status && stop.arrival_status !== "pending" ? (
                              <span className="ml-1 text-muted">
                                · {stop.arrival_status.replace(/_/g, " ")}
                              </span>
                            ) : null}
                            {stop.completed_at ? (
                              <span className="ml-1 text-muted">
                                · done {formatTime(stop.completed_at)}
                              </span>
                            ) : stop.arrival_at ? (
                              <span className="ml-1 text-muted">
                                · arrived {formatTime(stop.arrival_at)}
                              </span>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ol>

                    <p className="mt-2 text-xs text-muted">
                      {formatDistanceMeters(trip.total_distance_m)} ·{" "}
                      {formatDurationSeconds(trip.total_duration_s)} ·{" "}
                      {trip.passenger_location
                        ? "Passenger location shared with active consent"
                        : "Passenger location not shared"}
                      {" · "}requested {formatDateTime(trip.requested_at)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
