import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormAlert, SetupNotice } from "@/components/account/FormAlert";
import AdvertisementForm from "@/components/advertisements/AdvertisementForm";
import { getSessionUser } from "@/lib/auth";
import {
  getLocationDirectory,
  getPublicCategories,
  isDatabaseCategories,
} from "@/lib/marketplace";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Post an Advertisement — CTMarket",
  description:
    "Post a flyer, poster or advertisement for free. Any logged-in account can advertise — no seller account needed.",
};

export default async function NewAdvertisementPage() {
  const configured = isSupabaseConfigured();
  if (configured) {
    const { user } = await getSessionUser();
    if (!user) redirect("/login?next=/advertisements/new");
  }

  const { supabase, user } = await getSessionUser();
  if (!configured || !supabase) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold tracking-tight">Post an Advertisement</h1>
        <SetupNotice className="mt-6" />
      </div>
    );
  }
  if (!user) redirect("/login?next=/advertisements/new");

  const [categories, directory] = await Promise.all([
    getPublicCategories(),
    getLocationDirectory(),
  ]);
  const categoriesReady = isDatabaseCategories(categories);
  const locationsReady = directory.source === "database";
  const ready = categoriesReady && locationsReady;

  return (
    <div className="bg-gray-50">
      <section className="bg-gradient-to-br from-[#FDBA74] via-primary to-[#FB923C]">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-foreground/80">
            <Link href="/advertisements" className="hover:underline">
              ← Advertisements &amp; Flyers
            </Link>
          </nav>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Post an Advertisement
          </h1>
          <p className="mt-3 text-base leading-relaxed text-foreground sm:text-lg">
            Free and easy. Any logged-in account can post — you do not need a
            seller account. Add a picture, write a short title, choose a
            category and location, then preview before you publish.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        {!ready ? (
          <FormAlert tone="warning">
            Posting advertisements is not available right now. Please try again
            later.
          </FormAlert>
        ) : (
          <AdvertisementForm
            categories={categories.filter((item) => item.id !== null)}
            locations={directory.districts}
            userId={user.id}
          />
        )}
      </div>
    </div>
  );
}
