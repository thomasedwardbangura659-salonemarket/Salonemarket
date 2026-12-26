import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import CategoryIcon from "@/components/transport/CategoryIcon";
import TransportDashboardNav from "@/components/transport/TransportDashboardNav";
import { getSessionUser } from "@/lib/auth";
import { isTransportMigrationMissing } from "@/lib/transport/errors";
import { formatDateTime, tripStatusLabel, tripStatusTone } from "@/lib/transport/labels";
import { formatDistanceMeters, formatDurationSeconds } from "@/lib/transport/geo";
import {
  ACTIVE_TRIP_STATUSES,
  type PassengerTripSummary,
} from "@/lib/transport/types";

export const metadata: Metadata = {
  title: "My Trips — CITYMarket Transport",
  description: "See your CITYMarket Transport trips, track active trips live and request new trips.",
};

export const dynamic = "force-dynamic";

export default async function PassengerDashboardPage() {
  const { supabase, user } = await getSessionUser();
  if (!supabase || !user) redirect("/login?next=/transport/passenger-dashboard");

  const { data, error } = await supabase.rpc("transport_passenger_trips");
  const migrationMissing = Boolean(error && isTransportMigrationMissing(error));
  const trips: PassengerTripSummary[] = Array.isArray(data)
    ? (data as PassengerTripSummary[])
    : [];
  const activeTrips = trips.filter((trip) =>
    ACTIVE_TRIP_STATUSES.includes(trip.status) || trip.status === "REQUESTED"
  );
  const pastTrips = trips.filter(
    (trip) => !ACTIVE_TRIP_STATUSES.includes(trip.status) && trip.status !== "REQUESTED"
  );

  const renderTrip = (trip: PassengerTripSummary) => {
    const active = ACTIVE_TRIP_STATUSES.includes(trip.status) || trip.status === "REQUESTED";
    return (
      <li key={trip.id}>
        <Link
          href={`/transport/trip/${trip.id}`}
          className={`block rounded-2xl border bg-white p-4 shadow-sm transition-all hover:border-primary hover:shadow-md ${
            active ? "border-primary/50" : "border-border"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(trip.category_colour) ? trip.category_colour : "#f97316" }}
              >
                <CategoryIcon icon={trip.category_icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground">
                  {trip.pickup_name ?? "Pickup"} → {trip.destination_name ?? "Destination"}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {trip.category_name}
                  {trip.driver_name ? ` · ${trip.driver_name}` : " · No driver yet"}
                  {trip.stop_count > 2 ? ` · ${trip.stop_count} stops` : ""}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {formatDateTime(trip.requested_at)} · {formatDistanceMeters(trip.total_distance_m)} ·{" "}
                  {formatDurationSeconds(trip.total_duration_s)}
                  {trip.passenger_sharing_granted && active ? " · Sharing location" : ""}
                </p>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${tripStatusTone(trip.status)}`}
            >
              {tripStatusLabel(trip.status)}
            </span>
          </div>
        </Link>
      </li>
    );
  };

  return (
    <div className="bg-gray-50 min-h-full">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-foreground/80">
            <Link href="/transport" className="hover:underline">
              ← Transport
            </Link>
          </nav>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Passenger Dashboard
              </h1>
              <p className="mt-1 text-sm text-foreground/90">
                Every trip you requested on CITYMarket Transport. Open a trip to
                track it live.
              </p>
            </div>
            <Link
              href="/transport/trip"
              className="rounded-lg bg-foreground px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-foreground/90"
            >
              + Plan a new trip
            </Link>
          </div>
        </div>
      </section>

      <TransportDashboardNav showSignOut />
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:px-8">
        {migrationMissing ? (
          <FormAlert tone="warning">
            Trips need the latest transport database migration. Apply{" "}
            <code className="font-mono text-xs">supabase/migrations/20261219120000_transport.sql</code>{" "}
            first.
          </FormAlert>
        ) : error ? (
          <FormAlert tone="error">
            Your trips could not be loaded right now. Refresh the page to try again.
          </FormAlert>
        ) : trips.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-white p-6 text-center">
            <p className="text-sm font-semibold text-foreground">You have not requested any trips yet.</p>
            <p className="mt-1 text-sm text-muted">
              Plan a trip with your pickup, stops and destination to request a
              verified CITYMarket driver.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Link
                href="/transport/trip"
                className="rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-foreground hover:bg-primary-hover"
              >
                Plan a trip
              </Link>
              <Link
                href="/transport/find-driver"
                className="rounded-lg border border-border bg-white px-4 py-2.5 text-sm font-bold text-foreground hover:border-primary/50"
              >
                Find a driver
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {activeTrips.length > 0 ? (
              <section>
                <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
                  Active requests &amp; trips
                </h2>
                <ul className="mt-2 space-y-2">{activeTrips.map(renderTrip)}</ul>
              </section>
            ) : null}
            {pastTrips.length > 0 ? (
              <section>
                <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
                  Trip history
                </h2>
                <ul className="mt-2 space-y-2">{pastTrips.map(renderTrip)}</ul>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
