"use client";

import { useState } from "react";\nimport Link from "next/link";

type Agent = {
  id: string; full_name: string; whatsapp_phone: string; residential_address: string;
  date_of_birth: string; status: string; created_at: string; activated_at: string | null;
};

export default function DeliveryAgentsManager({ initialAgents }: { initialAgents: Agent[] }) {
  const [agents, setAgents] = useState(initialAgents);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activation, setActivation] = useState("");
  const [form, setForm] = useState({ fullName: "", whatsappNumber: "", address: "", dateOfBirth: "", nin: "" });

  async function changeStatus(agent: Agent, status: "active" | "suspended" | "deactivated") {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/seller/delivery-agents", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentId: agent.id, status }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update agent.");
      setAgents(current => current.map(item => item.id === agent.id ? { ...item, status: result.agent.status } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update agent."); }
    finally { setBusy(false); }
  }

  async function register(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setActivation("");
    try {
      const response = await fetch("/api/seller/delivery-agents", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Registration failed.");
      setAgents(current => [ { ...result.agent, residential_address: form.address, date_of_birth: form.dateOfBirth, created_at: new Date().toISOString(), activated_at: null }, ...current ]);
      setActivation(result.activationCode);
      setForm({ fullName: "", whatsappNumber: "", address: "", dateOfBirth: "", nin: "" });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Registration failed."); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <section className="rounded-xl border border-border bg-white p-5 sm:p-6">
      <h1 className="text-xl font-bold">Delivery Agent Management</h1>
      <p className="mt-1 text-sm text-muted">Register delivery agents who work for your store. They do not need an email address.</p>
      <form onSubmit={register} className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Full name<input required minLength={2} maxLength={120} value={form.fullName} onChange={e=>setForm({...form,fullName:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" /></label>
        <label className="text-sm font-medium">WhatsApp number<input required maxLength={24} placeholder="+232..." value={form.whatsappNumber} onChange={e=>setForm({...form,whatsappNumber:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" /></label>
        <label className="text-sm font-medium sm:col-span-2">Residential address<input required maxLength={240} value={form.address} onChange={e=>setForm({...form,address:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" /></label>
        <label className="text-sm font-medium">Date of birth<input required type="date" max={new Date().toISOString().slice(0,10)} value={form.dateOfBirth} onChange={e=>setForm({...form,dateOfBirth:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" /></label>
        <label className="text-sm font-medium">National Identification Number (NIN)<input required maxLength={40} autoComplete="off" value={form.nin} onChange={e=>setForm({...form,nin:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" /><span className="mt-1 block text-xs text-muted">Stored encrypted. It is not displayed in this dashboard.</span></label>
        {error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p> : null}
        <div className="sm:col-span-2"><button disabled={busy} className="min-h-11 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-foreground disabled:opacity-50">{busy ? "Registering…" : "Register delivery agent"}</button></div>
      </form>
      {activation ? <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900"><p className="font-semibold">Agent registered. Share this activation code privately with the agent.</p><p className="my-2 break-all font-mono text-lg font-bold">{activation}</p><p>This code is shown only once and expires in 24 hours. The agent can activate at <Link href="/delivery-agent/activate" className="font-semibold underline">CITYMarket agent activation</Link>. The code expires in 24 hours.</p><button type="button" onClick={()=>navigator.clipboard?.writeText(activation)} className="mt-2 rounded-md border border-green-700 px-3 py-2 font-semibold">Copy code</button></div> : null}
    </section>
    <section className="rounded-xl border border-border bg-white p-5">
      <h2 className="text-base font-semibold">Your delivery agents ({agents.length})</h2>
      {agents.length === 0 ? <p className="mt-3 text-sm text-muted">You have not registered any delivery agents yet.</p> : <ul className="mt-3 divide-y divide-border">{agents.map(agent=><li key={agent.id} className="py-3"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold">{agent.full_name}</p><p className="text-sm text-muted">{agent.whatsapp_phone}</p></div><div className="flex items-center gap-2"><span className="text-xs font-semibold uppercase">{agent.status.replaceAll("_"," ")}</span>{agent.status === "active" ? <button disabled={busy} onClick={()=>changeStatus(agent,"suspended")} className="rounded-md border border-border px-2 py-1 text-xs font-semibold">Suspend</button> : null}{agent.status === "suspended" ? <button disabled={busy} onClick={()=>changeStatus(agent,"active")} className="rounded-md border border-border px-2 py-1 text-xs font-semibold">Reactivate</button> : null}{agent.status !== "deactivated" ? <button disabled={busy} onClick={()=>changeStatus(agent,"deactivated")} className="rounded-md border border-red-200 px-2 py-1 text-xs font-semibold text-red-700">Deactivate</button> : null}</div></div></li>)}</ul>}
    </section>
  </div>;
}
