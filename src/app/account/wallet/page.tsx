import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CITYMarket Wallet", description: "View your simulated CITYMarket wallet accounting." };
const BUCKETS = ["pending", "available", "paid", "refunded", "disputed"] as const;
const LABELS: Record<string, string> = { pending: "Pending", available: "Available", paid: "Paid / settled (simulated)", refunded: "Refunded", disputed: "Disputed" };
function money(value: unknown) { return `SLE ${Number(value ?? 0).toLocaleString("en-SL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

export default async function AccountWalletPage() {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from("profiles").select("account_type").eq("id", user.id).maybeSingle();
  const ownerType = profile?.account_type === "seller" ? "seller" : "buyer";
  const admin = createSupabaseAdminClient();
  if (!admin) return <section className="rounded-xl border border-border bg-white p-6"><h1 className="text-xl font-bold">CITYMarket Wallet</h1><p className="mt-2 text-sm text-muted">Wallet accounting is not configured on this server yet.</p></section>;
  const provision = await Promise.all(BUCKETS.map((bucket) => admin.rpc("financial_ensure_account", { p_owner_type: ownerType, p_owner_id: user.id, p_bucket: bucket })));
  const { data, error } = await supabase.rpc("financial_my_wallet_summary");
  const rows = Array.isArray(data) ? data as Array<{ bucket: string; balance: number | string; currency: string }> : [];
  const failed = provision.some((item) => item.error) || Boolean(error);
  return <div className="space-y-5">
    <header className="rounded-2xl border border-border bg-white p-5 sm:p-6"><p className="text-xs font-bold uppercase tracking-widest text-primary-text">CITYMarket · {ownerType === "seller" ? "Seller wallet" : "Buyer wallet"}</p><h1 className="mt-2 text-2xl font-bold">Wallet overview</h1><p className="mt-2 text-sm text-muted">Simulated accounting only. These figures are not cash, bank deposits, electronic money or withdrawable funds.</p></header>
    {failed ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Wallet balances are temporarily unavailable. Please try again later.</p> : null}
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{BUCKETS.map((bucket) => { const row = rows.find((item) => item.bucket === bucket); return <article key={bucket} className="rounded-xl border border-border bg-white p-5"><h2 className="text-sm font-semibold text-muted">{LABELS[bucket]}</h2><p className="mt-2 text-xl font-bold tabular-nums">{money(row?.balance ?? 0)}</p><p className="mt-1 text-xs text-muted">Simulated · {row?.currency ?? "SLE"}</p></article>; })}</section>
    <section className="rounded-xl border border-border bg-white p-5"><h2 className="font-semibold">Transaction history</h2><p className="mt-2 text-sm text-muted">No simulated transactions have been posted to this wallet yet. Authorised test transactions will appear here when available.</p><p className="mt-3 text-xs text-muted">Deposits, withdrawals, cash-outs and real payment settlement are disabled.</p></section>
  </div>;
}