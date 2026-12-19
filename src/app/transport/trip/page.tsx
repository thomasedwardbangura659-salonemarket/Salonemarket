import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import TripPlannerClient from "@/components/transport/TripPlannerClient";
import { getSessionUser } from "@/lib/auth";
import { getTransportBootstrap } from "@/lib/transport/data";
import { isUuidString } from "@/lib/transport/server";

export const metadata: Metadata = {
  title: "Plan a Trip — CITYMarket Transport",
  description:
    "Plan a multi-stop trip with real road routes, distance, duration and ETA, then request it from verified CITYMarket drivers.",
};

export const dynamic = "force-dynamic";

export default async function PlanTripPage({
  searchParams,
}: {
  searchParams: Promise<{ driver?: string; category?: string }>;
}) {
  const { user } = await getSessionUser();
  if (!user) redirect("/login?next=/transport/trip");

  const [bootstrap, params] = await Promise.all([
    getTransportBootstrap(),
    searchParams,
  ]);

  const metadataName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";
  const metadataPhone =
    typeof user.user_metadata?.phone === "string"
      ? user.user_metadata.phone.trim()
      : "";
  const defaultPassengerName = metadataName || (user.email ? user.email.split("@")[0] : "");
  const defaultPassengerPhone = (user.phone || metadataPhone || "").trim();
  const preferredDriverId = isUuidString(params.driver) ? params.driver : null;
  const preferredCategorySlug =
    typeof params.category === "string" && params.category.trim()
      ? params.category.trim().toLowerCase()
      : null;

  return (
    <div className="bg-gray-50 min-h-full">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-foreground/80">
            <Link href="/transport" className="hover:underline">
              ← Transport
            </Link>
          </nav>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Plan a trip
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-foreground sm:text-base">
            Choose pickup, intermediate stops and destination. CITYMarket uses a
            real road-routing service for the route, distance, duration and ETA
            — never straight lines.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {!bootstrap.migrationReady || bootstrap.categories.length === 0 ? (
          <FormAlert tone="warning">
            Trip planning needs the transport database migration and active
            vehicle categories. Apply{" "}
            <code className="font-mono text-xs">
              supabase/migrations/20261219120000_transport.sql
            </code>{" "}
            first.
          </FormAlert>
        ) : (
          <TripPlannerClient
            categories={bootstrap.categories}
            settings={bootstrap.settings}
            defaultPassengerName={defaultPassengerName}
            defaultPassengerPhone={defaultPassengerPhone}
            preferredDriverId={preferredDriverId}
            preferredCategorySlug={preferredCategorySlug}
          />
        )}
      </div>
    </div>
  );
}
