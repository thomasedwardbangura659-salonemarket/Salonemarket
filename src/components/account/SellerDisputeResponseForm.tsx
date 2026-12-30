"use client";

import { useActionState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import { sellerRespondOrderDisputeAction } from "@/app/account/seller/actions";
import type { FormState } from "@/lib/account-types";

const initialState: FormState = { status: "idle", message: "" };

export default function SellerDisputeResponseForm({ disputeId, orderId, existingResponse }: { disputeId: string; orderId: string; existingResponse?: string | null }) {
  const [state, formAction, pending] = useActionState(sellerRespondOrderDisputeAction, initialState);
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h3 className="text-sm font-semibold text-amber-950">Buyer-protection case</h3>
      <p className="mt-1 text-xs text-amber-900">A buyer has raised a concern about this order. Review it and provide a factual response. CITYMarket administrators make the final decision.</p>
      {existingResponse ? <p className="mt-3 rounded-lg bg-white p-3 text-sm"><strong>Your previous response:</strong> {existingResponse}</p> : null}
      <form action={formAction} className="mt-3 space-y-2">
        <input type="hidden" name="disputeId" value={disputeId} />
        <input type="hidden" name="orderId" value={orderId} />
        <label className="block text-sm font-medium">Your response
          <textarea name="response" required minLength={10} maxLength={4000} rows={4} className="mt-1 w-full rounded-lg border border-border bg-white p-3 text-sm" placeholder="Explain your side and any steps you have taken." />
        </label>
        <button disabled={pending} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Submitting…" : "Submit seller response"}</button>
      </form>
      {state.message ? <div className="mt-3"><FormAlert tone={state.status === "error" ? "error" : "success"}>{state.message}</FormAlert></div> : null}
    </section>
  );
}
