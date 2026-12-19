import type { Metadata } from "next";
import Link from "next/link";
import CategoryIcon from "@/components/transport/CategoryIcon";
import { FormAlert } from "@/components/account/FormAlert";
import { getSessionUser } from "@/lib/auth";
import { getFounderState } from "@/lib/founder";
import { getTransportBootstrap } from "@/lib/transport/data";

export const metadata: Metadata = {
  title: "Transport — CITYMarket",
  description:
    "Find verified drivers near you, request a trip with a road route across Sierra Leone, or register as a CITYMarket driver.",
};

export const dynamic = "force-dynamic";

export default async function TransportPage() {
  const [bootstrap, { user }, { isFounder }] = await Promise.all([
    getTransportBootstrap(),
    getSessionUser(),
    getFounderState(),
  ]);

  const { categories, migrationReady } = bootstrap;

  return (
    <div className="bg-gray-50">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground/80">
            CITYMarket Transport
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Find a verified driver. Get moving.
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-foreground sm:text-lg">
            See live drivers near you on the map, contact them on WhatsApp once
            you are signed in, and plan multi-stop trips with real road routes
            anywhere in Sierra Leone — bikes, kekeh, minibus, taxi, vans,
            lorries and trucks.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/transport/find-driver"
              className="rounded-lg bg-foreground px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-foreground/90"
            >
              Find a driver near you
            </Link>
            <Link
              href="/transport/trip"
              className="rounded-lg bg-white px-5 py-3 text-sm font-semibold text-foreground shadow-sm transition-colors hover:bg-gray-50"
            >
              Plan a trip
            </Link>
            <Link
              href="/transport/become-driver"
              className="rounded-lg border border-foreground/30 bg-white/70 px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-white"
            >
              Become a driver
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {!migrationReady ? (
          <FormAlert tone="warning">
            Transport needs the latest database migration. Apply{" "}
            <code className="font-mono text-xs">
              supabase/migrations/20261219120000_transport.sql
            </code>{" "}
            to enable driver registration, live locations and trips.
          </FormAlert>
        ) : null}

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            href="/transport/find-driver"
            className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">
              📍
            </span>
            <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
              Find a driver
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Live GPS map of online, verified drivers near your location or in
              another district. Filter by vehicle category. Contact on WhatsApp
              after signing in.
            </p>
          </Link>
          <Link
            href="/transport/trip"
            className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">
              🧭
            </span>
            <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
              Plan a trip
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Pickup, stops and destination with a real road route, distance,
              duration and ETA. Sign in to request and track your trip live.
            </p>
          </Link>
          <Link
            href="/transport/become-driver"
            className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">
              🚗
            </span>
            <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
              Become a driver
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              One-time registration with your face photo and vehicle photo.
              CITYMarket admins verify every driver before going online.
            </p>
          </Link>
          <Link
            href="/transport/driver-dashboard"
            className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">
              🟢
            </span>
            <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
              Driver dashboard
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Sign in with your name and WhatsApp number plus a one-time code.
              Go online to share GPS, accept trips and update each stop.
            </p>
          </Link>
          <Link
            href="/transport/passenger-dashboard"
            className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
          >
            <span className="text-2xl" aria-hidden="true">
              🧾
            </span>
            <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
              My trips
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {user
                ? "See your requested and completed trips and open live tracking."
                : "Sign in to see your trips and track a driver in real time."}
            </p>
          </Link>
          {isFounder ? (
            <Link
              href="/transport/admin"
              className="group rounded-2xl border border-border bg-white p-5 shadow-sm transition-all hover:border-primary hover:shadow-md"
            >
              <span className="text-2xl" aria-hidden="true">
                🛡️
              </span>
              <h2 className="mt-2 text-base font-bold text-foreground group-hover:text-primary-text">
                Transport admin
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Verify drivers, monitor online vehicles and active trips, review
                location history and handle reports.
              </p>
            </Link>
          ) : null}
        </div>

        {categories.length > 0 ? (
          <section className="mt-10">
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              Vehicle categories
            </h2>
            <p className="mt-1 text-sm text-muted">
              Every verified driver is registered under one of these official
              CITYMarket transport categories.
            </p>
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {categories.map((category) => (
                <li
                  key={category.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-white p-3"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: category.colour }}
                  >
                    <CategoryIcon icon={category.icon} className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-foreground">
                      {category.name}
                    </span>
                    <span className="block text-xs text-muted">
                      {category.description}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="mt-10 border-t border-border pt-4 text-xs leading-relaxed text-muted">
          Driver locations are only shown while the driver is online and
          actively sharing GPS, and old readings are never shown as live.
          Passenger locations are only shared when the passenger explicitly
          turns on sharing during an active trip. Private phone numbers are
          never shown to logged-out visitors.
        </p>
      </div>
    </div>
  );
}
