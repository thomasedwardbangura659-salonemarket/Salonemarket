"use client";

import { useEffect, useMemo, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import type { AdminLocationHistory } from "@/lib/transport/types";
import DestinationMarker from "./map/DestinationMarker";
import MapCamera from "./map/MapCamera";
import MapControls from "./map/MapControls";
import MapShell from "./map/MapShell";
import PickupMarker from "./map/PickupMarker";
import RoutePolyline from "./map/RoutePolyline";

function shortTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function AdminLocationHistoryPanel({
  driverId,
  driverName,
  onClose,
}: {
  driverId: string;
  driverName: string;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<AdminLocationHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(
            `/api/transport/admin/location-history?driver_id=${encodeURIComponent(driverId)}&limit=200`,
            { cache: "no-store" }
          );
          const payload = (await response.json().catch(() => null)) as
            | (AdminLocationHistory & { message?: string; error?: string })
            | null;
          if (cancelled) return;
          if (!response.ok || !payload || !Array.isArray(payload.points)) {
            setHistory(null);
            setError(payload?.message || payload?.error || "Location history could not be loaded.");
            setLoading(false);
            return;
          }
          setHistory(payload);
          setError(null);
          setLoading(false);
        } catch {
          if (cancelled) return;
          setHistory(null);
          setError("Could not reach the server. Check your connection and try again.");
          setLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [driverId]);

  const points = useMemo(() => history?.points ?? [], [history]);
  const chronological = useMemo(() => [...points].reverse(), [points]);
  const coordinates = useMemo(
    () =>
      chronological
        .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
        .map((point) => [point.longitude, point.latitude] as [number, number]),
    [chronological]
  );
  const fitPoints = useMemo(
    () =>
      chronological
        .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
        .map((point) => ({ latitude: point.latitude, longitude: point.longitude })),
    [chronological]
  );
  const oldest = chronological[0] ?? null;
  const newest = chronological[chronological.length - 1] ?? null;

  return (
    <section className="rounded-xl border border-border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">Location history — {driverName}</h3>
          <p className="mt-1 text-xs text-muted">
            Retained driver GPS records (most recent {points.length}). This view is recorded in the
            transport audit log.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
        >
          Close history
        </button>
      </div>

      {error ? (
        <div className="mt-3">
          <FormAlert tone="error">{error}</FormAlert>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-muted">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
          Loading location history…
        </div>
      ) : null}

      {!loading && !error && points.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-border bg-gray-50 p-6 text-center text-sm text-muted">
          No location history is stored for this driver yet.
        </div>
      ) : null}

      {!loading && points.length > 0 ? (
        <>
          <div className="relative mt-3 h-[42vh] min-h-[300px] w-full overflow-hidden rounded-2xl border border-border">
            <MapShell
              className="h-full w-full"
              initialCenter={{ latitude: newest?.latitude ?? 8.4657, longitude: newest?.longitude ?? -13.2317 }}
              initialZoom={13}
            >
              <RoutePolyline id="admin-history" coordinates={coordinates} colour="#2563eb" width={4} />
              {oldest ? (
                <PickupMarker
                  id="admin-history-oldest"
                  latitude={oldest.latitude}
                  longitude={oldest.longitude}
                  label="S"
                  title={`Oldest point · ${shortTime(oldest.recorded_at)}`}
                />
              ) : null}
              {newest ? (
                <DestinationMarker
                  id="admin-history-newest"
                  latitude={newest.latitude}
                  longitude={newest.longitude}
                  label="E"
                  title={`Most recent point · ${shortTime(newest.recorded_at)}`}
                />
              ) : null}
              <MapCamera fitPoints={fitPoints} fitKey={`history:${driverId}`} nonce={nonce} padding={48} />
              <MapControls onRecenter={() => setNonce((value) => value + 1)} />
            </MapShell>
          </div>

          <div className="mt-3 max-h-64 overflow-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">Recorded</th>
                  <th className="px-3 py-2 font-semibold">Position</th>
                  <th className="px-3 py-2 font-semibold">Accuracy</th>
                  <th className="px-3 py-2 font-semibold">Speed</th>
                  <th className="px-3 py-2 font-semibold">Sharing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {points.map((point, index) => (
                  <tr key={`${point.recorded_at}-${index}`}>
                    <td className="whitespace-nowrap px-3 py-1.5">{shortTime(point.recorded_at)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">
                      {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">
                      {point.accuracy_m != null ? `${Math.round(point.accuracy_m)} m` : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">
                      {point.speed_mps != null && Number.isFinite(point.speed_mps)
                        ? `${Math.round(point.speed_mps * 3.6)} km/h`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      {point.sharing ? "Sharing" : "Paused"}
                      {point.trip_id ? " · trip" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
