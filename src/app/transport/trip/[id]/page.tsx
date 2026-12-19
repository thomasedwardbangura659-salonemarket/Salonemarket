import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import TripDetailClient from "@/components/transport/TripDetailClient";
import { getSessionUser } from "@/lib/auth";
import { getTransportSettings } from "@/lib/transport/data";
import { isUuidString } from "@/lib/transport/server";

export const metadata: Metadata = {
  title: "Trip Tracking — CITYMarket Transport",
  description: "Track your CITYMarket Transport trip live and contact your driver on WhatsApp.",
};

export const dynamic = "force-dynamic";

export default async function TripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user } = await getSessionUser();
  if (!user) redirect(`/login?next=/transport/trip/${encodeURIComponent(id)}`);
  if (!isUuidString(id)) notFound();

  const settings = await getTransportSettings();

  return (
    <div className="bg-gray-50 min-h-full">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-foreground/80">
            <Link href="/transport" className="hover:underline">
              ← Transport
            </Link>
          </nav>
        </div>
      </section>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <TripDetailClient tripId={id} settings={settings} />
      </div>
    </div>
  );
}
