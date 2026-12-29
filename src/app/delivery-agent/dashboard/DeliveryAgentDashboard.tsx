"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatOrderMoney, orderStatusLabel, shortOrderId } from "@/lib/orders";

type Assignment = {
  id: string;
  order_id: string;
  assigned_at: string;
  status: string;
  order: {
    id: string; status: string; total: number | string; currency: string;
    contact_name: string | null; contact_phone: string | null;
    delivery_address: string | null; created_at: string;
  };
  items: { title_snapshot: string; quantity: number }[];
};

export default function DeliveryAgentDashboard({ agent }: { agent: { full_name: string; whatsapp_phone: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/delivery-agent/orders", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load deliveries.");
      setAssignments(data.assignments ?? []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load deliveries.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function update(orderId: string, status: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/delivery-agent/orders", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Delivery update failed.");
      await load();
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Delivery update failed."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true);
    try { await fetch("/api/delivery-agent/logout", { method: "POST" }); router.replace("/delivery-agent/login"); router.refresh(); }
    finally { setBusy(false); }
  }

  return <main className="mx-auto w-full max-w-4xl px-4 py-8">
    <section className="rounded-2xl border border-border bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-bold uppercase tracking-wide text-primary">CITYMarket</p>
          <h1 className="mt-2 text-2xl font-bold">Delivery agent dashboard</h1>
          <p className="mt-1 text-sm text-muted">Welcome, {agent.full_name}.</p></div>
        <button type="button" disabled={busy} onClick={signOut} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">{busy ? "Please wait…" : "Sign out"}</button>
      </div>
      <div className="mt-5 rounded-xl bg-slate-50 p-4">
        <h2 className="font-semibold">Your profile</h2>
        <p className="mt-2 text-sm">WhatsApp: {agent.whatsapp_phone}</p>
        <p className="mt-1 text-sm">Account status: <span className="font-semibold text-green-700">Active</span></p>
      </div>
    </section>

    <section className="mt-5 space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">Your delivery assignments</h2>
        <button type="button" onClick={() => void load()} disabled={loading || busy} className="text-sm font-semibold text-primary-text">Refresh</button></div>
      {error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
      {loading ? <p className="rounded-xl border border-border bg-white p-5 text-sm text-muted">Loading assignments…</p> :
        assignments.length === 0 ? <p className="rounded-xl border border-dashed border-border bg-white p-6 text-sm text-muted">You do not have any delivery assignments yet.</p> :
        assignments.map(a => <article key={a.id} className="rounded-xl border border-border bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">Order #{shortOrderId(a.order.id)}</h3><p className="mt-1 text-xs text-muted">Assigned {new Date(a.assigned_at).toLocaleString("en-GB")}</p></div>
            <span className="rounded-full border border-border bg-slate-50 px-3 py-1 text-xs font-semibold">{orderStatusLabel(a.order.status)}</span></div>
          <div className="mt-3 text-sm"><p className="font-semibold">Items</p><ul className="mt-1 list-disc pl-5">{a.items.map((item,i) => <li key={i}>{item.title_snapshot} × {item.quantity}</li>)}</ul></div>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-muted">Customer</dt><dd className="font-medium">{a.order.contact_name || "Not provided"}</dd></div><div><dt className="text-muted">Customer phone</dt><dd className="font-medium">{a.order.contact_phone || "Not provided"}</dd></div><div className="sm:col-span-2"><dt className="text-muted">Delivery address</dt><dd className="whitespace-pre-line font-medium">{a.order.delivery_address || "Not provided"}</dd></div><div><dt className="text-muted">Order total (information only)</dt><dd className="font-semibold">{formatOrderMoney(a.order.total)}</dd></div></dl>
          <div className="mt-4 border-t border-border pt-3">
            {a.order.status === "assigned" ? <p className="text-sm text-muted">Waiting for the seller to mark the order ready for collection.</p> : null}
            {a.order.status === "ready_for_collection" ? <button disabled={busy} onClick={() => void update(a.order.id,"collected")} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">Confirm collection</button> : null}
            {a.order.status === "collected" ? <button disabled={busy} onClick={() => void update(a.order.id,"out_for_delivery")} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">Start delivery</button> : null}
            {a.order.status === "out_for_delivery" ? <button disabled={busy} onClick={() => void update(a.order.id,"delivered_awaiting_confirmation")} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">Mark delivered — awaiting customer confirmation</button> : null}
            {a.order.status === "delivered_awaiting_confirmation" ? <p className="text-sm font-semibold text-amber-700">Delivery marked complete, awaiting the future customer confirmation step. No payment has been released.</p> : null}
          </div>
        </article>)
      }
    </section>
  </main>;
}
