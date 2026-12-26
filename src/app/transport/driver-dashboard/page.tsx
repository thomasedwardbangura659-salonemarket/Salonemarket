import type { Metadata } from "next";
import DriverDashboardClient from "@/components/transport/DriverDashboardClient";
import TransportDashboardNav from "@/components/transport/TransportDashboardNav";
import { getTransportBootstrap } from "@/lib/transport/data";

export const metadata: Metadata = {
  title: "Driver Dashboard — CITYMarket Transport",
  description:
    "Sign in as a CITYMarket driver with your name and WhatsApp number, go online to share your live GPS location with passengers, and manage trip requests.",
};

export const dynamic = "force-dynamic";

export default async function DriverDashboardPage() {
  const bootstrap = await getTransportBootstrap();

  return (
    <div className="bg-gray-50 min-h-full">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground/80">
            CITYMarket Transport
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Driver dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-foreground sm:text-base">
            Sign in with your name and WhatsApp number (one-time code), go online
            to appear on the live map, and manage trip requests and active trips.
          </p>
        </div>
      </section>
      <TransportDashboardNav />
      <DriverDashboardClient migrationReady={bootstrap.migrationReady} />
    </div>
  );
}
