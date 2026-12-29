"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function DeliveryConfirmationPin({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [entered, setEntered] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [message, setMessage] = useState("Loading your private delivery PIN…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/account/orders/${orderId}/delivery-confirmation-pin`, { cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "PIN unavailable.");
        if (alive) { setPin(data.pin); setExpiresAt(data.expiresAt); setMessage(""); }
      })
      .catch(error => { if (alive) setMessage(error instanceof Error ? error.message : "PIN unavailable."); });
    return () => { alive = false; };
  }, [orderId]);

  async function confirm() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/account/orders/${orderId}/delivery-confirmation-pin`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: entered }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not confirm delivery.");
      setMessage("Delivery confirmed. Thank you for shopping with CITYMarket.");
      setPin(""); router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not confirm delivery."); }
    finally { setBusy(false); }
  }

  return <section className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
    <h3 className="font-semibold">Confirm your delivery</h3>
    <p className="mt-1 text-sm">Show this private PIN to your delivery agent only when you have received your order. Never share it before delivery.</p>
    {pin ? <p className="mt-3 text-3xl font-bold tracking-[0.3em]" aria-label="Your delivery PIN">{pin}</p> : null}
    {expiresAt ? <p className="mt-1 text-xs text-muted">Expires: {new Date(expiresAt).toLocaleString()}</p> : null}
    <label className="mt-4 block text-sm font-medium" htmlFor="delivery-confirmation-pin">Enter the PIN to confirm receipt</label>
    <input id="delivery-confirmation-pin" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={entered} onChange={event => setEntered(event.target.value.replace(/\D/g, "").slice(0,6))} className="mt-1 w-full max-w-xs rounded-lg border border-border bg-white px-3 py-2 text-lg tracking-widest" />
    <button type="button" disabled={busy || entered.length !== 6} onClick={confirm} className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Verifying…" : "Confirm delivery"}</button>
    {message ? <p role="status" className="mt-3 text-sm">{message}</p> : null}
  </section>;
}
