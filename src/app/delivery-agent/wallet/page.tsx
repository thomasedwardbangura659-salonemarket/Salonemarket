import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDeliveryAgentSession } from "@/lib/seller-delivery-agents/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Delivery Agent Wallet — CITYMarket" };
const BUCKETS = ["pending", "available", "paid", "refunded", "disputed"] as const;
const LABELS: Record<string, string> = { pending: "Pending earnings", available: "Available (simulated)", paid: "Paid / settled (simulated)", refunded: "Refunded", disputed: "Disputed" };
function money(value: number) { return `SLE ${value.toLocaleString("en-SL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

export default async function DeliveryAgentWalletPage() {
  const session = await getDeliveryAgentSession();
  if (!session) redirect("/delivery-agent/login");
  const admin = createSupabaseAdminClient();
  if (!admin) return <section className="rounded-xl border border-border bg-white p-6"><h1 className="text-xl font-bold">My wallet</h1><p className="mt-2 text-sm text-muted">Wallet accounting is not configured on this server yet.</p></section>;
  const provision = await Promise.all(BUCKETS.map((bucket) => admin.rpc("financial_ensure_account", { p_owner_type: "delivery_agent", p_owner_id: session.agent.id, p_bucket: bucket })));
  const { data: accounts, error: accountError } = await admin.from("financial_accounts").select("id,bucket,currency,normal_balance").eq("owner_type", "delivery_agent").eq("owner_id", session.agent.id);
  const ids = (accounts ?? []).map((account) => account.id);
  const { data: entries, error: entryError } = ids.length ? await admin.from("financial_ledger_entries").select("account_id,direction,amount,transaction_id").in("account_id", ids) : { data: [], error: null };
  const txIds = [...new Set((entries ?? []).map((entry) => entry.transaction_id))];
  const { data: posted } = txIds.length ? await admin.from("financial_transactions").select("id,reference,order_id,transaction_type,description,created_at").in("id", txIds).eq("status", "posted").order("created_at", { ascending: false }) : { data: [], error: null };
  const postedIds = new Set((posted ?? []).map((tx) => tx.id));
  const failed = provision.some((item) => item.error) || Boolean(accountError) || Boolean(entryError);
  const balances = new Map<string, number>();
  for (const entry of entries ?? []) { if (!postedIds.has(entry.transaction_id)) continue; const account = (accounts ?? []).find((item) => item.id === entry.account_id); if (!account) continue; const signed = entry.direction === account.normal_balance ? Number(entry.amount) : -Number(entry.amount); balances.set(account.bucket, (balances.get(account.bucket) ?? 0) + signed); }
  return <div className="space-y-5">
    <header className="rounded-2xl border border-border bg-white p-5"><p className="text-xs font-bold uppercase tracking-widest text-primary-text">CITYMarket · Delivery agent</p><h1 className="mt-2 text-2xl font-bold">My wallet</h1><p className="mt-2 text-sm text-muted">These are simulated accounting figures only. They are not real earnings, cash, bank deposits or withdrawable money.</p></header>
    {failed ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Wallet balances are temporarily unavailable.</p> : null}
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{BUCKETS.map((bucket) => <article key={bucket} className="rounded-xl border border-border bg-white p-5"><h2 className="text-sm font-semibold text-muted">{LABELS[bucket]}</h2><p className="mt-2 text-xl font-bold tabular-nums">{money(balances.get(bucket) ?? 0)}</p><p className="mt-1 text-xs text-muted">Simulated · SLE</p></article>)}</section>
    <section className="rounded-xl border border-border bg-white p-5"><h2 className="font-semibold">Transaction history</h2>{(entries ?? []).filter((entry) => postedIds.has(entry.transaction_id)).length ? <ul className="mt-3 divide-y divide-border">{(entries ?? []).filter((entry) => postedIds.has(entry.transaction_id)).map((entry, index) => { const tx = (posted ?? []).find((item) => item.id === entry.transaction_id); const account = (accounts ?? []).find((item) => item.id === entry.account_id); return <li key={entry.transaction_id + entry.account_id + entry.direction + index} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm"><div><p className="font-semibold">{tx?.description ?? "Wallet transaction"}</p><p className="mt-1 text-xs text-muted">{tx?.transaction_type.replaceAll("_", " ") ?? "transaction"} · {account?.bucket ?? "wallet"} · {tx ? new Date(tx.created_at).toLocaleString("en-SL") : ""}</p><p className="mt-1 text-xs text-muted">Ref: {tx?.reference ?? "—"}</p></div><p className="font-semibold tabular-nums">{entry.direction === "debit" ? "−" : "+"}{money(Number(entry.amount))}</p></li>; })}</ul> : <p className="mt-2 text-sm text-muted">No posted simulated transactions yet.</p>}<p className="mt-3 text-xs text-muted">Cash-out, withdrawals and real payment settlement are disabled.</p></section>
  </div>;
}