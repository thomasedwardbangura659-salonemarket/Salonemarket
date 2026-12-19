import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert } from "@/components/account/FormAlert";
import DriverRegistrationWizard from "@/components/transport/DriverRegistrationWizard";
import { getSessionUser } from "@/lib/auth";
import { getTransportBootstrap } from "@/lib/transport/data";
import { driverStatusLabel } from "@/lib/transport/labels";

export const metadata: Metadata = {
  title: "Become a Driver — CITYMarket Transport",
  description:
    "Register once as a CITYMarket driver: personal details, vehicle, live face photograph and location check. An administrator verifies every driver before they appear to passengers.",
};

export const dynamic = "force-dynamic";

export default async function BecomeDriverPage() {
  const { supabase, user } = await getSessionUser();
  if (!supabase || !user) {
    redirect("/login?next=/transport/become-driver");
  }

  const bootstrap = await getTransportBootstrap();
  const profileResult = await supabase
    .from("transport_driver_profiles")
    .select("id, status, status_note, created_at")
    .eq("user_id", user.id)
    .maybeSingle();
  const profile = profileResult.data as {
    id: string;
    status: string;
    status_note: string | null;
    created_at: string;
  } | null;

  const fullName = String(
    (user.user_metadata as { full_name?: string } | null)?.full_name ?? ""
  ).trim();

  return (
    <div className="bg-gray-50 min-h-full">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-foreground/80">
            CITYMarket Transport
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Become a verified CITYMarket driver
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-foreground sm:text-base">
            Register once, wait for administrator verification, then sign in each
            day with your name and WhatsApp number to go online and receive trip
            requests.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        {!bootstrap.migrationReady ? (
          <div className="mb-4">
            <FormAlert tone="warning">
              Transport needs the latest database migration. Apply{" "}
              <code className="font-mono text-xs">
                supabase/migrations/20261219120000_transport.sql
              </code>{" "}
              to enable driver registration.
            </FormAlert>
          </div>
        ) : null}

        {profile ? (
          <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-foreground">
              You already have a driver profile
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Each account can register as a driver only once. Your current status is{" "}
              <span className="font-semibold text-foreground">
                {driverStatusLabel(profile.status)}
              </span>
              .
            </p>
            {profile.status === "rejected" && profile.status_note ? (
              <div className="mt-3">
                <FormAlert tone="error">
                  Reviewer note: {profile.status_note}. Contact CITYMarket support if
                  you believe this was a mistake.
                </FormAlert>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href="/transport/driver-dashboard"
                className="rounded-lg bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
              >
                Open driver dashboard
              </Link>
              <Link
                href="/transport"
                className="rounded-lg border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
              >
                Back to Transport
              </Link>
            </div>
          </section>
        ) : !bootstrap.migrationReady ? (
          <p className="text-sm text-muted">Driver registration is not available yet.</p>
        ) : (
          <DriverRegistrationWizard
            userId={user.id}
            categories={bootstrap.categories}
            districts={bootstrap.districts}
            defaultFullName={fullName}
          />
        )}
      </div>
    </div>
  );
}
