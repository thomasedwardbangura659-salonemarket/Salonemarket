"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import CategoryIcon from "@/components/transport/CategoryIcon";
import ActiveTripLayer from "@/components/transport/map/ActiveTripLayer";
import MapCamera from "@/components/transport/map/MapCamera";
import MapControls from "@/components/transport/map/MapControls";
import MapShell from "@/components/transport/map/MapShell";
import type { LatLngPoint } from "@/components/transport/map/map-context";
import {
  SIERRA_LEONE_CENTER,
  formatAgeShort,
  formatDistanceMeters,
  formatDurationSeconds,
  locationAgeSeconds,
} from "@/lib/transport/geo";
import {
  eventTypeLabel,
  formatDateTime,
  formatTime,
  tripStatusLabel,
  tripStatusTone,
} from "@/lib/transport/labels";
import { buildWhatsAppLink } from "@/lib/transport/phone";
import {
  ACTIVE_TRIP_STATUSES,
  type TripPayload,
  type TripStatus,
  type TransportSettings,
} from "@/lib/transport/types";

const CANCELLABLE_STATUSES: TripStatus[] = [
  "REQUESTED",
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
];

const SHARING_STATUSES: TripStatus[] = [
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
  "TRIP_STARTED",
  "STOP_REACHED",
];

const REPORT_CATEGORIES: { value: string; label: string }[] = [
  { value: "safety", label: "Safety concern" },
  { value: "driver_behaviour", label: "Driver behaviour" },
  { value: "passenger_behaviour", label: "Passenger behaviour" },
  { value: "vehicle", label: "Vehicle condition" },
  { value: "fare", label: "Fare disagreement" },
  { value: "other", label: "Other" },
];

