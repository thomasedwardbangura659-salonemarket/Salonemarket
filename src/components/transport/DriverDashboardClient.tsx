"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import ActiveTripLayer from "@/components/transport/map/ActiveTripLayer";
import MapCamera from "@/components/transport/map/MapCamera";
import MapControls from "@/components/transport/map/MapControls";
import MapShell from "@/components/transport/map/MapShell";
import {
  formatAgeShort,
  formatDistanceMeters,
  formatDurationSeconds,
  isValidCoordinate,
  locationAgeSeconds,
} from "@/lib/transport/geo";
import {
  driverStatusLabel,
  driverStatusTone,
  formatDateTime,
  formatTime,
  tripStatusLabel,
  tripStatusTone,
} from "@/lib/transport/labels";
import { buildWhatsAppLink, formatPhoneForDisplay, normalizePhoneToE164 } from "@/lib/transport/phone";
import {
  DEFAULT_TRANSPORT_SETTINGS,
  type DriverDashboard,
  type TripPayload,
} from "@/lib/transport/types";

type GpsFix = {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  heading: number | null;
  speed_mps: number | null;
  recorded_at: string;
  receivedAt: number;
};

function fixFromPosition(position: GeolocationPosition): GpsFix | null {
  const latitude = position.coords.latitude;
  const longitude = position.coords.longitude;
  if (!isValidCoordinate(latitude, longitude)) return null;
  const timestamp =
    Number.isFinite(position.timestamp) && position.timestamp > 0 ? position.timestamp : Date.now();
  return {
    latitude,
    longitude,
    accuracy_m: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
    heading: Number.isFinite(position.coords.heading) ? position.coords.heading : null,
    speed_mps: Number.isFinite(position.coords.speed) ? position.coords.speed : null,
    recorded_at: new Date(timestamp).toISOString(),
    receivedAt: Date.now(),
  };
}

function geoErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return "Location permission was denied. Allow location access for this site in your browser settings, then try again.";
  }
  if (error.code === 2) {
    return "Your current location is not available. Move to an open area with a clear view of the sky and try again.";
  }
  if (error.code === 3) {
    return "Getting your GPS location took too long. Move to an open area and try again.";
  }
  return "Your current location could not be detected. Check that GPS is switched on and try again.";
}

function nextDriverAction(
  trip: TripPayload
): { action: string; label: string; stopId?: string; hint: string } | null {
  const currentStop = trip.stops.find((stop) => stop.sequence === trip.current_stop_sequence) ?? null;
  switch (trip.status) {
    case "ACCEPTED":
      return {
        action: "en_route",
        label: "Start driving to pickup",
        hint: "Marks the trip as Driver on the way and starts sharing your live location.",
      };
    case "DRIVER_EN_ROUTE":
      return {
        action: "arrived_pickup",
        label: "I have arrived at pickup",
        hint: "Confirm you are at the pickup point.",
      };
    case "ARRIVED_AT_PICKUP":
      return {
        action: "start_trip",
        label: "Start trip",
        hint: "Confirm the passenger is on board and the trip begins.",
      };
    case "TRIP_STARTED":
      return {
        action: "arrive_stop",
        label: currentStop ? `Arrived at ${currentStop.name}` : "Arrived at next stop",
        stopId: currentStop?.id,
        hint: "Confirm arrival at the next stop on the route.",
      };
    case "STOP_REACHED": {
      if (!currentStop) return null;
      if (currentStop.stop_type === "destination") {
        return {
          action: "complete_trip",
          label: "Complete trip",
          stopId: currentStop.id,
          hint: "Marks the trip as completed at the final destination.",
        };
      }
      return {
        action: "complete_stop",
        label: `Stop complete — continue to the next stop`,
        stopId: currentStop.id,
        hint: "Records the stop time and moves to the next stop.",
      };
    }
    default:
      return null;
  }
}

