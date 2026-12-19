import type { Metadata } from "next";
import FindDriverClient from "@/components/transport/FindDriverClient";
import { getSessionUser } from "@/lib/auth";
import { getTransportBootstrap } from "@/lib/transport/data";

export const metadata: Metadata = {
  title: "Find a Driver — CITYMarket Transport",
  description:
    "See verified drivers sharing live GPS near you or in another district across Sierra Leone, filter by vehicle category and contact them on WhatsApp.",
};

export const dynamic = "force-dynamic";

export default async function FindDriverPage() {
  const [bootstrap, { user }] = await Promise.all([
    getTransportBootstrap(),
    getSessionUser(),
  ]);

  return (
    <div className="bg-gray-50 min-h-full">
      <FindDriverClient
        categories={bootstrap.categories}
        districts={bootstrap.districts}
        settings={bootstrap.settings}
        isLoggedIn={Boolean(user)}
        migrationReady={bootstrap.migrationReady}
      />
    </div>
  );
}
