"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DeliveryAgentDashboard({ agent }: { agent: { full_name: string; whatsapp_phone: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await fetch("/api/delivery-agent/logout", { method: "POST" });
      router.replace("/delivery-agent/login"); router.refresh();
    } finally { setBusy(false); }
  }

  return <main className="mx-auto w-full max-w-3xl px-4 py-8">
    <section className="rounded-2xl border border-border bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wide text-primary">CITYMarket</p>
          <h1 className="mt-2 text-2xl font-bold">Delivery agent dashboard</h1>
          <p className="mt-1 text-sm text-muted">Welcome, {agent.full_name}.</p>
        </div>
        <button type="button" disabled={busy} onClick={signOut} className="rounded-lg border border-border px-4 py-2 text-sm font-semibold">{busy ? "Signing out…" : "Sign out"}</button>
      </div>
      <div className="mt-6 rounded-xl bg-slate-50 p-4">
        <h2 className="font-semibold">Your profile</h2>
        <p className="mt-2 text-sm">WhatsApp: {agent.whatsapp_phone}</p>
        <p className="mt-1 text-sm">Account status: <span className="font-semibold text-green-700">Active</span></p>
      </div>
      <div className="mt-5 rounded-xl border border-dashed border-border p-5">
        <h2 className="font-semibold">Delivery assignments</h2>
        <p className="mt-2 text-sm text-muted">Your delivery assignment list and delivery history will appear here when the assignment workflow is completed in the next development stage. No deliveries have been assigned through this new portal yet.</p>
      </div>
    </section>
  </main>;
}
