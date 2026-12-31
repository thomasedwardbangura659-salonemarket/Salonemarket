"use client";

import { useEffect, useState } from "react";

type Agent = { id: string; full_name: string; whatsapp_phone: string; status?: string };

export default function SellerOrderFulfilment({ orderId, status, assignedAgentId }: { orderId: string; status: string; assignedAgentId?: string | null }) {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState(assignedAgentId ?? "");
  const [assignedAgent, setAssignedAgent] = useState<Agent | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/seller/orders/fulfilment?orderId=${encodeURIComponent(orderId)}`, { cache: "no-store" })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || "Could not load agents."); return d; })
      .then(d => { if (active) { setAgents(d.agents ?? []); setAssignedAgent(d.assignedAgent ?? null); setAgentId(assignedAgentId ?? d.assignedAgent?.id ?? ""); } })
      .catch(e => { if (active) setMessage(e.message); });
    return () => { active = false; };
  }, [orderId, assignedAgentId]);

  async function run(action: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/seller/orders/fulfilment", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action, agentId, note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update order.");
      setMessage("Order updated successfully.");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update order.");
    } finally { setBusy(false); }
  }

  return <section className="mt-4 space-y-3 border-t border-border pt-4">
    <h3 className="text-sm font-semibold">Order fulfilment</h3>
    {status === "pending" ? <div className="flex flex-wrap gap-2">
      <button disabled={busy} onClick={() => run("accept")} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">Accept order</button>
      <button disabled={busy} onClick={() => run("reject")} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700">Reject order</button>
    </div> : null}
    {["assigned","ready_for_collection","collected","out_for_delivery","delivered_awaiting_confirmation"].includes(status) && assignedAgent ? <p className="text-sm">Assigned agent: <span className="font-semibold">{assignedAgent.full_name}</span> · {assignedAgent.whatsapp_phone} ({assignedAgent.status})</p> : null}
    {["awaiting_agent_assignment","assigned","ready_for_collection"].includes(status) ? <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor="citymarket-agent">Assign or reassign your delivery agent</label>
      <select id="citymarket-agent" value={agentId} onChange={e => setAgentId(e.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-white px-3 text-sm">
        <option value="">Select an active delivery agent</option>
        {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name} · {agent.whatsapp_phone}</option>)}
      </select>
      <button disabled={busy || !agentId} onClick={() => run("assign")} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{assignedAgent?.id ? "Reassign delivery" : "Assign delivery"}</button>
    </div> : null}
    {status === "confirmed" ? <button disabled={busy} onClick={() => run("prepare")} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">Start preparing</button> : null}
    {status === "preparing" ? <button disabled={busy} onClick={() => run("ready_for_assignment")} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">Ready for agent assignment</button> : null}
    {status === "rejected" ? <p className="text-sm text-muted">This order was rejected.</p> : null}
    <label className="block text-xs text-muted" htmlFor="citymarket-order-note">Optional note (required when rejecting)</label>
    <textarea id="citymarket-order-note" value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2} className="w-full rounded-lg border border-border p-2 text-sm" />
    {message ? <p role="status" className="text-sm text-muted">{message}</p> : null}
    {agents.length === 0 && ["awaiting_agent_assignment","assigned","ready_for_collection"].includes(status) ? <p className="text-xs text-muted">No active agents are available. Register and activate an agent in Delivery agents first.</p> : null}
  </section>;
}