function DriverLoginCard({ onSignedIn }: { onSignedIn: () => void }) {
  const [step, setStep] = useState<"details" | "code">("details");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [verifiedPhone, setVerifiedPhone] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [devNotice, setDevNotice] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError("Enter the full name you registered with.");
      return;
    }
    const normalized = normalizePhoneToE164(phone);
    if (!normalized) {
      setError("Enter a valid WhatsApp number, for example 076 123 456 or +232 76 123 456.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/transport/driver/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName.trim(), phone: normalized }),
      });
      const payload = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            phone?: string;
            expires_at?: string;
            dev_code?: string;
            dev_notice?: string;
            message?: string;
            error?: string;
          }
        | null;
      if (!response.ok || !payload?.ok) {
        setError(payload?.message || payload?.error || "A verification code could not be sent.");
        setBusy(false);
        return;
      }
      setVerifiedPhone(payload.phone ?? normalized);
      setDevCode(payload.dev_code ?? null);
      setDevNotice(payload.dev_notice ?? null);
      setExpiresAt(payload.expires_at ?? null);
      setCode("");
      setStep("code");
      setBusy(false);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = code.trim();
    if (!/^[0-9]{6}$/.test(trimmed)) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/transport/driver/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: verifiedPhone || phone, code: trimmed }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string; attempts_remaining?: number }
        | null;
      if (!response.ok || !payload?.ok) {
        const base = payload?.message || payload?.error || "Invalid or expired verification code.";
        const extra =
          typeof payload?.attempts_remaining === "number"
            ? ` (${payload.attempts_remaining} attempt${payload.attempts_remaining === 1 ? "" : "s"} remaining)`
            : "";
        setError(`${base}${extra}`);
        setBusy(false);
        return;
      }
      setBusy(false);
      onSignedIn();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
      <h2 className="text-base font-bold text-foreground">Driver sign in</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        Sign in with the full name and WhatsApp number you registered as a
        driver. For your security we send a one-time code to your WhatsApp
        number — your name and number alone never unlock the dashboard.
      </p>

      {error ? (
        <div className="mt-3" role="alert">
          <FormAlert tone="error">{error}</FormAlert>
        </div>
      ) : null}

      {step === "details" ? (
        <form onSubmit={requestCode} className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
              Full name
            </span>
            <input
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              maxLength={120}
              autoComplete="name"
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
              Registered WhatsApp number
            </span>
            <input
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="076 123 456 or +232 76 123 456"
              autoComplete="tel"
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                Sending code…
              </>
            ) : (
              "Send one-time code"
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={verifyCode} className="mt-4 space-y-3">
          <div className="rounded-lg border border-border bg-gray-50 px-3 py-2 text-xs leading-relaxed text-muted">
            A 6-digit code was created for{" "}
            <span className="font-semibold text-foreground">
              {verifiedPhone ? formatPhoneForDisplay(verifiedPhone) : phone}
            </span>
            {expiresAt ? ` and expires at ${formatTime(expiresAt)}.` : "."}
          </div>
          {devNotice ? (
            <FormAlert tone="info">
              {devNotice}
              {devCode ? (
                <span className="mt-1 block font-mono text-lg font-bold tracking-widest text-foreground">
                  {devCode}
                </span>
              ) : null}
            </FormAlert>
          ) : null}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
              6-digit verification code
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              maxLength={6}
              autoComplete="one-time-code"
              placeholder="••••••"
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-center text-lg font-bold tracking-[0.4em] text-foreground focus:border-primary focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                Verifying…
              </>
            ) : (
              "Verify & sign in"
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setStep("details");
              setCode("");
              setError(null);
            }}
            disabled={busy}
            className="w-full rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Use a different name or number
          </button>
        </form>
      )}

      <p className="mt-4 text-xs leading-relaxed text-muted">
        Not registered yet?{" "}
        <Link href="/transport/become-driver" className="font-semibold text-primary-text underline">
          Register as a driver
        </Link>
        . Every driver is verified by an administrator before appearing to
        passengers.
      </p>
    </section>
  );
}

