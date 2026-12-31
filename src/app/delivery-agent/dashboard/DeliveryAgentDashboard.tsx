"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import OrderNotifications from "@/components/account/OrderNotifications";

type Item = { id: string; title_snapshot: string; quantity: number };
type Assignment = { id: string; status: string; total: string | number; contact_name: string | null; contact_phone: string | null; delivery_address: string | null; created_at: string; order_items?: Item[]; deliveryAllocation?: { agentAmount: number; agentPercent: number } | null };

const next: Record<string, {status:string;label:string}> = {
  assigned: { status: "ready_for_collection", label: "Mark ready for collection" },
  ready_for_collection: { status: "collected", label: "Confirm collection" },
  collected: { status: "out_for_delivery", label: "Start delivery" },
  out_for_delivery: { status: "delivered_awaiting_confirmation", label: "Mark arrived (buyer PIN still required)" },
};

export default function DeliveryAgentDashboard({ agent }: { agent: { full_name: string; whatsapp_phone: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [history, setHistory] = useState<Assignment[]>([]);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("Loading your assignments…");

  async function load() {
    try {
      const r = await fetch("/api/delivery-agent/assignments", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not load assignments.");
      setAssignments(d.assignments ?? []);
      setHistory(d.history ?? []);
      setMessage("");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load assignments."); }
  }
  useEffect(() => {
    // Initial data is loaded after hydration from the authenticated private API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, []);

  async function update(orderId: string, status: string) {
    setBusy(orderId); setMessage("");
    try {
      const r = await fetch("/api/delivery-agent/assignments", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, status }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not update delivery.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not update delivery."); }
    finally { setBusy(""); }
  }
  async function verifyDeliveryPin(orderId: string) {
    const pin = pinInputs[orderId] ?? "";
    if (!/^\d{6}$/.test(pin)) { setMessage("Enter the six-digit PIN provided by the buyer."); return; }
    setBusy(orderId); setMessage("");
    try {
      const r = await fetch(`/api/account/orders/${orderId}/delivery-confirmation-pin`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not verify the delivery PIN.");
      setPinInputs(current => ({ ...current, [orderId]: "" }));
      setMessage("Delivery confirmed successfully.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not verify the delivery PIN."); }
    finally { setBusy(""); }
  }
  async function signOut() {
    setBusy("logout");
    try { await fetch("/api/delivery-agent/logout", { method: "POST" }); router.replace("/delivery-agent/login"); router.refresh(); }
    finally { setBusy(""); }
  }
  return <main className="mx-auto w-full max-w-3xl px-4 py-8">
    <OrderNotifications />
    <section className="rounded-2xl border border-border bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm font-bold uppercase tracking-wide text-primary">CITYMarket</p><h1 className="mt-2 text-2xl font-bold">Delivery agent dashboard</h1><p className="mt-1 text-sm text-muted">Welcome, {agent.full_name}.</p></div>
        <a href="/delivery-agent/wallet" className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">My wallet (simulated)</a>
        <button type="button" disabled={busy !== ""} onClick={signOut} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">{busy === "logout" ? "Signing out…" : "Sign out"}</button>
      </div>
      <div className="mt-5 rounded-xl bg-slate-50 p-4"><h2 className="font-semibold">Your profile</h2><p className="mt-2 text-sm">WhatsApp: {agent.whatsapp_phone}</p><p className="mt-1 text-sm">Account status: <span className="font-semibold text-green-700">Active</span></p></div>
      <div className="mt-6"><h2 className="text-lg font-semibold">Your delivery assignments</h2>
        {message ? <p role="status" className="mt-3 text-sm text-muted">{message}</p> : null}
        {assignments.length === 0 && !message ? <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted">You have no active delivery assignments.</p> : null}
        <ul className="mt-3 space-y-3">{assignments.map(order => <li key={order.id} className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">Order #{order.id.slice(0,8).toUpperCase()}</p><span className="text-xs font-semibold">{order.status.replaceAll("_"," ")}</span></div>
          <p className="mt-2 text-sm">Customer: {order.contact_name || "Not provided"} · {order.contact_phone || "No phone"}</p>
          <p className="mt-1 text-sm">Delivery address: {order.delivery_address || "Not provided"}</p>
          {order.deliveryAllocation ? <p className="mt-2 text-sm font-semibold text-primary-text">Estimated delivery share (simulated): Le {order.deliveryAllocation.agentAmount.toFixed(2)} ({order.deliveryAllocation.agentPercent}%). Not withdrawable.</p> : null}
          <ul className="mt-2 list-disc pl-5 text-sm">{(order.order_items ?? []).map(item => <li key={item.id}>{item.title_snapshot} × {item.quantity}</li>)}</ul>
          {next[order.status] ? <button disabled={busy !== ""} onClick={() => update(order.id,next[order.status].status)} className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy === order.id ? "Updating…" : next[order.status].label}</button> : order.status === "delivered_awaiting_confirmation" ? <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3"><h3 className="font-semibold">Enter buyer delivery PIN</h3><p className="mt-1 text-xs text-muted">Ask for the PIN only after the buyer has received and inspected the order and agrees to confirm delivery.</p><label className="mt-3 block text-sm font-medium" htmlFor={`delivery-pin-${order.id}`}>Six-digit PIN</label><input id={`delivery-pin-${order.id}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pinInputs[order.id] ?? ""} onChange={event => setPinInputs(current => ({ ...current, [order.id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))} className="mt-1 w-full max-w-xs rounded-lg border border-border bg-white px-3 py-2 text-lg tracking-widest" /><button type="button" disabled={busy !== "" || (pinInputs[order.id] ?? "").length !== 6} onClick={() => verifyDeliveryPin(order.id)} className="mt-3 block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy === order.id ? "Verifying…" : "Verify delivery PIN"}</button></div> : <p className="mt-3 text-xs text-muted">Delivery status: {order.status.replaceAll("_", " ")}.</p>}
        </li>)}</ul>
      </div>
      <div className="mt-7">
        <h2 className="text-lg font-semibold">Delivery history</h2>
        {history.length === 0 ? <p className="mt-2 rounded-lg border border-dashed border-border p-4 text-sm text-muted">Your completed and closed deliveries will appear here.</p> : <ul className="mt-3 space-y-2">{history.map(order => <li key={order.id} className="rounded-lg border border-border p-3"><div className="flex flex-wrap justify-between gap-2"><span className="text-sm font-semibold">Order #{order.id.slice(0,8).toUpperCase()}</span><span className="text-xs font-semibold uppercase">{order.status.replaceAll("_"," ")}</span></div><p className="mt-1 text-xs text-muted">{order.contact_name || "Customer"} · {new Date(order.created_at).toLocaleDateString()}</p>
          {order.deliveryAllocation ? <p className="mt-1 text-xs text-muted">Recorded simulated delivery share: Le {order.deliveryAllocation.agentAmount.toFixed(2)}. Not a payout.</p> : null}</li>)}</ul>}
        <p className="mt-3 text-xs text-muted">Earnings and settlement balances will be shown after CITYMarket&apos;s internal financial ledger is introduced and tested in Prompt 5. No earnings are represented as available money at this stage.</p>
      </div>
    </section>
  </main>;
}
