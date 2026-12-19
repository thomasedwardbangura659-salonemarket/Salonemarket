"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import CategoryIcon from "@/components/transport/CategoryIcon";
import MapCamera from "@/components/transport/map/MapCamera";
import MapControls from "@/components/transport/map/MapControls";
import MapShell from "@/components/transport/map/MapShell";
import NearbyDriversLayer from "@/components/transport/map/NearbyDriversLayer";
import {
  SIERRA_LEONE_CENTER,
  formatAgeShort,
  formatDistanceMeters,
  locationAgeSeconds,
} from "@/lib/transport/geo";
import { driverStatusLabel } from "@/lib/transport/labels";
import type {
  DistrictOption,
  NearbyDriver,
  TransportCategory,
  TransportSettings,
} from "@/lib/transport/types";

type GeoState = "idle" | "locating" | "ready" | "denied" | "unavailable" | "unsupported" | "error";
type Scope = "near" | "district";

const RADIUS_OPTIONS_M = [2000, 5000, 10000, 25000, 50000];

function geoErrorMessage(state: GeoState): string | null {
  switch (state) {
    case "denied":
      return "Location permission was not granted. Allow location access for this site in your browser settings, or choose a district instead.";
    case "unavailable":
      return "Your current location could not be determined. Check that device location services are switched on, or choose a district instead.";
    case "unsupported":
      return "This browser does not support GPS location. Choose a district to see drivers there.";
    case "error":
      return "Your location could not be read right now. Try again, or choose a district instead.";
    default:
      return null;
  }
}

