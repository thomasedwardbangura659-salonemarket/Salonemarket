import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import InventoryForm from "@/components/account/InventoryForm";
import type { SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import { isMissingRelationError } from "@/lib/db-errors";
import { formatOrderMoney } from "@/lib/orders";

export const metadata: Metadata = {
  title: "Inventory — CTMarket Seller",
  description: "Manage stock quantities for your CTMarket listings.",
};

type SellerListing = {
  id: string;
  title: string;
  slug: string;
  status: string;
  price: number | string;
};

const STATUS_LABELS: Record<string, string> = {
  published: "Published",
  unpublished: "Unpublished",
  removed: "Removed",
};

const STATUS_CLASSES: Record<string, string> = {
  published: "border-green-200 bg-green-50 text-green-800",
  unpublished: "border-amber-200 bg-amber-50 text-amber-800",
  removed: "border-red-200 bg-red-50 text-red-700",
};

export default async function SellerInventoryPage() {
  const { supabase, user } = await requireUser();

  const [sellerResult, listingsResult] = await Promise.all([
    supabase
      .from("seller_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("listings")
      .select("id, title, slug, status, price")
      .eq("seller_id", user.id)
      .order("created_at", { ascending: false }),
  ]);

  const seller = (sellerResult.data ?? null) as SellerProfile | null;
  const verified = seller?.verification_status === "verified";
  const listingsUnavailable = isMissingRelationError(listingsResult.error?.code);
  const listings = listingsUnavailable
    ? []
    : ((listingsResult.data ?? []) as SellerListing[]);

  const inventory = new Map<string, number>();
  let inventoryUnavailable = false;
  if (listings.length > 0) {
    const inventoryResult = await supabase
      .from("listing_inventory")
      .select("listing_id, stock_quantity")
      .in(
        "listing_id",
        listings.map((listing) => listing.id)
      );
    if (inventoryResult.error) {
      inventoryUnavailable = true;
    } else {
      for (const row of (inventoryResult.data ?? []) as {
        listing_id: string;
        stock_quantity: number;
      }[]) {
        inventory.set(row.listing_id, Number(row.stock_quantity));
      }
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-xl font-bold tracking-tight">Inventory</h2>
        <p className="mt-1 text-sm text-muted">
          Set the available stock for each listing. New and existing listings
          start at 0 until you add stock, and stock is reduced automatically
          when buyers place orders.
        </p>
      </section>

      {!seller ? (
        <FormAlert tone="info">
          You do not have a seller profile yet.{" "}
          <Link href="/account/seller" className="font-semibold underline">
            Set up your seller profile
          </Link>{" "}
          to start listing items.
        </FormAlert>
      ) : !verified ? (
        <FormAlert tone="warning">
          Only verified sellers can manage inventory. Your seller profile is
          currently not verified.{" "}
          <Link href="/account/seller" className="font-semibold underline">
            Review seller profile
          </Link>
        </FormAlert>
      ) : null}

      {listingsUnavailable || inventoryUnavailable ? (
        <FormAlert tone="warning">
          Inventory management is not available yet because the latest
          marketplace database migration has not been applied.
        </FormAlert>
      ) : listings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
          <h3 className="text-base font-semibold">No listings yet</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Post a listing first, then return here to add stock quantities.
          </p>
          {verified ? (
            <Link
              href="/account/my-listings/new"
              className="mt-5 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
            >
              Post a new listing
            </Link>
          ) : null}
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Listing
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Price
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Stock
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {listings.map((listing) => {
                  const stock = inventory.get(listing.id) ?? 0;
                  const removed = listing.status === "removed";
                  const disabled =
                    removed || !verified || inventoryUnavailable;
                  const reason = removed
                    ? "Removed listings cannot be changed."
                    : !verified
                      ? "Only verified sellers can manage inventory."
                      : inventoryUnavailable
                        ? "Inventory needs the latest database migration."
                        : undefined;
                  return (
                    <tr key={listing.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{listing.title}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            STATUS_CLASSES[listing.status] ??
                            "border-border bg-gray-50 text-muted"
                          }`}
                        >
                          {STATUS_LABELS[listing.status] ?? listing.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted">
                        {formatOrderMoney(listing.price)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="mb-1.5 text-xs text-muted">
                          Current stock:{" "}
                          <span
                            className={`font-semibold ${
                              stock < 1 ? "text-red-700" : "text-foreground"
                            }`}
                          >
                            {stock}
                          </span>
                        </p>
                        <InventoryForm
                          listingId={listing.id}
                          quantity={stock}
                          disabled={disabled}
                          disabledReason={reason}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
