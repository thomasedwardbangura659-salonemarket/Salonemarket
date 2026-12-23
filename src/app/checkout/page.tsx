import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import CheckoutForm from "@/components/checkout/CheckoutForm";
import { getSessionUser } from "@/lib/auth";
import { directorySlugsForIds, getLocationDirectory } from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Checkout - CTMarket",
  description: "Complete your CTMarket order details.",
};

export default async function CheckoutPage() {
  const { supabase, user } = await getSessionUser();
  if (!supabase) redirect("/login?setup=1&next=%2Fcheckout");
  if (!user) redirect("/login?next=/checkout");

  const [directory, profileResult] = await Promise.all([
    getLocationDirectory(),
    supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  const profile = (profileResult.data ?? null) as {
    full_name?: string | null;
    phone?: string | null;
    district_id?: string | null;
    locality_id?: string | null;
  } | null;
  const metadataName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : "";
  const metadataPhone =
    typeof user.user_metadata?.phone === "string"
      ? user.user_metadata.phone
      : "";
  const slugs = profile
    ? directorySlugsForIds(directory, profile.district_id, profile.locality_id)
    : { district: "", locality: "" };

  return (
    <div className="bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-xs text-muted">
          <Link href="/" className="hover:text-primary-text-hover">
            Home
          </Link>
          <span className="mx-2">/</span>
          <Link href="/cart" className="hover:text-primary-text-hover">
            Cart
          </Link>
          <span className="mx-2">/</span>
          <span className="text-foreground">Checkout</span>
        </nav>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Checkout</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Confirm your contact and delivery details. Signed in as {user.email}.
        </p>
        <div className="mt-6">
          <CheckoutForm
            locations={directory.districts.map((district) => ({
              slug: district.slug,
              name: district.name,
              localities: district.localities.map((locality) => ({
                slug: locality.slug,
                name: locality.name,
              })),
            }))}
            defaults={{
              name: profile?.full_name || metadataName || "",
              phone: profile?.phone || metadataPhone || "",
              district: slugs.district,
              locality: slugs.locality,
            }}
            databaseReady={directory.source === "database"}
          />
        </div>
      </div>
    </div>
  );
}
