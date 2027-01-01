import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import InventoryForm from "@/components/account/InventoryForm";
import type { SellerProfile } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import { isMissingRelationError } from "@/lib/db-errors";
import { formatOrderMoney } from "@/lib/orders";
import {
  canManageListings,
  computeOnboardingProgress,
  isSellerRestricted,
} from "@/lib/seller-onboarding";

export const metadata: Metadata = {
  title: "Manage My Products — CITYMarket Seller",
  description: "Set how many of each product you have available on CITYMarket.",
};

type SellerListing = {
  id: string;
  title: string;
  slug: string;
  status: string;
  price: number | string;
};

const STATUS_LABELS: Record<string, string> = {
  published: "Live for buyers",
  unpublished: "Hidden",
  pending_onboarding: "Private — not live yet",
  removed: "Removed by CITYMarket",
};

const STATUS_CLASSES: Record<string, string> = {
  published: "border-green-200 bg-green-50 text-green-800",
  unpublished: "border-amber-200 bg-amber-50 text-amber-800",
  pending_onboarding: "border-amber-200 bg-amber-50 text-amber-800",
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
  const progress = seller
    ? computeOnboardingProgress(seller, user.email ?? "")
    : null;
  const canManage = progress ? canManageListings(progress.status) : false;
  const restricted = progress ? isSellerRestricted(progress.status) : false;
  const incomplete = progress?.status === "incomplete";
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
        <h1 className="text-2xl font-bold tracking-tight">Manage my products</h1>
        <p className="mt-1 text-sm text-muted">
          For each product, enter how many you have. When a buyer orders one, the
          number goes down by itself.
        </p>
      </section>

      {!seller ? (
        <FormAlert tone="info">
          You do not have a seller account yet.{" "}
          <Link href="/account/seller" className="font-semibold underline">
            Become a seller
          </Link>{" "}
          to start selling products. Or{" "}
          <Link href="/advertisements/new" className="font-semibold underline">
            post an advertisement
          </Link>{" "}
          with your normal account.
        </FormAlert>
      ) : restricted ? (
        <FormAlert tone="warning">
          Selling is paused on this account, so the number of products cannot be
          changed.{" "}
          <Link
            href="/account/seller/dashboard"
            className="font-semibold underline"
          >
            Go to seller home
          </Link>
        </FormAlert>
      ) : incomplete ? (
        <FormAlert tone="info">
          Your seller information is not complete yet. You can set how many of
          each product you have now — your products stay hidden from buyers until
          your seller information is complete.{" "}
          <Link
            href="/account/seller/dashboard"
            className="font-semibold underline"
          >
            Complete your seller information
          </Link>
        </FormAlert>
      ) : null}

      {listingsUnavailable || inventoryUnavailable ? (
        <FormAlert tone="warning">
          Stock numbers are not available yet because the latest database update
          has not been applied.
        </FormAlert>
      ) : listings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white px-6 py-12 text-center">
          <h3 className="text-base font-semibold">No products yet</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Add a product first, then come back here to set how many you have.
          </p>
          {canManage ? (
            <Link
              href="/account/my-listings/new"
              className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              + ADD YOUR PRODUCT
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
                    Product
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Price
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    How many you have
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {listings.map((listing) => {
                  const stock = inventory.get(listing.id) ?? 0;
                  const removed = listing.status === "removed";
                  const disabled =
                    removed || !canManage || inventoryUnavailable;
                  const reason = removed
                    ? "Removed products cannot be changed."
                    : restricted
                      ? "Selling is paused on this account."
                      : !canManage
                        ? "Become a seller to manage your products."
                        : inventoryUnavailable
                          ? "Stock numbers need the latest database update."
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
                          Available now:{" "}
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
