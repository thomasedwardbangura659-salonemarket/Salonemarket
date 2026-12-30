"use client";

import { useState } from "react";

export default function MonimeTestCheckoutButton({ orderId }: { orderId: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function startCheckout() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/payments/monime/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const payload = await response.json() as { checkoutUrl?: string; error?: string };
      if (!response.ok || !payload.checkoutUrl) {
        throw new Error(payload.error || "Could not start Monime checkout.");
      }
      const checkoutUrl = new URL(payload.checkoutUrl);
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.monime.io" && !checkoutUrl.hostname.endsWith(".monime.io")) {
        throw new Error("The payment provider returned an unexpected checkout address.");
      }
      window.location.assign(checkoutUrl.toString());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start checkout.");
      setLoading(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4">
      <p className="text-sm font-semibold text-blue-950">Monime test checkout</p>
      <p className="mt-1 text-xs text-blue-900">
        Test environment only. No real money will be charged.
      </p>
      <button
        type="button"
        onClick={startCheckout}
        disabled={loading}
        className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? "Connecting to Monime…" : "Continue to Monime test checkout"}
      </button>
      {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
