"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DeliveryAgentLoginPage() {
  const router = useRouter();
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/delivery-agent/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappNumber, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Sign-in failed.");
      router.push("/delivery-agent/dashboard"); router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto w-full max-w-md px-4 py-10">
    <section className="rounded-2xl border border-border bg-white p-6 shadow-sm">
      <p className="text-sm font-bold uppercase tracking-wide text-primary">CITYMarket</p>
      <h1 className="mt-2 text-2xl font-bold">Delivery agent sign in</h1>
      <p className="mt-2 text-sm text-muted">Sign in with the WhatsApp number you registered with and your private password.</p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block text-sm font-medium">WhatsApp number
          <input required autoComplete="tel" value={whatsappNumber} onChange={e=>setWhatsappNumber(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" placeholder="+232..." />
        </label>
        <label className="block text-sm font-medium">Password
          <input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border px-3" />
        </label>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <button disabled={busy} className="min-h-11 w-full rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-foreground disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="mt-5 text-sm text-muted">New agent? <Link href="/delivery-agent/activate" className="font-semibold underline">Activate your account</Link>.</p>
    </section>
  </main>;
}
