"use client";

import { useEffect, useState } from "react";

export default function DeliveryConfirmationPin({ orderId }: { orderId: string }) {
  const [pin, setPin] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [message, setMessage] = useState("Loading your private delivery PIN…");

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

  return <section className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
    <h3 className="font-semibold">Your delivery confirmation PIN</h3>
    <p className="mt-1 text-sm">First receive and inspect your order. If it is correct and acceptable, give this PIN to the delivery agent so they can confirm delivery in their own CITYMarket account. Never share it before you have received the order.</p>
    {pin ? <p className="mt-3 text-3xl font-bold tracking-[0.3em]" aria-label="Your delivery PIN">{pin}</p> : null}
    {expiresAt ? <p className="mt-1 text-xs text-muted">Expires: {new Date(expiresAt).toLocaleString()}</p> : null}
    {message ? <p role="status" className="mt-3 text-sm">{message}</p> : null}
  </section>;
}
