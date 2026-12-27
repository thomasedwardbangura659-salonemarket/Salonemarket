import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/account/FormAlert";
import { formatAccountDate } from "@/lib/account-types";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "All Activities — CITYMarket",
  description: "A record of activity in your CITYMarket seller account.",
};

type ActivityRow = {
  id: string;
  action: string;
  listing_title: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

export default async function SellerActivitiesPage() {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("seller_listing_activity")
    .select("id,action,listing_title,details,created_at")
    .eq("seller_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return <FormAlert tone="warning">Your activity history is not available yet. Please refresh after the CITYMarket database update has been applied.</FormAlert>;
  }

  const rows = (data ?? []) as ActivityRow[];
  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-border bg-white p-5">
        <h2 className="text-lg font-bold">All activities</h2>
        <p className="mt-1 text-sm text-muted">Important seller actions are recorded here, including product removals.</p>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-white p-8 text-center">
          <h3 className="font-semibold">No activity recorded yet</h3>
          <p className="mt-2 text-sm text-muted">New supported seller actions will appear here as they happen.</p>
          <Link href="/account/my-listings" className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary-text">Back to My Products</Link>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-white">
          {rows.map((row) => (
            <li key={row.id} className="border-b border-border p-4 last:border-b-0">
              <p className="font-semibold">{row.action === "listing.removed" ? "Product removed" : row.action}</p>
              <p className="mt-1 text-sm text-foreground">{row.listing_title}</p>
              <p className="mt-1 text-xs text-muted">{formatAccountDate(row.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
