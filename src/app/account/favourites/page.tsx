import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import FavouritesGrid from "@/components/products/FavouritesGrid";
import { requireUser } from "@/lib/auth";
import { isMissingRelationError } from "@/lib/db-errors";
import { getProductsByListingIds } from "@/lib/marketplace";

export const metadata: Metadata = {
  title: "Favourites — CITYMarket",
  description: "Products you have saved on CITYMarket.",
};

export default async function FavouritesPage() {
  const { supabase, user } = await requireUser();

  const result = await supabase
    .from("favourites")
    .select("listing_id, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (result.error && isMissingRelationError(result.error.code)) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
        <h2 className="text-base font-semibold">
          Favourites are not available yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Favourites are not available right now. Please try again later.
        </p>
        <Link
          href="/products"
          className="mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
        >
          Browse products
        </Link>
      </div>
    );
  }

  if (result.error) {
    return (
      <FormAlert tone="warning">
        Your favourites could not be loaded right now. Refresh the page to try
        again.
      </FormAlert>
    );
  }

  const ids = (result.data ?? []).map((row) => row.listing_id as string);
  const products = await getProductsByListingIds(ids);

  return <FavouritesGrid products={products} />;
}
