"use client";

import { useActionState } from "react";
import { sellerAssignDeliveryAgentAction } from "@/app/account/seller/actions";
import type { FormState } from "@/lib/account-types";

const initial: FormState = { status: "idle", message: "" };

export default function DeliveryAssignmentForm({ orderId, agents, currentAgentId }: {
  orderId: string;
  agents: { id: string; full_name: string; whatsapp_phone: string }[];
  currentAgentId: string | null;
}) {
  const [state, action, pending] = useActionState(sellerAssignDeliveryAgentAction, initial);
  if (!agents.length) return <p className="mt-2 text-sm text-muted">No active seller delivery agents are available. Register and activate an agent first.</p>;
  return <form action={action} className="mt-3 space-y-3">
    <input type="hidden" name="orderId" value={orderId} />
    <label className="block text-sm font-medium" htmlFor="delivery-agent">Select your delivery agent</label>
    <select id="delivery-agent" name="agentId" required defaultValue={currentAgentId ?? ""}
      className="block min-h-11 w-full rounded-lg border border-border bg-white px-3 text-sm">
      <option value="" disabled>Choose an active agent</option>
      {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.full_name} · {agent.whatsapp_phone}</option>)}
    </select>
    <button type="submit" disabled={pending} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">
      {pending ? "Assigning…" : currentAgentId ? "Change delivery agent" : "Assign delivery agent"}
    </button>
    {state.message ? <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-sm text-red-700" : "text-sm text-green-700"}>{state.message}</p> : null}
  </form>;
}