export default function DriverDashboardClient({ migrationReady }: { migrationReady: boolean }) {
  const [dashboard, setDashboard] = useState<DriverDashboard | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadBusy, setLoadBusy] = useState(false);

  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [gpsFix, setGpsFix] = useState<GpsFix | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fixRef = useRef<GpsFix | null>(null);
  const publishBusyRef = useRef(false);

  const loadDashboard = useCallback(async (options?: { silent?: boolean }) => {
    try {
      const response = await fetch("/api/transport/driver/session", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | (DriverDashboard & { ok?: boolean; message?: string; error?: string })
        | null;
      if (!response.ok || !payload || typeof payload.authenticated !== "boolean") {
        if (!options?.silent) {
          setLoadError(
            payload?.message || payload?.error || "Your driver dashboard could not be loaded."
          );
        }
        return;
      }
      setDashboard(payload);
      setLoadError(null);
    } catch {
      if (!options?.silent) {
        setLoadError("Could not reach the server. Check your connection and try again.");
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(tick);
  }, []);

  const authenticated = dashboard?.authenticated === true;
  const driver = dashboard?.driver ?? null;
  const vehicle = dashboard?.vehicle ?? null;
  const location = dashboard?.location ?? null;
  const availability = dashboard?.availability ?? null;
  const today = dashboard?.today ?? null;
  const openRequests = dashboard?.open_requests ?? [];
  const activeTrip = dashboard?.active_trip ?? null;
  const recentTrips = dashboard?.recent_trips ?? [];
  const settings = dashboard?.settings ?? DEFAULT_TRANSPORT_SETTINGS;
  const verified = driver?.status === "verified";
  const isOnline = authenticated && verified && Boolean(availability?.is_online);
  const activeTripId = activeTrip?.id ?? null;

  useEffect(() => {
    if (!authenticated) return;
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadDashboard({ silent: true });
      }
    }, 5000);
    return () => window.clearInterval(interval);
  }, [authenticated, loadDashboard]);

  useEffect(() => {
    if (!isOnline) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const timer = window.setTimeout(() => {
        setGpsError(
          "GPS is not supported in this browser. Use an up-to-date browser on a phone with location services."
        );
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (cancelled) return;
        const next = fixFromPosition(position);
        if (!next) {
          setGpsError("The device returned an invalid GPS position. Move to an open area.");
          return;
        }
        fixRef.current = next;
        setGpsFix(next);
        setGpsError(null);
      },
      (error) => {
        if (cancelled) return;
        setGpsError(geoErrorMessage(error));
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      fixRef.current = null;
    };
  }, [isOnline]);

  const publishIntervalSeconds = activeTripId
    ? Math.max(3, settings.trip_update_interval_seconds)
    : Math.max(5, settings.online_update_interval_seconds);

  useEffect(() => {
    if (!isOnline) return;
    const publish = async () => {
      if (publishBusyRef.current) return;
      const fix = fixRef.current;
      if (!fix) return;
      if (Date.now() - fix.receivedAt > 60000) return;
      publishBusyRef.current = true;
      try {
        const response = await fetch("/api/transport/driver/location", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: fix.latitude,
            longitude: fix.longitude,
            accuracy_m: fix.accuracy_m,
            heading: fix.heading,
            speed_mps: fix.speed_mps,
            recorded_at: fix.recorded_at,
            sharing: true,
          }),
        });
        const payload = (await response.json().catch(() => null)) as
          | { ok?: boolean; message?: string; error?: string }
          | null;
        if (response.ok && payload?.ok) {
          setPublishError(null);
        } else if (response.status === 401) {
          void loadDashboard();
        } else if (response.status === 403) {
          void loadDashboard({ silent: true });
        } else if (response.status !== 429) {
          setPublishError(
            payload?.message || payload?.error || "Your location could not be shared."
          );
        }
      } catch {
        // Transient network failure; the next heartbeat retries automatically.
      } finally {
        publishBusyRef.current = false;
      }
    };
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void publish();
      }
    }, publishIntervalSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [isOnline, publishIntervalSeconds, loadDashboard]);

  const handleGoOnline = () => {
    setOnlineError(null);
    setPublishError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setOnlineError(
        "GPS is not supported in this browser. Use an up-to-date browser on a phone with location services."
      );
      return;
    }
    setOnlineBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const fix = fixFromPosition(position);
        if (!fix) {
          setOnlineBusy(false);
          setOnlineError(
            "The device returned an invalid GPS position. Move to an open area and try again."
          );
          return;
        }
        fixRef.current = fix;
        setGpsFix(fix);
        setGpsError(null);
        void (async () => {
          try {
            const response = await fetch("/api/transport/driver/online", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                latitude: fix.latitude,
                longitude: fix.longitude,
                accuracy_m: fix.accuracy_m,
                heading: fix.heading,
                speed_mps: fix.speed_mps,
                recorded_at: fix.recorded_at,
              }),
            });
            const payload = (await response.json().catch(() => null)) as
              | { ok?: boolean; message?: string; error?: string }
              | null;
            if (!response.ok || !payload?.ok) {
              setOnlineError(payload?.message || payload?.error || "You could not go online right now.");
              setOnlineBusy(false);
              return;
            }
            await loadDashboard({ silent: true });
            setOnlineBusy(false);
          } catch {
            setOnlineError("Could not reach the server. Check your connection and try again.");
            setOnlineBusy(false);
          }
        })();
      },
      (error) => {
        setOnlineBusy(false);
        setOnlineError(geoErrorMessage(error));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const handleGoOffline = async () => {
    setOnlineError(null);
    setOnlineBusy(true);
    try {
      const response = await fetch("/api/transport/driver/offline", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setOnlineError(payload?.message || payload?.error || "You could not go offline right now.");
        setOnlineBusy(false);
        return;
      }
      fixRef.current = null;
      setGpsFix(null);
      setGpsError(null);
      setPublishError(null);
      await loadDashboard({ silent: true });
      setOnlineBusy(false);
    } catch {
      setOnlineError("Could not reach the server. Check your connection and try again.");
      setOnlineBusy(false);
    }
  };

  const acceptTrip = async (tripId: string) => {
    setActionError(null);
    setActionBusy(`accept:${tripId}`);
    try {
      const response = await fetch("/api/transport/driver/trips/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trip_id: tripId }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; status?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload || typeof payload.id !== "string") {
        setActionError(payload?.message || payload?.error || "This trip could not be accepted.");
        setActionBusy(null);
        return;
      }
      await loadDashboard({ silent: true });
      setActionBusy(null);
    } catch {
      setActionError("Could not reach the server. Check your connection and try again.");
      setActionBusy(null);
    }
  };

  const runTripAction = async (action: string, stopId?: string) => {
    if (!activeTripId) return;
    setActionError(null);
    setActionBusy(action);
    try {
      const response = await fetch("/api/transport/driver/trips/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trip_id: activeTripId, action, stop_id: stopId }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; status?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload || typeof payload.id !== "string") {
        setActionError(payload?.message || payload?.error || "This trip update could not be applied.");
        setActionBusy(null);
        return;
      }
      await loadDashboard({ silent: true });
      setActionBusy(null);
    } catch {
      setActionError("Could not reach the server. Check your connection and try again.");
      setActionBusy(null);
    }
  };

  const submitCancel = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeTripId) return;
    setActionError(null);
    setActionBusy("cancel_trip");
    try {
      const response = await fetch(`/api/transport/trips/${activeTripId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason.trim() || null }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; status?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        setActionError(payload?.message || payload?.error || "The trip could not be cancelled.");
        setActionBusy(null);
        return;
      }
      setCancelOpen(false);
      setCancelReason("");
      await loadDashboard({ silent: true });
      setActionBusy(null);
    } catch {
      setActionError("Could not reach the server. Check your connection and try again.");
      setActionBusy(null);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/transport/driver/logout", { method: "POST" });
    } catch {
      // Clearing local state below still signs the driver out of this screen.
    }
    fixRef.current = null;
    setGpsFix(null);
    setGpsError(null);
    setOnlineError(null);
    setPublishError(null);
    setActionError(null);
    await loadDashboard();
  };

  const refreshNow = async () => {
    setLoadError(null);
    setLoadBusy(true);
    await loadDashboard();
    setLoadBusy(false);
  };

  const tripMapPoints = useMemo(() => {
    if (!activeTrip) return [];
    const points = activeTrip.stops.map((stop) => ({
      latitude: stop.latitude,
      longitude: stop.longitude,
    }));
    if (
      activeTrip.driver_location &&
      isValidCoordinate(activeTrip.driver_location.latitude, activeTrip.driver_location.longitude)
    ) {
      points.push({
        latitude: activeTrip.driver_location.latitude,
        longitude: activeTrip.driver_location.longitude,
      });
    } else if (gpsFix) {
      points.push({ latitude: gpsFix.latitude, longitude: gpsFix.longitude });
    }
    return points;
  }, [activeTrip, gpsFix]);

  if (!migrationReady) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <FormAlert tone="warning">
          Transport needs the latest database migration. Apply{" "}
          <code className="font-mono text-xs">supabase/migrations/20261219120000_transport.sql</code>{" "}
          to enable the driver dashboard.
        </FormAlert>
      </div>
    );
  }

  if (dashboard === null) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-border bg-white p-6 text-center shadow-sm">
          {loadError ? (
            <>
              <FormAlert tone="error">{loadError}</FormAlert>
              <button
                type="button"
                onClick={() => void refreshNow()}
                className="mt-4 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                Try again
              </button>
            </>
          ) : (
            <p className="flex items-center justify-center gap-2 text-sm text-muted">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
              Loading driver dashboard…
            </p>
          )}
        </div>
      </div>
    );
  }

  if (!dashboard.authenticated || !driver) {
    return (
      <div className="mx-auto max-w-xl px-4 py-6 sm:px-6 sm:py-8">
        {loadError ? (
          <div className="mb-4">
            <FormAlert tone="error">{loadError}</FormAlert>
          </div>
        ) : null}
        <DriverLoginCard onSignedIn={() => void loadDashboard()} />
      </div>
    );
  }

  const nextAction = activeTrip ? nextDriverAction(activeTrip) : null;
  const driverGpsAgeSeconds = gpsFix ? Math.round((nowMs - gpsFix.receivedAt) / 1000) : null;
  const sharedLocationAge = location?.recorded_at
    ? locationAgeSeconds(location.recorded_at, nowMs)
    : null;
  const canDriverCancel =
    activeTrip !== null &&
    ["ACCEPTED", "DRIVER_EN_ROUTE", "ARRIVED_AT_PICKUP"].includes(activeTrip.status);

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              CITYMarket Transport · Driver
            </p>
            <h1 className="mt-1 text-xl font-bold text-foreground">{driver.full_name}</h1>
            <p className="mt-1 text-sm text-muted">
              {vehicle
                ? `${vehicle.category_name} · ${vehicle.registration_number}`
                : "No vehicle on file"}
              {" · "}
              {driver.district_name}
            </p>
            <p className="mt-1 text-xs text-muted">
              WhatsApp {formatPhoneForDisplay(driver.whatsapp_phone)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${driverStatusTone(driver.status)}`}
            >
              {driverStatusLabel(driver.status)}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void refreshNow()}
                disabled={loadBusy}
                className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 disabled:opacity-60"
              >
                {loadBusy ? "Refreshing…" : "Refresh"}
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-red-300 hover:text-red-700"
              >
                Log out
              </button>
            </div>
          </div>
        </div>
      </section>

      {!verified ? (
        <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Verification</h2>
          {driver.status === "pending" ? (
            <div className="mt-3 space-y-3">
              <FormAlert tone="info">
                Your driver registration is waiting for administrator verification.
                You cannot go online or receive trip requests until your face
                photograph and vehicle are approved.
              </FormAlert>
              <p className="text-sm leading-relaxed text-muted">
                Registration submitted {formatDateTime(driver.created_at)}. You can
                close this page and come back later — sign in with your name and
                WhatsApp number to check your status.
              </p>
            </div>
          ) : null}
          {driver.status === "rejected" ? (
            <div className="mt-3 space-y-3">
              <FormAlert tone="error">
                Your driver registration was not approved.
                {driver.status_note ? ` Reviewer note: ${driver.status_note}` : ""}
              </FormAlert>
              <p className="text-sm leading-relaxed text-muted">
                Contact CITYMarket support if you believe this was a mistake.
              </p>
            </div>
          ) : null}
          {driver.status === "suspended" ? (
            <div className="mt-3 space-y-3">
              <FormAlert tone="error">
                Your driver account is suspended.
                {driver.status_note ? ` Note: ${driver.status_note}` : ""}
              </FormAlert>
              <p className="text-sm leading-relaxed text-muted">
                You cannot go online or accept trips while suspended. Contact
                CITYMarket support for a review.
              </p>
            </div>
          ) : null}
          <dl className="mt-4 grid gap-2 text-xs text-muted sm:grid-cols-2">
            <div>
              <dt className="font-semibold uppercase tracking-wide">Verification status</dt>
              <dd className="mt-0.5 text-foreground">
                {dashboard.verification?.status ?? "pending"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase tracking-wide">Residential address</dt>
              <dd className="mt-0.5 text-foreground">{driver.residential_address}</dd>
            </div>
          </dl>
        </section>
      ) : (
        <>
          <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-foreground">Availability</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {isOnline
                    ? "You are online. Your vehicle and live GPS location are shown to passengers near you."
                    : "Go online to appear on the live map and receive trip requests. Your GPS location is only shared while you are online."}
                </p>
              </div>
              {isOnline ? (
                <button
                  type="button"
                  onClick={() => void handleGoOffline()}
                  disabled={onlineBusy}
                  className="flex min-w-[160px] items-center justify-center gap-2 rounded-xl bg-foreground px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {onlineBusy ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Going offline…
                    </>
                  ) : (
                    "GO OFFLINE"
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleGoOnline}
                  disabled={onlineBusy}
                  className="flex min-w-[160px] items-center justify-center gap-2 rounded-xl bg-green-600 px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {onlineBusy ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Getting GPS…
                    </>
                  ) : (
                    "GO ONLINE"
                  )}
                </button>
              )}
            </div>

            {onlineError ? (
              <div className="mt-3">
                <FormAlert tone="error">{onlineError}</FormAlert>
              </div>
            ) : null}
            {publishError ? (
              <div className="mt-3">
                <FormAlert tone="error">{publishError}</FormAlert>
              </div>
            ) : null}
            {isOnline && gpsError ? (
              <div className="mt-3">
                <FormAlert tone="warning">{gpsError}</FormAlert>
              </div>
            ) : null}

            <dl className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="rounded-xl bg-green-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Accepted today</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground">{today?.accepted_trips ?? 0}</dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Completed today</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground">{today?.completed_trips ?? 0}</dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Cancelled today</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground">{today?.cancelled_trips ?? 0}</dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-2.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Active trips</dt>
                <dd className="mt-0.5 text-lg font-bold text-foreground">{today?.active_trips ?? 0}</dd>
              </div>
            </dl>

            <div className="mt-4 grid gap-2 rounded-xl border border-border bg-gray-50 p-3 text-xs sm:grid-cols-3">
              <div>
                <p className="font-semibold uppercase tracking-wide text-muted">Status</p>
                <p className={`mt-0.5 font-bold ${isOnline ? "text-green-700" : "text-foreground"}`}>
                  {isOnline ? "Online" : "Offline"}
                </p>
                {isOnline && availability?.online_since ? (
                  <p className="mt-0.5 text-muted">Since {formatTime(availability.online_since)}</p>
                ) : null}
              </div>
              <div>
                <p className="font-semibold uppercase tracking-wide text-muted">Device GPS</p>
                {!isOnline ? (
                  <p className="mt-0.5 text-muted">Starts when you go online</p>
                ) : gpsFix ? (
                  <p className="mt-0.5 text-foreground">
                    ±{gpsFix.accuracy_m !== null ? `${Math.round(gpsFix.accuracy_m)} m` : "—"} ·{" "}
                    {formatAgeShort(driverGpsAgeSeconds)}
                  </p>
                ) : (
                  <p className="mt-0.5 text-amber-800">Waiting for GPS fix…</p>
                )}
              </div>
              <div>
                <p className="font-semibold uppercase tracking-wide text-muted">Last shared with passengers</p>
                <p className="mt-0.5 text-foreground">
                  {location?.recorded_at
                    ? `${formatTime(location.recorded_at)} · ${formatAgeShort(sharedLocationAge)}`
                    : "Not shared yet"}
                </p>
                {location && !location.sharing ? (
                  <p className="mt-0.5 text-muted">Sharing is currently off.</p>
                ) : null}
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              Location is published about every {publishIntervalSeconds} seconds
              while online{activeTripId ? " during an active trip" : ""}. Keep this
              page open and the screen awake: browsers pause location updates when
              the screen is locked, and your availability expires automatically if
              updates stop.
            </p>
          </section>

          {activeTrip ? (
            <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-foreground">Active trip</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Trip {activeTrip.id.slice(0, 8)} · requested {formatDateTime(activeTrip.requested_at)}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${tripStatusTone(activeTrip.status)}`}>
                  {tripStatusLabel(activeTrip.status)}
                </span>
              </div>

              <div className="mt-3 overflow-hidden rounded-xl border border-border">
                <MapShell
                  className="h-[42vh] min-h-[280px] w-full sm:h-[420px]"
                  interactive={false}
                >
                  <ActiveTripLayer
                    trip={activeTrip}
                    role="driver"
                    staleAfterSeconds={settings.stale_after_seconds}
                  />
                  <MapCamera
                    fitPoints={tripMapPoints.length > 0 ? tripMapPoints : null}
                    fitKey={`${activeTrip.id}|${activeTrip.stops.length}|${activeTrip.status}`}
                    nonce={recenterNonce}
                    padding={56}
                  />
                  <MapControls onRecenter={() => setRecenterNonce((value) => value + 1)} />
                </MapShell>
              </div>

              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Passenger</p>
                  <p className="mt-0.5 font-bold text-foreground">{activeTrip.passenger.name}</p>
                  {activeTrip.passenger.phone ? (
                    <a
                      href={buildWhatsAppLink(
                        activeTrip.passenger.phone,
                        `Hello ${activeTrip.passenger.name}, this is ${driver.full_name} your CITYMarket driver.`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center rounded-lg bg-[#25D366] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1ebe5a]"
                    >
                      WhatsApp {formatPhoneForDisplay(activeTrip.passenger.phone)}
                    </a>
                  ) : null}
                  {activeTrip.notes ? (
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                      Notes: {activeTrip.notes}
                    </p>
                  ) : null}
                </div>
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">Route</p>
                  <p className="mt-0.5 font-bold text-foreground">
                    {formatDistanceMeters(activeTrip.total_distance_m)} ·{" "}
                    {formatDurationSeconds(activeTrip.total_duration_s)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {activeTrip.category.name} · {activeTrip.stops.length} stops · road route via{" "}
                    {activeTrip.route_provider}
                  </p>
                  {activeTrip.passenger_sharing_granted ? (
                    <p className="mt-1 text-xs font-medium text-green-800">
                      Passenger is sharing their location for this trip.
                    </p>
                  ) : null}
                </div>
              </div>

              <ol className="mt-3 space-y-1.5">
                {activeTrip.stops.map((stop, index) => {
                  const sequence = stop.sequence ?? index;
                  const isCurrent = sequence === activeTrip.current_stop_sequence;
                  const label =
                    index === 0
                      ? "A"
                      : index === activeTrip.stops.length - 1
                        ? "B"
                        : String(index + 1);
                  const arrived = stop.arrival_at
                    ? `arrived ${formatTime(stop.arrival_at)}`
                    : stop.arrival_status === "arrived"
                      ? "arrived"
                      : null;
                  const completed = stop.completed_at ? `completed ${formatTime(stop.completed_at)}` : null;
                  return (
                    <li
                      key={stop.id ?? sequence}
                      className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                        isCurrent
                          ? "border-primary bg-primary-light/50"
                          : "border-border bg-white"
                      }`}
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-foreground text-[10px] font-bold text-white">
                        {label}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-foreground">{stop.name}</span>
                        {stop.description ? (
                          <span className="block text-muted">{stop.description}</span>
                        ) : null}
                        <span className="mt-0.5 block text-[11px] text-muted">
                          {[arrived, completed].filter(Boolean).join(" · ") || "Pending"}
                          {isCurrent ? " · current stop" : ""}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>

              {actionError ? (
                <div className="mt-3">
                  <FormAlert tone="error">{actionError}</FormAlert>
                </div>
              ) : null}

              {nextAction ? (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => void runTripAction(nextAction.action, nextAction.stopId)}
                    disabled={actionBusy !== null}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {actionBusy === nextAction.action ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                        Updating trip…
                      </>
                    ) : (
                      nextAction.label
                    )}
                  </button>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{nextAction.hint}</p>
                </div>
              ) : null}

              {canDriverCancel ? (
                <div className="mt-4 border-t border-border pt-3">
                  {!cancelOpen ? (
                    <button
                      type="button"
                      onClick={() => setCancelOpen(true)}
                      className="text-xs font-semibold text-red-700 underline"
                    >
                      Cancel this trip
                    </button>
                  ) : (
                    <form onSubmit={submitCancel} className="space-y-2">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-muted">
                        Reason for cancelling (optional)
                      </label>
                      <textarea
                        value={cancelReason}
                        onChange={(event) => setCancelReason(event.target.value)}
                        rows={2}
                        maxLength={300}
                        className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={actionBusy !== null}
                          className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                        >
                          {actionBusy === "cancel_trip" ? "Cancelling…" : "Confirm cancellation"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelOpen(false);
                            setCancelReason("");
                          }}
                          disabled={actionBusy !== null}
                          className="rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 disabled:opacity-60"
                        >
                          Keep trip
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : null}
            </section>
          ) : (
            <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-foreground">Open trip requests</h2>
                <span className="text-xs text-muted">{openRequests.length} waiting</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Requests for your vehicle category appear here. You must be online
                to accept a trip.
              </p>
              {actionError ? (
                <div className="mt-3">
                  <FormAlert tone="error">{actionError}</FormAlert>
                </div>
              ) : null}
              {openRequests.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-border bg-gray-50 px-3 py-4 text-center text-xs text-muted">
                  No open trip requests right now. Stay online to receive requests.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {openRequests.map((request) => (
                    <li key={request.id} className="rounded-xl border border-border bg-white p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-foreground">{request.passenger_name}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            Requested {formatDateTime(request.requested_at)}
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                          {tripStatusLabel(request.status)}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 text-xs text-foreground">
                        <p>
                          <span className="font-semibold text-muted">Pickup:</span>{" "}
                          {request.pickup?.name ?? "—"}
                        </p>
                        <p>
                          <span className="font-semibold text-muted">Destination:</span>{" "}
                          {request.destination?.name ?? "—"}
                        </p>
                        <p className="text-muted">
                          {formatDistanceMeters(request.total_distance_m)} ·{" "}
                          {formatDurationSeconds(request.total_duration_s)} · {request.stop_count} stop
                          {request.stop_count === 1 ? "" : "s"}
                        </p>
                        {request.notes ? <p className="text-muted">Notes: {request.notes}</p> : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void acceptTrip(request.id)}
                        disabled={actionBusy !== null || !isOnline}
                        className="mt-3 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {actionBusy === `accept:${request.id}`
                          ? "Accepting…"
                          : isOnline
                            ? "Accept trip"
                            : "Go online to accept"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
            <h2 className="text-base font-bold text-foreground">Recent trips</h2>
            {recentTrips.length === 0 ? (
              <p className="mt-2 text-xs text-muted">No completed or cancelled trips yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {recentTrips.map((trip) => (
                  <li key={trip.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">
                        {trip.pickup_name ?? "Pickup"} → {trip.destination_name ?? "Destination"}
                      </p>
                      <p className="mt-0.5 text-muted">
                        {trip.passenger_name} ·{" "}
                        {formatDateTime(trip.completed_at ?? trip.cancelled_at ?? trip.requested_at)}
                      </p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${tripStatusTone(trip.status)}`}>
                      {tripStatusLabel(trip.status)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