export default function TripDetailClient({
  tripId,
  settings,
}: {
  tripId: string;
  settings: TransportSettings;
}) {
  const [trip, setTrip] = useState<TripPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [recenterNonce, setRecenterNonce] = useState(0);

  const [sharingBusy, setSharingBusy] = useState(false);
  const [sharingError, setSharingError] = useState<string | null>(null);
  const [sharingNotice, setSharingNotice] = useState<string | null>(null);
  const [grantOverride, setGrantOverride] = useState<{ tripId: string; granted: boolean } | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [reportCategory, setReportCategory] = useState("safety");
  const [reportDescription, setReportDescription] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSuccess, setReportSuccess] = useState<string | null>(null);

  const fetchInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const pollMs = Math.max(3000, Math.round(settings.trip_update_interval_seconds * 1000));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadTrip = useCallback(async () => {
    if (fetchInFlightRef.current) return;
    fetchInFlightRef.current = true;
    try {
      const response = await fetch(`/api/transport/trips/${encodeURIComponent(tripId)}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as
        | (TripPayload & { message?: string; error?: string })
        | null;
      if (!mountedRef.current) return;
      if (response.status === 401 || response.status === 403) {
        setForbidden(true);
        setError(payload?.message || payload?.error || "You do not have access to this trip.");
        setLoading(false);
        return;
      }
      if (!response.ok || !payload || !payload.id) {
        setError(payload?.message || payload?.error || "Trip could not be loaded.");
        setLoading(false);
        return;
      }
      setForbidden(false);
      setError(null);
      setTrip(payload);
      setLastUpdatedMs(Date.now());
      setLoading(false);
    } catch {
      if (!mountedRef.current) return;
      setError((current) => current ?? "Trip could not be loaded. Check your connection.");
      setLoading(false);
    } finally {
      fetchInFlightRef.current = false;
    }
  }, [tripId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTrip();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTrip]);

  useEffect(() => {
    const poll = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadTrip();
    }, pollMs);
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [loadTrip, pollMs]);

  const status = trip?.status ?? null;
  const active = Boolean(status && ACTIVE_TRIP_STATUSES.includes(status));
  const canShare =
    Boolean(status && SHARING_STATUSES.includes(status)) && active;
  const overrideGranted =
    grantOverride && grantOverride.tripId === tripId ? grantOverride.granted : null;
  const granted = canShare
    ? (overrideGranted ?? Boolean(trip?.passenger_sharing_granted))
    : false;

  const watchIdRef = useRef<number | null>(null);
  const latestPositionRef = useRef<{ latitude: number; longitude: number; accuracy: number | null; timestamp: number } | null>(null);
  const lastSentAtRef = useRef(0);
  const [sharingLive, setSharingLive] = useState(false);

  const sendPosition = useCallback(async () => {
    const position = latestPositionRef.current;
    if (!position) return;
    if (Date.now() - position.timestamp > 60000) return;
    const now = Date.now();
    if (now - lastSentAtRef.current < 4000) return;
    lastSentAtRef.current = now;
    try {
      const response = await fetch(
        `/api/transport/trips/${encodeURIComponent(tripId)}/location`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy_m: position.accuracy,
            recorded_at: new Date(position.timestamp).toISOString(),
          }),
        }
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { message?: string; error?: string }
          | null;
        if (mountedRef.current) {
          setSharingError(
            payload?.message ||
              payload?.error ||
              "Your location could not be shared. Sharing will retry automatically."
          );
        }
      } else if (mountedRef.current) {
        setSharingError(null);
      }
    } catch {
      if (mountedRef.current) {
        setSharingError("Your location could not be shared right now. Sharing will retry automatically.");
      }
    }
  }, [tripId]);

  useEffect(() => {
    if (!granted || !canShare) {
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      watchIdRef.current = null;
      latestPositionRef.current = null;
      lastSentAtRef.current = 0;
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const timer = window.setTimeout(() => {
        if (mountedRef.current) {
          setSharingError(
            "This browser does not support GPS location, so your location cannot be shared."
          );
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const id = navigator.geolocation.watchPosition(
      (position) => {
        latestPositionRef.current = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          timestamp: position.timestamp || Date.now(),
        };
        setSharingLive(true);
        void sendPosition();
      },
      (geoError) => {
        if (!mountedRef.current) return;
        if (geoError.code === 1) {
          setSharingError(
            "Location permission was not granted, so your location is not being shared. Allow location access and turn sharing on again, or turn sharing off."
          );
        } else {
          setSharingError("Your GPS position is unavailable right now. Sharing will resume when a fix is available.");
        }
        setSharingLive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    watchIdRef.current = id;
    const interval = window.setInterval(() => {
      void sendPosition();
    }, Math.max(4000, Math.round(settings.trip_update_interval_seconds * 1000)));
    return () => {
      window.clearInterval(interval);
      navigator.geolocation.clearWatch(id);
      if (watchIdRef.current === id) watchIdRef.current = null;
      latestPositionRef.current = null;
      lastSentAtRef.current = 0;
    };
  }, [granted, canShare, sendPosition, settings.trip_update_interval_seconds]);

  const activelySharing = granted && canShare && sharingLive;

  const toggleSharing = async (next: boolean) => {
    setSharingBusy(true);
    setSharingError(null);
    setSharingNotice(null);
    try {
      const response = await fetch(
        `/api/transport/trips/${encodeURIComponent(tripId)}/consent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ granted: next }),
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; granted?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setSharingError(payload?.message || payload?.error || "Your location sharing setting could not be saved.");
        setSharingBusy(false);
        return;
      }
      setGrantOverride({ tripId, granted: Boolean(payload.granted) });
      setSharingNotice(
        payload.granted
          ? "Sharing is on. Your driver can see your live location only while this trip is active. You can stop sharing at any time."
          : "Sharing is off. Your live location has stopped being shared with your driver."
      );
      setSharingBusy(false);
      void loadTrip();
    } catch {
      setSharingError("Your location sharing setting could not be saved. Check your connection and try again.");
      setSharingBusy(false);
    }
  };

  const submitCancel = async () => {
    setCancelBusy(true);
    setCancelError(null);
    try {
      const response = await fetch(
        `/api/transport/trips/${encodeURIComponent(tripId)}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: cancelReason.trim() || null }),
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setCancelError(payload?.message || payload?.error || "The trip could not be cancelled.");
        setCancelBusy(false);
        return;
      }
      setCancelOpen(false);
      setCancelBusy(false);
      void loadTrip();
    } catch {
      setCancelError("The trip could not be cancelled. Check your connection and try again.");
      setCancelBusy(false);
    }
  };

  const submitReport = async (event: React.FormEvent) => {
    event.preventDefault();
    setReportError(null);
    setReportSuccess(null);
    if (reportDescription.trim().length < 5) {
      setReportError("Describe what happened in a few words so the admin team can review it.");
      return;
    }
    setReportBusy(true);
    try {
      const response = await fetch("/api/transport/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: reportCategory,
          description: reportDescription.trim(),
          tripId,
          driverId: trip?.driver?.id ?? null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setReportError(payload?.message || payload?.error || "The report could not be submitted.");
        setReportBusy(false);
        return;
      }
      setReportSuccess("Thank you. Your report was sent to the CITYMarket transport admin team.");
      setReportDescription("");
      setReportBusy(false);
    } catch {
      setReportError("The report could not be submitted. Check your connection and try again.");
      setReportBusy(false);
    }
  };

  const fitPoints = useMemo<LatLngPoint[]>(() => {
    if (!trip) return [];
    const points: LatLngPoint[] = [];
    for (const stop of trip.stops) {
      if (Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)) {
        points.push({ latitude: stop.latitude, longitude: stop.longitude });
      }
    }
    if (trip.driver_location) {
      points.push({
        latitude: trip.driver_location.latitude,
        longitude: trip.driver_location.longitude,
      });
    }
    return points;
  }, [trip]);

  if (loading && !trip) {
    return (
      <div className="rounded-2xl border border-border bg-white p-6 text-sm text-muted shadow-sm">
        Loading trip…
      </div>
    );
  }

  if (!trip) {
    return (
      <div className="space-y-4">
        <FormAlert tone="error">{error ?? "Trip could not be loaded."}</FormAlert>
        <div className="flex flex-wrap gap-3 text-sm font-semibold">
          {forbidden ? (
            <Link href={`/login?next=/transport/trip/${tripId}`} className="text-primary-text underline">
              Sign in with the passenger account that requested this trip
            </Link>
          ) : null}
          <Link href="/transport/passenger-dashboard" className="text-primary-text underline">
            ← My trips
          </Link>
        </div>
      </div>
    );
  }

  const driver = trip.driver;
  const driverLocation = trip.driver_location;
  const driverStale =
    driverLocation !== null &&
    locationAgeSeconds(driverLocation.recorded_at, nowMs) > settings.stale_after_seconds;
  const canCancel = Boolean(status && CANCELLABLE_STATUSES.includes(status));
  const whatsappLink =
    driver?.whatsapp_phone
      ? buildWhatsAppLink(
          driver.whatsapp_phone,
          `Hello ${driver.full_name}, I am ${trip.passenger.name} regarding my CITYMarket trip.`
        )
      : null;
  const stops = trip.stops;
  const lastUpdated = lastUpdatedMs ? formatTime(new Date(lastUpdatedMs).toISOString()) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Trip tracking
            </h1>
            <span
              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${tripStatusTone(status)}`}
            >
              {tripStatusLabel(status)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            Trip {trip.id.slice(0, 8)} · Requested {formatDateTime(trip.requested_at)}
            {lastUpdated ? ` · Updated ${lastUpdated}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTrip()}
            className="rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/50"
          >
            Refresh
          </button>
          <Link
            href="/transport/passenger-dashboard"
            className="rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/50"
          >
            My trips
          </Link>
        </div>
      </div>

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      {status === "CANCELLED" ? (
        <FormAlert tone="warning">
          This trip was cancelled{trip.cancelled_at ? ` on ${formatDateTime(trip.cancelled_at)}` : ""}
          {trip.cancel_reason ? ` — ${trip.cancel_reason}` : "."}
        </FormAlert>
      ) : null}
      {status === "TRIP_COMPLETED" ? (
        <FormAlert tone="success">
          Trip completed{trip.completed_at ? ` on ${formatDateTime(trip.completed_at)}` : ""}. Thank you for using CITYMarket Transport.
        </FormAlert>
      ) : null}
      {status === "REQUESTED" ? (
        <FormAlert tone="info">
          Your trip request is waiting for a verified driver to accept it. Keep
          this page open — it updates automatically.
        </FormAlert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <div className="lg:sticky lg:top-4">
            <MapShell
              className="h-[50vh] min-h-[320px] w-full sm:h-[560px]"
              initialCenter={SIERRA_LEONE_CENTER}
              initialZoom={12}
            >
              <ActiveTripLayer trip={trip} role="passenger" staleAfterSeconds={settings.stale_after_seconds} />
              <MapCamera
                fitPoints={fitPoints.length > 0 ? fitPoints : null}
                fitKey={`${trip.id}|${trip.stops.length}`}
                nonce={recenterNonce}
                padding={64}
              />
              <MapControls onRecenter={() => setRecenterNonce((value) => value + 1)} />
            </MapShell>
            <p className="mt-2 text-xs text-muted">
              {driverLocation
                ? driverStale
                  ? `Driver location is stale (last GPS update ${formatAgeShort(locationAgeSeconds(driverLocation.recorded_at, nowMs))}) and is not shown as live.`
                  : `Driver GPS updated ${formatAgeShort(locationAgeSeconds(driverLocation.recorded_at, nowMs))}.`
                : "The driver's live GPS will appear here once they are sharing location on an accepted trip."}
            </p>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full text-white"
                style={{ backgroundColor: safeColour(trip.category.colour) }}
              >
                <CategoryIcon icon={trip.category.icon} className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Vehicle category
                </p>
                <p className="text-sm font-bold text-foreground">{trip.category.name}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Distance</dt>
                <dd className="font-bold text-foreground">{formatDistanceMeters(trip.total_distance_m)}</dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Est. duration</dt>
                <dd className="font-bold text-foreground">{formatDurationSeconds(trip.total_duration_s)}</dd>
              </div>
            </dl>
            {trip.notes ? (
              <p className="mt-3 rounded-lg bg-gray-50 p-2.5 text-xs text-muted">
                <span className="font-semibold text-foreground">Notes:</span> {trip.notes}
              </p>
            ) : null}
          </section>

          {driver ? (
            <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                Your driver
              </p>
              <h2 className="mt-0.5 text-base font-bold text-foreground">{driver.full_name}</h2>
              <p className="mt-0.5 text-xs text-muted">
                {driver.category_name ?? trip.category.name}
                {driver.registration_number ? ` · ${driver.registration_number}` : ""}
                {driver.verification_status ? ` · ${driver.verification_status}` : ""}
              </p>
              {whatsappLink ? (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#1ebe5a]"
                >
                  Contact driver on WhatsApp
                </a>
              ) : (
                <p className="mt-3 text-xs text-muted">
                  Driver contact is available once the driver is assigned.
                </p>
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-dashed border-border bg-white p-4 text-sm text-muted">
              No driver has accepted your trip yet. A verified driver will
              appear here with their vehicle and WhatsApp contact as soon as
              they accept.
            </section>
          )}

          {canShare ? (
            <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
              <h2 className="text-sm font-bold text-foreground">Share your live location</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Optional. When you turn this on, your GPS position is shared
                with your driver (and authorised transport admins) only while
                this trip is active. It stops automatically when the trip ends
                or you turn it off.
              </p>
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-foreground">
                  {granted ? "Sharing is ON" : "Sharing is OFF"}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleSharing(!granted)}
                  disabled={sharingBusy}
                  className={`rounded-lg px-4 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    granted
                      ? "border border-red-200 bg-white text-red-700 hover:bg-red-50"
                      : "bg-primary text-foreground hover:bg-primary-hover"
                  }`}
                >
                  {sharingBusy
                    ? "Saving…"
                    : granted
                      ? "Stop sharing my location"
                      : "Share my live location"}
                </button>
              </div>
              {granted ? (
                <p className="mt-2 text-xs text-muted" role="status">
                  {activelySharing
                    ? "GPS sharing active — your latest position is being sent."
                    : "Sharing is on — waiting for a GPS fix from this device."}
                </p>
              ) : null}
              {sharingNotice ? (
                <p className="mt-2 text-xs font-medium text-green-800">{sharingNotice}</p>
              ) : null}
              {sharingError ? (
                <div className="mt-2">
                  <FormAlert tone="error">{sharingError}</FormAlert>
                </div>
              ) : null}
            </section>
          ) : (
            <section className="rounded-2xl border border-border bg-gray-50 p-4 text-xs leading-relaxed text-muted">
              Passenger location sharing can only be switched on while a trip is
              active (after a driver accepts and before the trip is completed).
              {(overrideGranted || trip.passenger_sharing_granted) && !active
                ? " Your trip is no longer active, so sharing is automatically off."
                : ""}
            </section>
          )}

          {canCancel ? (
            <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
              {!cancelOpen ? (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="w-full rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-700 transition-colors hover:bg-red-50"
                >
                  Cancel this trip
                </button>
              ) : (
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-foreground">
                    Reason for cancelling (optional)
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(event) => setCancelReason(event.target.value)}
                      maxLength={300}
                      className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-normal focus:border-primary focus:outline-none"
                    />
                  </label>
                  {cancelError ? <FormAlert tone="error">{cancelError}</FormAlert> : null}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void submitCancel()}
                      disabled={cancelBusy}
                      className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                    >
                      {cancelBusy ? "Cancelling…" : "Confirm cancellation"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelOpen(false)}
                      disabled={cancelBusy}
                      className="rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-semibold text-foreground hover:border-primary/50"
                    >
                      Keep trip
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-foreground">Stops</h2>
          <ol className="mt-3 space-y-2">
            {stops.map((stop, index) => {
              const sequence = stop.sequence ?? index;
              const isLast = index === stops.length - 1;
              const label = index === 0 ? "A" : isLast ? "B" : String(sequence + 1);
              const dotColour =
                index === 0 ? "bg-green-600" : isLast ? "bg-red-600" : "bg-foreground";
              const activeStop =
                (status === "TRIP_STARTED" || status === "STOP_REACHED") &&
                sequence === trip.current_stop_sequence;
              return (
                <li
                  key={stop.id ?? `${sequence}-${stop.name}`}
                  className={`flex items-start gap-3 rounded-xl border p-3 ${
                    activeStop ? "border-primary bg-primary-light/40" : "border-border bg-gray-50"
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white ${dotColour}`}
                  >
                    {label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      {stop.name}
                      {activeStop ? (
                        <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                          Current stop
                        </span>
                      ) : null}
                    </p>
                    {stop.description ? (
                      <p className="text-xs text-muted">{stop.description}</p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] text-muted">
                      {Number(stop.latitude).toFixed(5)}, {Number(stop.longitude).toFixed(5)}
                      {stop.arrival_status ? ` · ${stop.arrival_status.replace(/_/g, " ")}` : ""}
                      {stop.arrival_at ? ` · arrived ${formatTime(stop.arrival_at)}` : ""}
                      {stop.completed_at ? ` · completed ${formatTime(stop.completed_at)}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-foreground">Activity timeline</h2>
          {trip.events.length === 0 ? (
            <p className="mt-2 text-xs text-muted">No activity recorded yet.</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {trip.events
                .slice()
                .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
                .map((event, index) => (
                  <li key={`${event.event_type}-${event.created_at}-${index}`} className="flex items-start gap-2 text-xs">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                    <div>
                      <p className="font-semibold text-foreground">
                        {eventTypeLabel(event.event_type)}
                        <span className="ml-1.5 font-normal text-muted">({event.actor_role})</span>
                      </p>
                      <p className="text-[11px] text-muted">{formatDateTime(event.created_at)}</p>
                    </div>
                  </li>
                ))}
            </ol>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
        <h2 className="text-sm font-bold text-foreground">Report an incident</h2>
        <p className="mt-1 text-xs text-muted">
          Report a safety concern, driver behaviour, vehicle problem or fare
          issue to the CITYMarket transport admin team.
        </p>
        <form onSubmit={submitReport} className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-semibold text-muted sm:col-span-1">
            Category
            <select
              value={reportCategory}
              onChange={(event) => setReportCategory(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-normal text-foreground focus:border-primary focus:outline-none"
            >
              {REPORT_CATEGORIES.map((category) => (
                <option key={category.value} value={category.value}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-muted sm:col-span-2">
            What happened?
            <textarea
              value={reportDescription}
              onChange={(event) => setReportDescription(event.target.value)}
              rows={2}
              maxLength={1000}
              className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-normal text-foreground focus:border-primary focus:outline-none"
            />
          </label>
          <div className="sm:col-span-3">
            {reportError ? <FormAlert tone="error">{reportError}</FormAlert> : null}
            {reportSuccess ? <FormAlert tone="success">{reportSuccess}</FormAlert> : null}
            <button
              type="submit"
              disabled={reportBusy}
              className="mt-2 rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/50 disabled:opacity-60"
            >
              {reportBusy ? "Sending report…" : "Submit report"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function safeColour(value: string | null | undefined): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#f97316";
}