export default function FindDriverClient({
  categories,
  districts,
  settings,
  isLoggedIn,
  migrationReady,
}: {
  categories: TransportCategory[];
  districts: DistrictOption[];
  settings: TransportSettings;
  isLoggedIn: boolean;
  migrationReady: boolean;
}) {
  const [scope, setScope] = useState<Scope>("near");
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [geoState, setGeoState] = useState<GeoState>("idle");
  const [districtId, setDistrictId] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [radiusM, setRadiusM] = useState<number>(() => {
    const preferred = settings.default_radius_m;
    const match = RADIUS_OPTIONS_M.find((option) => option >= preferred);
    return Math.min(settings.max_radius_m, match ?? preferred);
  });
  const [outcome, setOutcome] = useState<{
    queryKey: string;
    drivers: NearbyDriver[];
    effectiveRadius: number | null;
    error: string | null;
  } | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [contact, setContact] = useState<{
    driverId: string;
    state: "loading" | "ready" | "error";
    url: string | null;
    error: string | null;
  } | null>(null);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const lastQueryKeyRef = useRef<string>("");

  const maxRadius = Math.max(settings.max_radius_m, 1000);
  const radiusChoices = useMemo(() => {
    const options = RADIUS_OPTIONS_M.filter((option) => option <= maxRadius);
    if (!options.includes(maxRadius)) options.push(maxRadius);
    return options;
  }, [maxRadius]);

  const requestLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoState("unsupported");
      return;
    }
    setGeoState("locating");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setGeoState("ready");
        setScope("near");
      },
      (geoError) => {
        if (geoError.code === 1) setGeoState("denied");
        else if (geoError.code === 2) setGeoState("unavailable");
        else if (geoError.code === 3) setGeoState("error");
        else setGeoState("error");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }, []);

  const queryReady =
    scope === "near" ? coords !== null : districtId !== "";

  const queryKey = useMemo(
    () =>
      [
        scope,
        coords ? `${coords.latitude.toFixed(5)},${coords.longitude.toFixed(5)}` : "",
        districtId,
        selectedCategories.slice().sort().join(","),
        radiusM,
      ].join("|"),
    [scope, coords, districtId, selectedCategories, radiusM]
  );

  useEffect(() => {
    if (!queryReady) return;

    let cancelled = false;
    const controller = new AbortController();
    const key = queryKey;
    const timer = window.setTimeout(async () => {
      setPendingKey(key);
      try {
        let currentRadius = radiusM;
        let result: NearbyDriver[] = [];
        let expandedTo: number | null = null;

        for (let attempt = 0; attempt < 4; attempt += 1) {
          const params = new URLSearchParams();
          if (scope === "near" && coords) {
            params.set("lat", String(coords.latitude));
            params.set("lng", String(coords.longitude));
            params.set("radius", String(currentRadius));
          }
          if (districtId) params.set("district", districtId);
          if (selectedCategories.length) {
            params.set("categories", selectedCategories.join(","));
          }
          const response = await fetch(`/api/transport/drivers?${params.toString()}`, {
            signal: controller.signal,
            cache: "no-store",
          });
          const payload = (await response.json().catch(() => null)) as
            | {
                ok?: boolean;
                drivers?: NearbyDriver[];
                message?: string;
                error?: string;
              }
            | null;
          if (!response.ok || !payload?.ok) {
            throw new Error(payload?.message || payload?.error || "Drivers could not be loaded right now.");
          }
          result = Array.isArray(payload.drivers) ? payload.drivers : [];
          expandedTo = currentRadius;
          if (
            result.length > 0 ||
            scope !== "near" ||
            currentRadius >= maxRadius
          ) {
            break;
          }
          currentRadius = Math.min(maxRadius, currentRadius * 2);
        }

        if (cancelled) return;
        setOutcome({
          queryKey: key,
          drivers: result,
          effectiveRadius: scope === "near" ? expandedTo : null,
          error: null,
        });
        setPendingKey((current) => (current === key ? null : current));
      } catch (fetchError) {
        if (cancelled || (fetchError instanceof DOMException && fetchError.name === "AbortError")) {
          return;
        }
        setOutcome({
          queryKey: key,
          drivers: [],
          effectiveRadius: null,
          error:
            fetchError instanceof Error && fetchError.message
              ? fetchError.message
              : "Drivers could not be loaded right now.",
        });
        setPendingKey((current) => (current === key ? null : current));
      }
    }, lastQueryKeyRef.current === queryKey ? 0 : 250);

    lastQueryKeyRef.current = queryKey;
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [queryKey, queryReady, refreshTick, scope, coords, districtId, selectedCategories, radiusM, maxRadius]);

  useEffect(() => {
    const poll = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        setRefreshTick((value) => value + 1);
      }
    }, 10000);
    const tick = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, []);

  const activeOutcome =
    queryReady && outcome && outcome.queryKey === queryKey ? outcome : null;
  const drivers = useMemo<NearbyDriver[]>(
    () => activeOutcome?.drivers ?? [],
    [activeOutcome]
  );
  const effectiveRadius = activeOutcome?.effectiveRadius ?? null;
  const hasSearched = Boolean(activeOutcome);
  const error = activeOutcome?.error ?? null;
  const loading = queryReady && pendingKey === queryKey;

  const selectedDriver = useMemo(
    () => (selectedId ? drivers.find((driver) => driver.driver_id === selectedId) ?? null : null),
    [drivers, selectedId]
  );
  const contactForSelected =
    contact && selectedDriver && contact.driverId === selectedDriver.driver_id
      ? contact
      : null;

  const toggleCategory = (slug: string) => {
    setSelectedCategories((current) =>
      current.includes(slug)
        ? current.filter((item) => item !== slug)
        : [...current, slug]
    );
  };

  const handleContact = async () => {
    if (!selectedDriver) return;
    if (!isLoggedIn) return;
    const driverId = selectedDriver.driver_id;
    setContact({ driverId, state: "loading", url: null, error: null });
    try {
      const response = await fetch(
        `/api/transport/drivers/${encodeURIComponent(driverId)}/contact`,
        { cache: "no-store" }
      );
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; whatsapp_url?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok || !payload.whatsapp_url) {
        setContact({
          driverId,
          state: "error",
          url: null,
          error:
            payload?.message || payload?.error || "This driver's contact details are not available right now.",
        });
        return;
      }
      setContact({ driverId, state: "ready", url: payload.whatsapp_url, error: null });
      window.open(payload.whatsapp_url, "_blank", "noopener,noreferrer");
    } catch {
      setContact({
        driverId,
        state: "error",
        url: null,
        error: "Could not reach the server. Check your connection and try again.",
      });
    }
  };

  const fitPoints = useMemo(() => {
    const points: { latitude: number; longitude: number }[] = [];
    if (scope === "near" && coords) points.push(coords);
    for (const driver of drivers) {
      points.push({ latitude: driver.latitude, longitude: driver.longitude });
    }
    return points;
  }, [scope, coords, drivers]);

  const fitKey = useMemo(() => {
    const base = `${scope}|${districtId}|${selectedCategories.slice().sort().join(",")}|${radiusM}|${
      coords ? `${coords.latitude.toFixed(5)},${coords.longitude.toFixed(5)}` : ""
    }`;
    return `${base}|${drivers.length > 0 ? "has" : "none"}`;
  }, [scope, districtId, selectedCategories, radiusM, coords, drivers.length]);

  const mapCenter = scope === "near" && coords ? coords : SIERRA_LEONE_CENTER;
  const expandedNote =
    scope === "near" &&
    effectiveRadius !== null &&
    effectiveRadius > radiusM &&
    drivers.length > 0
      ? `No drivers were found within ${formatDistanceMeters(radiusM)}, so the search was widened to ${formatDistanceMeters(effectiveRadius)}.`
      : null;

  const geoMessage = geoErrorMessage(geoState);

  if (!migrationReady) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
        <FormAlert tone="warning">
          Transport needs the latest migration. Apply{" "}
          <code className="font-mono text-xs">supabase/migrations/20261219120000_transport.sql</code>{" "}
          to search for drivers.
        </FormAlert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Find a driver
          </h1>
          <p className="mt-1 text-sm text-muted">
            Online, verified drivers sharing live GPS right now. Old locations
            are never shown as live.
          </p>
        </div>
        <Link
          href="/transport"
          className="text-sm font-semibold text-primary-text hover:underline"
        >
          ← Transport home
        </Link>
      </div>

      {!isLoggedIn ? (
        <div className="mt-4">
          <FormAlert tone="info">
            You can browse live drivers without an account.{" "}
            <Link
              href="/login?next=/transport/find-driver"
              className="font-semibold text-primary-text underline"
            >
              Sign in
            </Link>{" "}
            to see a driver&apos;s WhatsApp contact and start a conversation.
          </FormAlert>
        </div>
      ) : null}

      <section className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-gray-50 p-1">
            <button
              type="button"
              onClick={() => setScope("near")}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                scope === "near" ? "bg-primary text-foreground shadow-sm" : "text-muted hover:text-foreground"
              }`}
            >
              Near my location
            </button>
            <button
              type="button"
              onClick={() => setScope("district")}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                scope === "district" ? "bg-primary text-foreground shadow-sm" : "text-muted hover:text-foreground"
              }`}
            >
              Choose a district
            </button>
          </div>

          {scope === "near" ? (
            <button
              type="button"
              onClick={requestLocation}
              disabled={geoState === "locating"}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
            >
              {geoState === "locating"
                ? "Finding your location…"
                : coords
                  ? "Update my location"
                  : "Use my current location"}
            </button>
          ) : (
            <select
              aria-label="District"
              value={districtId}
              onChange={(event) => setDistrictId(event.target.value)}
              className="rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="">Select a district…</option>
              {districts.map((district) => (
                <option key={district.id} value={district.id}>
                  {district.name} ({district.province})
                </option>
              ))}
            </select>
          )}

          {scope === "near" ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              <span>Within</span>
              <select
                aria-label="Search radius"
                value={radiusM}
                onChange={(event) => setRadiusM(Number(event.target.value))}
                className="rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {radiusChoices.map((option) => (
                  <option key={option} value={option}>
                    {formatDistanceMeters(option)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {scope === "near" && geoMessage ? (
          <p className="mt-2 text-sm text-amber-800" role="status">
            {geoMessage}
          </p>
        ) : null}
        {scope === "near" && coords && geoState === "ready" ? (
          <p className="mt-2 text-xs text-muted">
            Using your GPS position ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}).
            Your position is only used to find nearby drivers and is not stored.
          </p>
        ) : null}

        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Vehicle categories
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategories([])}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategories.length === 0
                  ? "border-primary bg-primary-light text-primary-text"
                  : "border-border bg-white text-muted hover:border-primary/50"
              }`}
            >
              All categories
            </button>
            {categories.map((category) => {
              const active = selectedCategories.includes(category.slug);
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => toggleCategory(category.slug)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "border-primary bg-primary-light text-primary-text"
                      : "border-border bg-white text-muted hover:border-primary/50"
                  }`}
                >
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: category.colour }}
                  >
                    <CategoryIcon icon={category.icon} className="h-2.5 w-2.5" />
                  </span>
                  {category.name}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <div className="mt-5 grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <MapShell
            className="h-[340px] w-full sm:h-[460px]"
            initialCenter={SIERRA_LEONE_CENTER}
            initialZoom={scope === "near" && coords ? 13 : 7.5}
          >
            <NearbyDriversLayer
              drivers={drivers}
              selectedDriverId={selectedId}
              onSelectDriver={(driverId) => {
                setSelectedId(driverId);
              }}
            />
            <MapCamera
              center={mapCenter}
              zoom={scope === "near" && coords ? 13 : undefined}
              fitPoints={drivers.length > 0 ? fitPoints : null}
              fitKey={fitKey}
              nonce={recenterNonce}
            />
            <MapControls
              onRecenter={() => setRecenterNonce((value) => value + 1)}
              onLocate={scope === "near" ? requestLocation : undefined}
              locateLabel="Use my current location"
              locateBusy={geoState === "locating"}
            />
          </MapShell>
        </div>

        <div className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">
              {loading && drivers.length === 0
                ? "Searching…"
                : hasSearched
                  ? `${drivers.length} driver${drivers.length === 1 ? "" : "s"} found`
                  : "Drivers will appear here"}
            </h2>
            <button
              type="button"
              onClick={() => setRefreshTick((value) => value + 1)}
              disabled={!queryReady || loading}
              className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 disabled:opacity-50"
            >
              Refresh
            </button>
          </div>

          {error ? (
            <div className="mt-3">
              <FormAlert tone="error">{error}</FormAlert>
            </div>
          ) : null}
          {expandedNote ? (
            <div className="mt-3">
              <FormAlert tone="info">{expandedNote}</FormAlert>
            </div>
          ) : null}

          {!queryReady ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-white p-4 text-sm leading-relaxed text-muted">
              {scope === "near"
                ? "Choose “Use my current location” and allow location access to see verified drivers near you. You can also switch to “Choose a district” to browse another area."
                : "Select a district to see online, verified drivers there."}
            </div>
          ) : null}

          {queryReady && hasSearched && drivers.length === 0 && !loading && !error ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-white p-4 text-sm leading-relaxed text-muted">
              <p className="font-semibold text-foreground">No drivers are available right now.</p>
              <p className="mt-1">
                {scope === "near"
                  ? `No verified drivers have been live within ${formatDistanceMeters(maxRadius)} recently. Try again shortly, add more vehicle categories, or choose another district.`
                  : "No verified drivers have been live in this district recently. Try again shortly, add more vehicle categories, or choose another district."}
              </p>
            </div>
          ) : null}

          {drivers.length > 0 ? (
            <ul className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {drivers.map((driver) => {
                const selected = driver.driver_id === selectedId;
                const ageSeconds = locationAgeSeconds(driver.last_location_at, nowMs);
                return (
                  <li key={driver.driver_id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(driver.driver_id);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? "border-primary bg-primary-light/60"
                          : "border-border bg-white hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: driver.category_colour }}
                        >
                          <CategoryIcon icon={driver.category_icon} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate text-sm font-bold text-foreground">
                              {driver.display_name}
                            </span>
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-green-900">
                              {driverStatusLabel(driver.verification_status)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {driver.category_name} · {driver.registration_number}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
                            {driver.district_name}
                            {driver.distance_m !== null
                              ? ` · ${formatDistanceMeters(driver.distance_m)} away`
                              : ""}
                            {" · "}
                            <span className={driver.is_live ? "text-green-700" : "text-amber-700"}>
                              {driver.is_live ? "Live" : "Stale"} {formatAgeShort(ageSeconds)}
                            </span>
                          </p>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {selectedDriver ? (
            <div className="mt-4 rounded-2xl border border-primary/40 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Selected driver
                  </p>
                  <h3 className="text-base font-bold text-foreground">
                    {selectedDriver.display_name}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    {selectedDriver.category_name} · {selectedDriver.registration_number}
                    {selectedDriver.vehicle_description
                      ? ` · ${selectedDriver.vehicle_description}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Close driver details"
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-gray-100 hover:text-foreground"
                >
                  ✕
                </button>
              </div>

              {!isLoggedIn ? (
                <div className="mt-3">
                  <FormAlert tone="info">
                    <p className="font-semibold">Sign in to contact this driver</p>
                    <p className="mt-1">
                      Driver WhatsApp numbers are private and only shared with
                      signed-in passengers.{" "}
                      <Link
                        href="/login?next=/transport/find-driver"
                        className="font-semibold text-primary-text underline"
                      >
                        Sign in
                      </Link>
                    </p>
                  </FormAlert>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  <button
                    type="button"
                    onClick={handleContact}
                    disabled={contactForSelected?.state === "loading"}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#1ebe5a] disabled:cursor-not-allowed disabled:opacity-70"
                  >
                    {contactForSelected?.state === "loading" ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        Loading contact…
                      </>
                    ) : (
                      "Contact driver on WhatsApp"
                    )}
                  </button>
                  {contactForSelected?.state === "error" && contactForSelected.error ? (
                    <FormAlert tone="error">{contactForSelected.error}</FormAlert>
                  ) : null}
                  {contactForSelected?.state === "ready" && contactForSelected.url ? (
                    <p className="text-xs text-muted">
                      If WhatsApp did not open automatically,{" "}
                      <a
                        href={contactForSelected.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-primary-text underline"
                      >
                        open WhatsApp to message {selectedDriver.display_name}
                      </a>
                      .
                    </p>
                  ) : null}
                  <p className="text-[11px] leading-relaxed text-muted">
                    Opens WhatsApp directly to the driver&apos;s registered number.
                    Your own number is only visible to the driver when you message them.
                  </p>
                </div>
              )}

              {selectedDriver.category_slug ? (
                <Link
                  href={`/transport/trip?driver=${encodeURIComponent(selectedDriver.driver_id)}&category=${encodeURIComponent(selectedDriver.category_slug)}`}
                  className="mt-3 flex w-full items-center justify-center rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40"
                >
                  Plan a trip with this driver
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
