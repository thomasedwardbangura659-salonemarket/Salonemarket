"use client";

import { useActionState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import { openOrderDisputeAction } from "@/app/account/orders/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function BuyerOrderDisputeForm({ orderId }: { orderId: string }) {
  const [state, formAction, pending] = useActionState(openOrderDisputeAction, initialState);
  return (
    <section className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <h3 className="text-sm font-semibold text-amber-950">Report an order problem</h3>
      <p className="mt-1 text-xs text-amber-900">You have 2 days after confirming delivery to report a concealed defect, missing or incorrect item, misdescription, suspected fraud or another legitimate issue.</p>
      <form action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="orderId" value={orderId} />
        <label className="block text-sm font-medium text-foreground">Complaint type
          <select name="category" required className="mt-1 min-h-11 w-full rounded-lg border border-border bg-white px-3">
            <option value="damaged">Damaged product</option>
            <option value="incorrect_item">Incorrect item</option>
            <option value="missing_item">Missing item</option>
            <option value="misdescribed">Product not as described</option>
            <option value="suspected_fraud">Suspected fraud</option>
            <option value="delivery_problem">Delivery problem</option>
            <option value="incomplete_order">Incomplete order</option>
            <option value="other">Other legitimate issue</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-foreground">Explain the problem
          <textarea name="description" required minLength={10} maxLength={4000} rows={4} className="mt-1 w-full rounded-lg border border-border p-3 text-sm" placeholder="Describe what happened and what is missing, damaged or incorrect." />
        </label>
        <button disabled={pending} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Submitting…" : "Submit complaint"}</button>
      </form>
      {state.message ? <div className="mt-3"><FormAlert tone={state.status === "error" ? "error" : "success"}>{state.message}</FormAlert></div> : null}
    </section>
  );
}
