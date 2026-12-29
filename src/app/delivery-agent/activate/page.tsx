"use client";

import Link from "next/link";
import { useState } from "react";

export default function DeliveryAgentActivationPage() {
  const [form, setForm] = useState({ whatsappNumber: "", activationCode: "", password: "", confirmPassword: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setSuccess(false);
    try {
      const response = await fetch("/api/delivery-agent/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Activation failed.");
      setSuccess(true);
      setForm({ whatsappNumber: "", activationCode: "", password: "", confirmPassword: "" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Activation failed.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto w-full max-w-lg px-4 py-10">
    <section className="rounded-2xl border border-border bg-white p-6 shadow-sm">
      <p className="text-sm font-bold uppercase tracking-wide text-primary">CITYMarket</p>
      <h1 className="mt-2 text-2xl font-bold">Activate delivery agent account</h1>
      <p className="mt-2 text-sm text-muted">Enter the WhatsApp number and one-time activation code given to you by your seller. You do not need an email address.</p>
      {success ? <div role="status" className="mt-5 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
        <p className="font-semibold">Your delivery agent account is activated.</p>
        <p className="mt-1">You can now <Link href="/delivery-agent/login" className="font-semibold underline">sign in to your delivery agent account</Link>.</p>
      </div> : <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block text-sm font-medium">WhatsApp number
          <input required autoComplete="tel" maxLength={24} value={form.whatsappNumber} onChange={e=>setForm({...form,whatsappNumber:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" placeholder="+232..." />
        </label>
        <label className="block text-sm font-medium">One-time activation code
          <input required autoComplete="one-time-code" maxLength={80} value={form.activationCode} onChange={e=>setForm({...form,activationCode:e.target.value.toUpperCase()})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3 font-mono" />
        </label>
        <label className="block text-sm font-medium">Create password
          <input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" />
          <span className="mt-1 block text-xs text-muted">Use at least 12 characters.</span>
        </label>
        <label className="block text-sm font-medium">Confirm password
          <input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={form.confirmPassword} onChange={e=>setForm({...form,confirmPassword:e.target.value})} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" />
        </label>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <button disabled={busy} className="min-h-11 w-full rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-foreground disabled:opacity-50">{busy ? "Activating…" : "Activate account"}</button>
      </form>}
      <p className="mt-5 text-xs text-muted">If your code has expired or you have trouble activating, contact the seller who registered you.</p>
      <Link href="/" className="mt-4 inline-block text-sm font-semibold underline">Return to CITYMarket</Link>
    </section>
  </main>;
}
