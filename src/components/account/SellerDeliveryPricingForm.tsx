"use client";

import { useEffect, useState } from "react";
import { formatOrderMoney } from "@/lib/orders";

export default function SellerDeliveryPricingForm() {
  const [fee, setFee] = useState("0.00");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [rules, setRules] = useState({ agentPercent: 90, platformPercent: 5, taxPercent: 5, unallocatedPercent: 0 });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/seller/delivery-pricing", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as { deliveryFee?: number; error?: string; allocationRules?: { agentPercent: number; platformPercent: number; taxPercent: number; unallocatedPercent: number } | null };
        if (!response.ok || typeof data.deliveryFee !== "number") throw new Error(data.error || "Could not load pricing.");
        if (active) {
          setFee(data.deliveryFee.toFixed(2));
          if (data.allocationRules) setRules(data.allocationRules);
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load pricing.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const numericFee = Number(fee);
  // Allow harmless IEEE-754 representation noise while still enforcing cent precision.
  const valid = Number.isFinite(numericFee) && numericFee >= 0 && numericFee <= 5000 && Math.abs(Math.round(numericFee * 100) - numericFee * 100) < 1e-7;
  const agent = valid ? Math.round(numericFee * rules.agentPercent) / 100 : 0;
  const platform = valid ? Math.round(numericFee * rules.platformPercent) / 100 : 0;
  const tax = valid ? Math.round(numericFee * rules.taxPercent) / 100 : 0;
  const unallocated = valid ? Math.round((numericFee - agent - platform - tax) * 100) / 100 : 0;

  async function save() {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/seller/delivery-pricing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryFee: numericFee }),
      });
      const data = await response.json() as { deliveryFee?: number; error?: string };
      if (!response.ok) throw new Error(data.error || "Could not save delivery fee.");
      setFee(Number(data.deliveryFee ?? numericFee).toFixed(2));
      setMessage("Your delivery fee has been saved. It applies to new orders only.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save delivery fee.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold">Set your delivery fee</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Set one flat delivery charge for each order from your store. Buyers see this amount and the full total before placing an order. Enter 0.00 to offer free delivery.
        </p>
        <label htmlFor="deliveryFee" className="mt-5 block text-sm font-semibold">Delivery fee (SLE)</label>
        <div className="mt-1 flex max-w-md gap-2">
          <input
            id="deliveryFee"
            type="number"
            min="0"
            max="5000"
            step="0.01"
            inputMode="decimal"
            value={fee}
            disabled={loading || saving}
            onChange={(event) => setFee(event.target.value)}
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:opacity-60"
          />
          <button
            type="button"
            onClick={save}
            disabled={loading || saving || !valid}
            className="min-h-12 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save fee"}
          </button>
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
        {message ? <p role="status" className="mt-3 text-sm text-green-800">{message}</p> : null}
        {!valid && !loading ? <p className="mt-2 text-sm text-red-700">Enter a valid amount from SLE 0.00 to SLE 5,000.00 with no more than two decimal places.</p> : null}
      </div>

      <div className="rounded-xl border border-border bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold">Illustrative delivery-fee allocation</h2>
        <p className="mt-1 text-sm text-muted">Based on the current planning percentages. This is an accounting estimate, not a payment or payout.</p>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between gap-3"><dt>Delivery agent — {rules.agentPercent}% total (70% base + 20% additional)</dt><dd className="font-semibold tabular-nums">{formatOrderMoney(agent)}</dd></div>
          <div className="flex justify-between gap-3"><dt>CITYMarket Services Fee — {rules.platformPercent}%</dt><dd className="font-semibold tabular-nums">{formatOrderMoney(platform)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Provisional tax planning — {rules.taxPercent}%</dt><dd className="font-semibold tabular-nums">{formatOrderMoney(tax)}</dd></div>
          <div className="flex justify-between gap-3 border-t border-border pt-3"><dt>Unallocated — {rules.unallocatedPercent}%</dt><dd className="font-semibold tabular-nums">{formatOrderMoney(unallocated)}</dd></div>
          <div className="flex justify-between gap-3 border-t border-border pt-3 text-base"><dt className="font-bold">Total delivery fee</dt><dd className="font-bold">{valid ? formatOrderMoney(numericFee) : "—"}</dd></div>
        </dl>
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-3 text-sm leading-relaxed text-amber-900">
          The current allocation leaves {rules.unallocatedPercent}% unallocated. The delivery agent&apos;s 90% includes the 70% base share plus the additional 20%. The {rules.taxPercent}% is only a provisional planning assumption, not a verified Sierra Leone tax rate or tax remittance. CITYMarket does not collect or pay out real money through this feature.
        </p>
      </div>
    </section>
  );
}
