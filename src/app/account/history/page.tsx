import type { Metadata } from "next";
import Link from "next/link";
import { formatPrice } from "@/data/catalog";
import { formatAccountDate } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";
import { FormAlert } from "@/components/account/FormAlert";

export const metadata: Metadata = {
  title: "Listing History — CITYMarket",
  description: "Previously removed products from your CITYMarket seller account.",
};

type HistoryListing = {
  id: string;
  title: string;
  price: number | string;
  price_unit: string | null;
  condition: string;
  status: string;
  created_at: string;
  moderated_at?: string | null;
  moderation_note?: string | null;
};

export default async function SellerHistoryPage() {
  const { supabase, user } = await requireUser();
  const result = await supabase
    .from("listings")
    .select("id,title,price,price_unit,condition,status,created_at,moderated_at,moderation_note")
    .eq("seller_id", user.id)
    .eq("status", "removed")
    .order("created_at", { ascending: false });

  if (result.error) {
    return <FormAlert tone="warning">Your listing history is not available right now. Please try again later.</FormAlert>;
  }

  const listings = (result.data ?? []) as HistoryListing[];
  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-lg font-bold">Removed products</h2>
        <p className="mt-1 text-sm text-muted">Removed products are kept here for your records. Orders and customer history are not deleted.</p>
      </div>
      {listings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-8 text-center">
          <h3 className="font-semibold">No removed products</h3>
          <p className="mt-2 text-sm text-muted">Products you remove will appear here.</p>
          <Link href="/account/my-listings" className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary-text">Back to My Products</Link>
        </div>
      ) : listings.map((listing) => (
        <article key={listing.id} className="rounded-xl border border-border bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">{listing.title}</h3>
              <p className="mt-1 text-xs text-muted">{listing.condition} · Originally posted {formatAccountDate(listing.created_at)}</p>
            </div>
            <span className="rounded-full border border-gray-300 bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">Removed</span>
          </div>
          <p className="mt-3 font-bold text-primary-text">{formatPrice(Number(listing.price))}{listing.price_unit ? <span className="ml-1 text-xs font-normal text-muted">{listing.price_unit}</span> : null}</p>
          {listing.moderation_note ? <p className="mt-2 rounded-lg bg-gray-50 p-3 text-xs text-muted">Marketplace note: {listing.moderation_note}</p> : null}
          <p className="mt-2 text-xs text-muted">Removal record: {formatAccountDate(listing.moderated_at ?? listing.created_at)}</p>
        </article>
      ))}
    </section>
  );
}
